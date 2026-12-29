package traefik_test

import (
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/traefik"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

// A truncated or concatenated response must not be half-trusted.
func TestSnapshot_TrailingDataAfterJSON_ReturnsError(t *testing.T) {
	server := fakeTraefik(t, `[{"name": "a@file", "service": "svc@file"}]<html>proxy error</html>`)

	_, err := newClient(t, server).Snapshot(t.Context(), nil)

	if err == nil {
		t.Fatal("Snapshot: want error for trailing data, got nil")
	}
}

// A proxy that keeps the stream open after the JSON must surface as an error
// once the client timeout hits, not be swallowed while draining.
func TestSnapshot_StreamHeldOpenAfterJSON_ReturnsError(t *testing.T) {
	server := routersServer(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Next-Page", "1")
		_, _ = w.Write([]byte(`[{"name": "a@file", "service": "svc@file"}]`))
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	})
	client, err := traefik.NewClient(server.URL, &http.Client{Timeout: 200 * time.Millisecond})
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}

	_, err = client.Snapshot(t.Context(), nil)

	if err == nil {
		t.Fatal("Snapshot: want timeout error, got nil")
	}
}

func TestSnapshot_NonOKStatus_ReturnsError(t *testing.T) {
	server := routersServer(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`[]`))
	})

	_, err := newClient(t, server).Snapshot(t.Context(), nil)

	if err == nil {
		t.Fatal("Snapshot: want error for HTTP 503, got nil")
	}
}

// The API URL is fixed by configuration; a redirect must not lead us to another host.
func TestSnapshot_RedirectResponse_IsNotFollowed(t *testing.T) {
	elsewhere := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("redirect was followed: %s %s", r.Method, r.URL)
		_, _ = w.Write([]byte(`[]`))
	}))
	t.Cleanup(elsewhere.Close)
	server := routersServer(t, func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, elsewhere.URL+"/api/http/routers", http.StatusFound)
	})

	_, err := newClient(t, server).Snapshot(t.Context(), nil)

	if err == nil {
		t.Fatal("Snapshot: want error for redirect, got nil")
	}
}

func TestNewClient_LeavesCallersHTTPClientUnchanged(t *testing.T) {
	httpClient := &http.Client{Timeout: time.Second}

	if _, err := traefik.NewClient("http://traefik:8080", httpClient); err != nil {
		t.Fatalf("NewClient: %v", err)
	}

	if httpClient.CheckRedirect != nil {
		t.Error("NewClient modified the caller's http.Client")
	}
}

// Traefik returns at most per_page (default 100) routers; X-Next-Page names
// the next page and is "1" on the last page.
func TestSnapshot_MultiplePages_ReturnsRoutersOfAllPages(t *testing.T) {
	server := pagedTraefik(t, map[string]page{
		"1": {body: `[{"name": "a@file", "service": "svc@file", "status": "enabled"}]`, next: "2"},
		"2": {body: `[{"name": "b@file", "service": "svc@file", "status": "enabled"}]`, next: "1"},
	})

	got := mustRouters(t, server)

	assertRouters(t, got, []string{"a@file → svc@file", "b@file → svc@file"})
}

// Traefik's configuration can change between page requests, shifting a router
// onto the next page as well.
func TestSnapshot_RouterOnTwoPages_IsReturnedOnce(t *testing.T) {
	server := pagedTraefik(t, map[string]page{
		"1": {body: `[{"name": "a@file", "service": "svc@file", "status": "enabled"}]`, next: "2"},
		"2": {body: `[{"name": "a@file", "service": "svc@file", "status": "enabled"}, {"name": "b@file", "service": "svc@file", "status": "enabled"}]`, next: "1"},
	})

	got := mustRouters(t, server)

	assertRouters(t, got, []string{"a@file → svc@file", "b@file → svc@file"})
}

// Traefik's json.Encoder ends each body with a newline the JSON decoder never
// reads; unless the client reads to the end, every page costs a new connection
// (and TLS handshake). The newline is sent as a separate, slightly later chunk,
// so the decoder reliably finishes before it arrives.
func TestSnapshot_MultiplePages_ReuseOneConnection(t *testing.T) {
	pages := map[string]page{
		"1": {body: `[{"name": "a@file", "service": "svc@file"}]`, next: "2"},
		"2": {body: `[{"name": "b@file", "service": "svc@file"}]`, next: "1"},
	}
	var newConns atomic.Int32
	countNewConns := func(s *http.Server) {
		s.ConnState = func(_ net.Conn, state http.ConnState) {
			if state == http.StateNew {
				newConns.Add(1)
			}
		}
	}
	server := routersServer(t, func(w http.ResponseWriter, r *http.Request) {
		p, ok := pages[r.URL.Query().Get("page")]
		if !ok {
			t.Errorf("unexpected page %q", r.URL.Query().Get("page"))
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		w.Header().Set("X-Next-Page", p.next)
		_, _ = w.Write([]byte(p.body))
		w.(http.Flusher).Flush()
		time.Sleep(20 * time.Millisecond)
		_, _ = w.Write([]byte("\n"))
	}, countNewConns)

	mustRouters(t, server)

	if n := newConns.Load(); n != 1 {
		t.Errorf("connections opened = %d, want 1", n)
	}
}

// The later page reflects the newer configuration, so its copy of a router wins.
func TestSnapshot_RouterOnTwoPages_NewestCopyWins(t *testing.T) {
	server := pagedTraefik(t, map[string]page{
		"1": {body: `[{"name": "a@file", "service": "old@file", "status": "enabled"}]`, next: "2"},
		"2": {body: `[{"name": "b@file", "service": "svc@file", "status": "enabled"}, {"name": "a@file", "service": "new@file", "status": "enabled"}]`, next: "1"},
	})

	got := mustRouters(t, server)

	assertRouters(t, got, []string{"a@file → new@file", "b@file → svc@file"})
}

// Fewer, larger pages: 10x fewer sequential round trips than Traefik's default of 100.
func TestSnapshot_RequestsPagesOf1000(t *testing.T) {
	server := routersServer(t, func(w http.ResponseWriter, r *http.Request) {
		if got := r.URL.Query().Get("per_page"); got != "1000" {
			t.Errorf("per_page = %q, want 1000", got)
		}
		w.Header().Set("X-Next-Page", "1")
		_, _ = w.Write([]byte(`[]`))
	})

	mustRouters(t, server)
}

func TestSnapshot_ServerAlwaysReportsNextPage_StopsWithTooManyPagesError(t *testing.T) {
	server := routersServer(t, func(w http.ResponseWriter, r *http.Request) {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		w.Header().Set("X-Next-Page", strconv.Itoa(page+1))
		_, _ = w.Write([]byte(`[{"name": "a@file", "service": "svc@file"}]`))
	})

	_, err := newClient(t, server).Snapshot(t.Context(), nil)

	if !errors.Is(err, traefik.ErrTooManyPages) {
		t.Errorf("err = %v, want %v", err, traefik.ErrTooManyPages)
	}
}

func TestSnapshot_OversizedPage_ReturnsResponseTooLargeError(t *testing.T) {
	router := `{"name": "a@file", "service": "svc@file"},`
	body := "[" + strings.Repeat(router, 17<<20/len(router)) // above the 16 MiB limit + `{"name": "b@file", "service": "svc@file"}]`
	server := fakeTraefik(t, body)

	_, err := newClient(t, server).Snapshot(t.Context(), nil)

	if !errors.Is(err, traefik.ErrResponseTooLarge) {
		t.Errorf("err = %v, want %v", err, traefik.ErrResponseTooLarge)
	}
}

func TestNewClient_InvalidBaseURL_ReturnsInvalidBaseURLError(t *testing.T) {
	tests := map[string]string{
		"empty":              "",
		"relative":           "/api",
		"unsupported scheme": "file:///etc/passwd",
		"missing host":       "http://",
		"user info in URL":   "http://user@traefik:8080",
		// Never sent (each page sets its own query), so a secret there would
		// only end up in the log.
		"query in URL":    "http://traefik:8080/?token=SECRET-TOKEN",
		"fragment in URL": "http://traefik:8080/#SECRET-TOKEN",
		"unparseable":     "http://[::1",
	}
	for name, baseURL := range tests {
		t.Run(name, func(t *testing.T) {
			_, err := traefik.NewClient(baseURL, &http.Client{Timeout: time.Second})

			if !errors.Is(err, traefik.ErrInvalidBaseURL) {
				t.Errorf("err = %v, want %v", err, traefik.ErrInvalidBaseURL)
			}
		})
	}
}

func TestNewClient_HTTPClientWithoutTimeout_ReturnsMissingTimeoutError(t *testing.T) {
	tests := map[string]*http.Client{
		"nil client": nil,
		"no timeout": {},
	}
	for name, httpClient := range tests {
		t.Run(name, func(t *testing.T) {
			_, err := traefik.NewClient("http://traefik:8080", httpClient)

			if !errors.Is(err, traefik.ErrMissingTimeout) {
				t.Errorf("err = %v, want %v", err, traefik.ErrMissingTimeout)
			}
		})
	}
}

// assertRouters compares the routers fetched by name and service, as listed in want.
func assertRouters(t *testing.T, got []wire.Router, want []string) {
	t.Helper()
	if routes := lo.Map(got, func(r wire.Router, _ int) string { return r.Name + " → " + r.Service }); !slices.Equal(routes, want) {
		t.Errorf("routers = %q, want %q", routes, want)
	}
}

// fakeTraefik serves body as the only page of GET /api/http/routers.
func fakeTraefik(t *testing.T, body string) *httptest.Server {
	t.Helper()
	return routersServer(t, onePage(t, body))
}

// page is one response page: its JSON body and the X-Next-Page header value.
type page struct{ body, next string }

// pagedTraefik serves router pages by their ?page= number.
func pagedTraefik(t *testing.T, pages map[string]page) *httptest.Server {
	t.Helper()
	return routersServer(t, pagesHandler(t, pages))
}

// pagesHandler serves pages by their ?page= number; any other page fails the test.
func pagesHandler(t *testing.T, pages map[string]page) http.HandlerFunc {
	t.Helper()
	return func(w http.ResponseWriter, r *http.Request) {
		p, ok := pages[r.URL.Query().Get("page")]
		if !ok {
			t.Errorf("unexpected page %q", r.URL.Query().Get("page"))
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		w.Header().Set("X-Next-Page", p.next)
		_, _ = w.Write([]byte(p.body))
	}
}

// mustRouters is the routers of a snapshot fetched from server, as the client returns them.
func mustRouters(t *testing.T, server *httptest.Server) []wire.Router {
	t.Helper()
	snapshot, err := newClient(t, server).Snapshot(t.Context(), nil)
	if err != nil {
		t.Fatalf("Snapshot: unexpected error: %v", err)
	}
	return snapshot.Routers
}

// routersServer fakes the Traefik API with handle answering GET /api/http/routers.
func routersServer(t *testing.T, handle http.HandlerFunc, configure ...func(*http.Server)) *httptest.Server {
	t.Helper()
	return apiServer(t, map[string]http.HandlerFunc{"/api/http/routers": handle}, configure...)
}

// listPaths are the Traefik lists graefik reads.
var listPaths = []string{"/api/http/routers", "/api/entrypoints", "/api/http/middlewares", "/api/http/services"}

// apiServer fakes the Traefik API: lists answer GET on their paths, the other
// lists are empty, and any other request fails the test. configure can adjust
// the server (e.g. hook connection states) before it starts.
func apiServer(t *testing.T, lists map[string]http.HandlerFunc, configure ...func(*http.Server)) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	for _, path := range listPaths {
		mux.HandleFunc("GET "+path, lo.ValueOr(lists, path, onePage(t, "[]")))
	}
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
		http.NotFound(w, r)
	})
	server := httptest.NewUnstartedServer(mux)
	for _, c := range configure {
		c(server.Config)
	}
	server.Start()
	t.Cleanup(server.Close)
	return server
}

// onePage serves body as the only page of a list.
func onePage(t *testing.T, body string) http.HandlerFunc {
	t.Helper()
	return pagesHandler(t, map[string]page{"1": {body: body, next: "1"}})
}

func newClient(t *testing.T, server *httptest.Server) *traefik.Client {
	t.Helper()
	httpClient := server.Client()
	httpClient.Timeout = 5 * time.Second
	client, err := traefik.NewClient(server.URL, httpClient)
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}
	return client
}
