package web_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/web"
)

// The JSON's fields are tested in package response; this pins how the server
// encodes it, HTML escaped as in Traefik-supplied names.
func TestGetGraph_ReturnsGraphAsJSON(t *testing.T) {
	g := graph.Graph{Middlewares: []graph.Middleware{{Name: "a<b>&c@file", Type: "headers"}}}
	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
		t.Errorf("Content-Type = %q, want application/json", ct)
	}
	want := `{"nodes":[],"edges":[],"middlewares":[{"name":"a\u003cb\u003e\u0026c@file","type":"headers"}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

// Error details (e.g. internal hostnames) go to the server log, never to the client.
func TestGetGraph_SourceFails_Returns502WithoutDetails(t *testing.T) {
	var logs bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	failing := func(context.Context) (web.Snapshot, error) {
		return web.Snapshot{}, errors.New("dial tcp traefik.internal:8080: connection refused")
	}

	rec := get(t, web.NewHandler(failing, logger, options()), "/api/graph")

	if rec.Code != http.StatusBadGateway {
		t.Errorf("status = %d, want %d", rec.Code, http.StatusBadGateway)
	}
	if strings.Contains(rec.Body.String(), "traefik.internal") {
		t.Errorf("response leaks error details: %q", rec.Body.String())
	}
	if !strings.Contains(logs.String(), "traefik.internal") {
		t.Errorf("error not logged; logs = %q", logs.String())
	}
}

// Every response, including errors, carries the headers from docs/threat-model.md.
func TestAllResponses_CarrySecurityHeaders(t *testing.T) {
	want := map[string]string{
		"Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; " +
			"object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
		"X-Content-Type-Options":       "nosniff",
		"Referrer-Policy":              "no-referrer",
		"Cache-Control":                "no-store",
		"Cross-Origin-Opener-Policy":   "same-origin",
		"Cross-Origin-Resource-Policy": "same-origin",
		"Permissions-Policy":           "camera=(), microphone=(), geolocation=(), usb=(), payment=(), display-capture=()",
	}
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(), options())
	for _, path := range []string{"/api/graph", "/does-not-exist"} {
		t.Run(path, func(t *testing.T) {
			rec := get(t, handler, path)

			for name, value := range want {
				if got := rec.Header().Get(name); got != value {
					t.Errorf("%s = %q, want %q", name, got, value)
				}
			}
		})
	}
}

// A slow Traefik must end in the designed 502, not in a request that runs
// until the server's write deadline drops the connection.
func TestGetGraph_SourceExceedsFetchTimeout_Returns502(t *testing.T) {
	hanging := func(ctx context.Context) (web.Snapshot, error) {
		<-ctx.Done()
		return web.Snapshot{}, ctx.Err()
	}
	handler := web.NewHandler(hanging, discardLogger(), web.Options{FetchTimeout: 50 * time.Millisecond, AllowedHosts: []string{"example.com"}})

	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- get(t, handler, "/api/graph") }()

	select {
	case rec := <-done:
		if rec.Code != http.StatusBadGateway {
			t.Errorf("status = %d, want %d", rec.Code, http.StatusBadGateway)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no response within 2s: fetch has no deadline")
	}
}

// A failed write (e.g. client gone) must not vanish silently.
func TestGetGraph_WriteFails_IsLogged(t *testing.T) {
	var logs bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	handler := web.NewHandler(staticSource(graph.Graph{}), logger, options())

	handler.ServeHTTP(failingWriter{header: http.Header{}}, request(t, "/api/graph"))

	if !strings.Contains(logs.String(), "connection reset") {
		t.Errorf("write error not logged; logs = %q", logs.String())
	}
}

type failingWriter struct{ header http.Header }

func (w failingWriter) Header() http.Header     { return w.header }
func (failingWriter) WriteHeader(int)           {}
func (failingWriter) Write([]byte) (int, error) { return 0, errors.New("connection reset") }

// DNS rebinding: a page on attacker.example re-resolves its name to 127.0.0.1;
// the browser then sends Host: attacker.example to us and lets the page read the answer.
func TestAnyRequest_HostNotAllowed_Returns421(t *testing.T) {
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(),
		web.Options{FetchTimeout: time.Minute, AllowedHosts: []string{"localhost", "127.0.0.1", "::1"}})
	tests := map[string]struct {
		host string
		want int
	}{
		"rebound attacker domain": {host: "attacker.example:9000", want: http.StatusMisdirectedRequest},
		"localhost with port":     {host: "localhost:9000", want: http.StatusOK},
		"IPv4 loopback":           {host: "127.0.0.1:9000", want: http.StatusOK},
		"IPv6 loopback":           {host: "[::1]:9000", want: http.StatusOK},
		"allowed host, no port":   {host: "localhost", want: http.StatusOK},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			req := request(t, "/api/graph")
			req.Host = tt.host
			rec := httptest.NewRecorder()

			handler.ServeHTTP(rec, req)

			if rec.Code != tt.want {
				t.Errorf("status = %d, want %d", rec.Code, tt.want)
			}
		})
	}
}

// A polling UI or several tabs must not multiply the load on Traefik:
// concurrent requests share one fetch.
func TestGetGraph_ConcurrentRequests_ShareOneFetch(t *testing.T) {
	const requests = 5
	var calls atomic.Int32
	release := make(chan struct{})
	blocking := func(context.Context) (web.Snapshot, error) {
		calls.Add(1)
		<-release
		return web.Snapshot{}, nil
	}
	var arrived atomic.Int32
	handler := web.NewHandler(blocking, discardLogger(), options())
	counting := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		arrived.Add(1)
		handler.ServeHTTP(w, r)
	})

	results := make(chan int, requests)
	for range requests {
		go func() { results <- get(t, counting, "/api/graph").Code }()
	}
	for arrived.Load() < requests {
		time.Sleep(time.Millisecond)
	}
	time.Sleep(20 * time.Millisecond) // let them reach the fetch
	close(release)

	for range requests {
		if code := <-results; code != http.StatusOK {
			t.Errorf("status = %d, want %d", code, http.StatusOK)
		}
	}
	if n := calls.Load(); n != 1 {
		t.Errorf("source called %d times, want 1", n)
	}
}

// The shared fetch must not fail for everyone because the client that
// started it went away.
func TestGetGraph_FirstClientLeaves_OthersStillGetGraph(t *testing.T) {
	started, release := make(chan struct{}), make(chan struct{})
	blocking := func(ctx context.Context) (web.Snapshot, error) {
		close(started)
		select {
		case <-release:
			return web.Snapshot{}, nil
		case <-ctx.Done():
			return web.Snapshot{}, ctx.Err()
		}
	}
	handler := web.NewHandler(blocking, discardLogger(), options())

	firstCtx, leave := context.WithCancel(t.Context())
	firstDone := make(chan struct{})
	go func() {
		handler.ServeHTTP(httptest.NewRecorder(), request(t, "/api/graph").WithContext(firstCtx))
		close(firstDone)
	}()
	<-started
	second := make(chan int, 1)
	go func() { second <- get(t, handler, "/api/graph").Code }()
	time.Sleep(20 * time.Millisecond) // let the second request join the fetch

	leave()
	<-firstDone
	close(release)

	if code := <-second; code != http.StatusOK {
		t.Errorf("second request status = %d, want %d", code, http.StatusOK)
	}
}

func TestGetVersion_ReturnsTheBuiltVersionAsJSON(t *testing.T) {
	opts := options()
	opts.Version = "v1.2.3"

	rec := get(t, web.NewHandler(staticSource(graph.Graph{}), discardLogger(), opts), "/api/version")

	if ct := rec.Header().Get("Content-Type"); rec.Code != http.StatusOK || ct != "application/json" {
		t.Fatalf("status = %d, Content-Type = %q; want 200, application/json", rec.Code, ct)
	}
	if got, want := rec.Body.String(), `{"version":"v1.2.3"}`+"\n"; got != want {
		t.Errorf("body = %q, want %q", got, want)
	}
}

// options allows httptest's default host, example.com.
func options() web.Options {
	return web.Options{FetchTimeout: time.Minute, AllowedHosts: []string{"example.com"}}
}

func get(t *testing.T, handler http.Handler, path string) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, request(t, path))
	return rec
}

func request(t *testing.T, path string) *http.Request {
	t.Helper()
	return httptest.NewRequestWithContext(t.Context(), http.MethodGet, path, nil)
}

func TestGetTrace_RoutedRequest_IsTracedAsJSON(t *testing.T) {
	rec := get(t, web.NewHandler(routingSource(tracedRouting()), discardLogger(), options()),
		"/api/trace?entrypoint=web&url="+url.QueryEscape("http://a.example/x"))

	want := `{"hops":[{"entryPoint":"entrypoint:web","outcome":"routed",` +
		`"routers":[{"router":"router:app@file","middlewares":["headers@file"]}],` +
		`"service":"service:app@file","servers":["http://10.0.0.1:80"]}]}` + "\n"
	if rec.Code != http.StatusOK || rec.Body.String() != want {
		t.Errorf("status %d, body =\n%s\nwant\n%s", rec.Code, rec.Body.String(), want)
	}
}

// Bad input is the client's fault: a 400 with a fixed message that never
// echoes the input back.
func TestGetTrace_BadInput_IsABadRequest(t *testing.T) {
	for _, tt := range []struct{ name, query, message string }{
		{"unknown entrypoint", "entrypoint=<x>&url=" + url.QueryEscape("http://a.example/"), "unknown entrypoint\n"},
		{"no entrypoint", "url=" + url.QueryEscape("http://a.example/"), "unknown entrypoint\n"},
		{"not http", "entrypoint=web&url=" + url.QueryEscape("file:///etc/passwd"), "invalid URL\n"},
		{"no url", "entrypoint=web", "invalid URL\n"},
		{"url too long", "entrypoint=web&url=" + url.QueryEscape("http://a.example/"+strings.Repeat("a", 2048)), "URL too long\n"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			rec := get(t, web.NewHandler(routingSource(tracedRouting()), discardLogger(), options()), "/api/trace?"+tt.query)

			if rec.Code != http.StatusBadRequest || rec.Body.String() != tt.message {
				t.Errorf("status %d, body %q, want 400 %q", rec.Code, rec.Body.String(), tt.message)
			}
		})
	}
}

// As for the graph, details of a failed fetch stay in the server log.
func TestGetTrace_TraefikUnavailable_IsABadGatewayWithoutDetails(t *testing.T) {
	failing := func(context.Context) (web.Snapshot, error) {
		return web.Snapshot{}, errors.New("dial tcp traefik.internal:8080: connection refused")
	}

	rec := get(t, web.NewHandler(failing, discardLogger(), options()), "/api/trace?entrypoint=web&url="+url.QueryEscape("http://a.example/"))

	if rec.Code != http.StatusBadGateway || rec.Body.String() != "routing data unavailable\n" {
		t.Errorf("status %d, body %q, want 502 routing data unavailable", rec.Code, rec.Body.String())
	}
}

// tracedRouting is one router for a.example on web, with a service.
func tracedRouting() graph.Routing {
	return graph.Routing{
		Routers: []graph.Router{{
			Name: "app@file", Provider: "file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled,
			Rule: "Host(`a.example`)", Priority: 10, Middlewares: []string{"headers@file"}, Service: "app@file",
		}},
		EntryPoints: []graph.EntryPoint{{Name: "web"}},
		Middlewares: []graph.Middleware{{Name: "headers@file", Type: "headers"}},
		Services:    []graph.Service{{Name: "app@file", Servers: []string{"http://10.0.0.1:80"}}},
	}
}

// routingSource serves a snapshot holding just routing.
func routingSource(routing graph.Routing) web.Source {
	return func(context.Context) (web.Snapshot, error) { return web.Snapshot{Routing: routing}, nil }
}

// staticSource serves a snapshot holding just g.
func staticSource(g graph.Graph) web.Source {
	return func(context.Context) (web.Snapshot, error) { return web.Snapshot{Graph: g}, nil }
}

func discardLogger() *slog.Logger { return slog.New(slog.DiscardHandler) }

// A refused request says which host name it was addressed to, the one to add
// to the allowed hosts, and nothing else of the request.
func TestAnyRequest_HostNotAllowed_IsLoggedAsWarningWithTheHostOnly(t *testing.T) {
	logger, logs := jsonLogger(slog.LevelWarn)
	handler := web.NewHandler(staticSource(graph.Graph{}), logger, options())
	req := request(t, "/api/trace?entrypoint=web&url="+url.QueryEscape("http://a.example/private?token=s3cret"))
	req.Host = "Attacker.Example:9000"

	handler.ServeHTTP(httptest.NewRecorder(), req)

	want := []map[string]any{{"level": "WARN", "msg": "host not allowed", "host": "attacker.example"}}
	if got := withoutTime(logs()); !reflect.DeepEqual(got, want) {
		t.Errorf("log = %v, want %v", got, want)
	}
}

func TestAnyRequest_HostAllowed_LogsNoWarning(t *testing.T) {
	logger, logs := jsonLogger(slog.LevelWarn)

	get(t, web.NewHandler(staticSource(graph.Graph{}), logger, options()), "/api/graph")

	if got := logs(); len(got) != 0 {
		t.Errorf("log = %v, want nothing", got)
	}
}

// jsonLogger logs from level up as the server does; logs returns the lines so far.
func jsonLogger(level slog.Level) (logger *slog.Logger, logs func() []map[string]any) {
	var buffer bytes.Buffer
	logger = slog.New(slog.NewJSONHandler(&buffer, &slog.HandlerOptions{Level: level}))
	return logger, func() []map[string]any {
		decoder := json.NewDecoder(bytes.NewReader(buffer.Bytes()))
		var lines []map[string]any
		for decoder.More() {
			var line map[string]any
			if err := decoder.Decode(&line); err != nil {
				panic(err)
			}
			lines = append(lines, line)
		}
		return lines
	}
}

// withoutTime drops the time stamp, the one field a test can't predict.
func withoutTime(lines []map[string]any) []map[string]any {
	return lo.Map(lines, func(line map[string]any, _ int) map[string]any { return lo.OmitByKeys(line, []string{"time"}) })
}

// onlyTimedLine is the one line with message msg, which must carry a
// duration in nanoseconds for tools and as text for people; it is returned
// without time and durations, which vary per run.
func onlyTimedLine(t *testing.T, lines []map[string]any, msg string) map[string]any {
	t.Helper()
	matching := lo.Filter(lines, func(line map[string]any, _ int) bool { return line["msg"] == msg })
	if len(matching) != 1 {
		t.Fatalf("%q lines = %v, want one", msg, matching)
	}
	nanoseconds, hasDuration := matching[0]["duration"].(float64)
	if !hasDuration {
		t.Errorf("duration = %#v, want a number", matching[0]["duration"])
	}
	text, _ := matching[0]["durationText"].(string)
	if parsed, err := time.ParseDuration(text); err != nil || parsed != time.Duration(nanoseconds) {
		t.Errorf("durationText = %#v, want %v as text", matching[0]["durationText"], time.Duration(nanoseconds))
	}
	return lo.OmitByKeys(matching[0], []string{"time", "duration", "durationText"})
}

// An empty or partial graph is explained by what Traefik listed.
func TestGetGraph_Fetch_IsLoggedAtDebugWithDurationAndCounts(t *testing.T) {
	logger, logs := jsonLogger(slog.LevelDebug)

	get(t, web.NewHandler(routingSource(tracedRouting()), logger, options()), "/api/graph")

	want := map[string]any{"level": "DEBUG", "msg": "fetched routing", "routers": 1.0, "entryPoints": 1.0, "middlewares": 1.0, "services": 1.0}
	if got := onlyTimedLine(t, logs(), "fetched routing"); !reflect.DeepEqual(got, want) {
		t.Errorf("fetch line = %v, want %v", got, want)
	}
}

func TestGetGraph_InfoLevel_LogsNoDebugLines(t *testing.T) {
	logger, logs := jsonLogger(slog.LevelInfo)

	get(t, web.NewHandler(routingSource(tracedRouting()), logger, options()), "/api/graph")

	if got := logs(); len(got) != 0 {
		t.Errorf("log = %v, want nothing", got)
	}
}

// A traced URL may carry tokens in its path or query: the request line has
// the API path only, and no other line has the URL either.
func TestAPIRequest_IsLoggedAtDebugWithoutTheTracedURL(t *testing.T) {
	logger, logs := jsonLogger(slog.LevelDebug)

	get(t, web.NewHandler(routingSource(tracedRouting()), logger, options()),
		"/api/trace?entrypoint=web&url="+url.QueryEscape("http://a.example/private-path?token=SECRET-TOKEN"))

	want := map[string]any{"level": "DEBUG", "msg": "request", "method": "GET", "path": "/api/trace", "status": 200.0}
	if got := onlyTimedLine(t, logs(), "request"); !reflect.DeepEqual(got, want) {
		t.Errorf("request line = %v, want %v", got, want)
	}
	if dump := fmt.Sprint(logs()); strings.Contains(dump, "private-path") || strings.Contains(dump, "SECRET") {
		t.Errorf("log holds the traced URL: %s", dump)
	}
}

// The page and its files are not the API: loading the UI adds no lines.
func TestUIRequest_IsNotLogged(t *testing.T) {
	logger, logs := jsonLogger(slog.LevelDebug)

	get(t, web.NewHandler(staticSource(graph.Graph{}), logger, options()), "/")

	if got := logs(); len(got) != 0 {
		t.Errorf("log = %v, want nothing", got)
	}
}

func TestAPIRequest_Failing_IsLoggedWithItsStatus(t *testing.T) {
	logger, logs := jsonLogger(slog.LevelDebug)
	failing := func(context.Context) (web.Snapshot, error) { return web.Snapshot{}, errors.New("connection refused") }

	get(t, web.NewHandler(failing, logger, options()), "/api/graph")

	if status := onlyTimedLine(t, logs(), "request")["status"]; status != 502.0 {
		t.Errorf("request status = %v, want 502", status)
	}
}

// Any client that reaches the port can send a Host of up to the header limit;
// its log line stays the size of the longest DNS name.
func TestAnyRequest_HostNotAllowed_LogsAtMost253BytesOfIt(t *testing.T) {
	logger, logs := jsonLogger(slog.LevelWarn)
	req := request(t, "/api/graph")
	req.Host = strings.Repeat("a", 60<<10)

	web.NewHandler(staticSource(graph.Graph{}), logger, options()).ServeHTTP(httptest.NewRecorder(), req)

	if host := logs()[0]["host"]; host != strings.Repeat("a", 253) {
		t.Errorf("logged host has %d bytes, want 253", len(fmt.Sprint(host)))
	}
}
