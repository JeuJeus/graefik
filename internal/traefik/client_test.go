package traefik_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/JeuJeus/traefik-routing-graph/internal/graph"
	"github.com/JeuJeus/traefik-routing-graph/internal/traefik"
)

func TestRouters_SinglePage_ReturnsRoutersWithEffectiveEntryPoints(t *testing.T) {
	server := fakeTraefik(t, `[{
		"name": "web@docker",
		"provider": "docker",
		"entryPoints": ["web"],
		"using": ["web", "websecure"],
		"service": "app@docker",
		"status": "enabled"
	}]`)

	got, err := newClient(t, server).Routers(t.Context())
	if err != nil {
		t.Fatalf("Routers: unexpected error: %v", err)
	}

	want := []graph.Router{{
		Name:        "web@docker",
		EntryPoints: []string{"web", "websecure"},
		Service:     "app@docker",
		Status:      graph.StatusEnabled,
	}}
	assertRouters(t, got, want)
}

// Traefik qualifies names without "@provider" with the router's own provider.
func TestRouters_UnqualifiedNames_AreQualifiedWithRouterProvider(t *testing.T) {
	server := fakeTraefik(t, `[{
		"name": "api-v1@myprovider",
		"provider": "myprovider",
		"middlewares": ["strip", "auth@file"],
		"service": "v1",
		"parentRefs": ["api@file"],
		"status": "disabled",
		"error": ["some error"]
	}]`)

	got, err := newClient(t, server).Routers(t.Context())
	if err != nil {
		t.Fatalf("Routers: unexpected error: %v", err)
	}

	want := []graph.Router{{
		Name:        "api-v1@myprovider",
		Middlewares: []string{"strip@myprovider", "auth@file"},
		Service:     "v1@myprovider",
		Parents:     []string{"api@file"},
		Status:      graph.StatusDisabled,
		Errors:      []string{"some error"},
	}}
	assertRouters(t, got, want)
}

func TestRouters_ParentRouterWithoutService_KeepsServiceEmpty(t *testing.T) {
	server := fakeTraefik(t, `[{"name": "api@myprovider", "provider": "myprovider", "using": ["websecure"]}]`)

	got, err := newClient(t, server).Routers(t.Context())
	if err != nil {
		t.Fatalf("Routers: unexpected error: %v", err)
	}

	assertRouters(t, got, []graph.Router{{Name: "api@myprovider", EntryPoints: []string{"websecure"}}})
}

func TestRouters_NonOKStatus_ReturnsError(t *testing.T) {
	server := routersServer(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`[]`))
	})

	_, err := newClient(t, server).Routers(t.Context())

	if err == nil {
		t.Fatal("Routers: want error for HTTP 503, got nil")
	}
}

// The API URL is fixed by configuration; a redirect must not lead us to another host.
func TestRouters_RedirectResponse_IsNotFollowed(t *testing.T) {
	elsewhere := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("redirect was followed: %s %s", r.Method, r.URL)
		_, _ = w.Write([]byte(`[]`))
	}))
	t.Cleanup(elsewhere.Close)
	server := routersServer(t, func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, elsewhere.URL+"/api/http/routers", http.StatusFound)
	})

	_, err := newClient(t, server).Routers(t.Context())

	if err == nil {
		t.Fatal("Routers: want error for redirect, got nil")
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
func TestRouters_MultiplePages_ReturnsRoutersOfAllPages(t *testing.T) {
	pages := map[string]struct{ body, next string }{
		"1": {body: `[{"name": "a@file", "service": "svc@file"}]`, next: "2"},
		"2": {body: `[{"name": "b@file", "service": "svc@file"}]`, next: "1"},
	}
	server := routersServer(t, func(w http.ResponseWriter, r *http.Request) {
		page, ok := pages[r.URL.Query().Get("page")]
		if !ok {
			t.Errorf("unexpected page %q", r.URL.Query().Get("page"))
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		w.Header().Set("X-Next-Page", page.next)
		_, _ = w.Write([]byte(page.body))
	})

	got, err := newClient(t, server).Routers(t.Context())
	if err != nil {
		t.Fatalf("Routers: unexpected error: %v", err)
	}

	assertRouters(t, got, []graph.Router{
		{Name: "a@file", Service: "svc@file"},
		{Name: "b@file", Service: "svc@file"},
	})
}

// Traefik's configuration can change between page requests, shifting a router
// onto the next page as well.
func TestRouters_RouterOnTwoPages_IsReturnedOnce(t *testing.T) {
	pages := map[string]struct{ body, next string }{
		"1": {body: `[{"name": "a@file", "service": "svc@file"}]`, next: "2"},
		"2": {body: `[{"name": "a@file", "service": "svc@file"}, {"name": "b@file", "service": "svc@file"}]`, next: "1"},
	}
	server := routersServer(t, func(w http.ResponseWriter, r *http.Request) {
		page := pages[r.URL.Query().Get("page")]
		w.Header().Set("X-Next-Page", page.next)
		_, _ = w.Write([]byte(page.body))
	})

	got, err := newClient(t, server).Routers(t.Context())
	if err != nil {
		t.Fatalf("Routers: unexpected error: %v", err)
	}

	assertRouters(t, got, []graph.Router{
		{Name: "a@file", Service: "svc@file"},
		{Name: "b@file", Service: "svc@file"},
	})
}

func TestRouters_ServerAlwaysReportsNextPage_StopsWithTooManyPagesError(t *testing.T) {
	server := routersServer(t, func(w http.ResponseWriter, r *http.Request) {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		w.Header().Set("X-Next-Page", strconv.Itoa(page+1))
		_, _ = w.Write([]byte(`[{"name": "a@file", "service": "svc@file"}]`))
	})

	_, err := newClient(t, server).Routers(t.Context())

	if !errors.Is(err, traefik.ErrTooManyPages) {
		t.Errorf("err = %v, want %v", err, traefik.ErrTooManyPages)
	}
}

func TestRouters_OversizedPage_ReturnsResponseTooLargeError(t *testing.T) {
	router := `{"name": "a@file", "service": "svc@file"},`
	body := "[" + strings.Repeat(router, 5<<20/len(router)) + `{"name": "b@file", "service": "svc@file"}]`
	server := fakeTraefik(t, body)

	_, err := newClient(t, server).Routers(t.Context())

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
		"unparseable":        "http://[::1",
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

// assertRouters compares field by field; nil and empty slices are equal.
func assertRouters(t *testing.T, got, want []graph.Router) {
	t.Helper()
	equal := func(a, b graph.Router) bool {
		return a.Name == b.Name && a.Service == b.Service && a.Status == b.Status &&
			slices.Equal(a.EntryPoints, b.EntryPoints) && slices.Equal(a.Middlewares, b.Middlewares) &&
			slices.Equal(a.Parents, b.Parents) && slices.Equal(a.Errors, b.Errors)
	}
	if !slices.EqualFunc(got, want, equal) {
		t.Errorf("routers = %+v, want %+v", got, want)
	}
}

// fakeTraefik serves body as the only page of GET /api/http/routers.
func fakeTraefik(t *testing.T, body string) *httptest.Server {
	t.Helper()
	return routersServer(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("X-Next-Page", "1")
		_, _ = w.Write([]byte(body))
	})
}

// routersServer fakes Traefik's GET /api/http/routers with handle.
func routersServer(t *testing.T, handle http.HandlerFunc) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/api/http/routers" {
			t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		handle(w, r)
	}))
	t.Cleanup(server.Close)
	return server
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
