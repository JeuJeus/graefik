package web_test

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/web"
)

func TestGetGraph_ReturnsGraphAsJSON(t *testing.T) {
	router := graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}
	service := graph.NodeID{Kind: graph.KindService, Name: "svc@file"}
	g := graph.Graph{
		Nodes: []graph.Node{
			{ID: router, Middlewares: []string{"auth@file"}, Status: graph.StatusEnabled},
			{ID: service},
		},
		Edges: []graph.Edge{{From: router, To: service}},
	}
	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
		t.Errorf("Content-Type = %q, want application/json", ct)
	}
	want := `{"nodes":[` +
		`{"id":"router:a@file","kind":"router","name":"a@file","middlewares":["auth@file"],"status":"enabled"},` +
		`{"id":"service:svc@file","kind":"service","name":"svc@file"}],` +
		`"edges":[{"from":"router:a@file","to":"service:svc@file"}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_RouterMatchSettings_AreInJSON(t *testing.T) {
	router := graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}
	g := graph.Graph{Nodes: []graph.Node{{ID: router, Rule: "Hots(`a.example`)", RuleError: `unknown matcher "Hots": invalid rule`, Priority: 1000, TLS: true}}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[` +
		`{"id":"router:a@file","kind":"router","name":"a@file","rule":"Hots(` + "`a.example`" + `)",` +
		`"ruleError":"unknown matcher \"Hots\": invalid rule","priority":"1000","tls":true}],` +
		`"edges":[]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

// The UI marks the leading middlewares that come from the entrypoint.
func TestGetGraph_EntryPointMiddlewareCount_IsInJSON(t *testing.T) {
	router := graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}
	g := graph.Graph{Nodes: []graph.Node{{ID: router, Middlewares: []string{"lan-allow@file", "auth@file"}, EntryPointMiddlewares: 1}}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[` +
		`{"id":"router:a@file","kind":"router","name":"a@file","middlewares":["lan-allow@file","auth@file"],"entryPointMiddlewares":1}],` +
		`"edges":[]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_RouterHostsAndPaths_AreInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{{
		ID:    graph.NodeID{Kind: graph.KindRouter, Name: "a@file"},
		Hosts: graph.Hosts{Names: []string{"a.example"}, Patterns: []string{"^b"}, Any: true},
		Paths: graph.Paths{Values: []string{"/api"}, Patterns: []string{"^/v1"}, Any: true},
	}}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[{"id":"router:a@file","kind":"router","name":"a@file",` +
		`"hosts":["a.example"],"hostPatterns":["^b"],"anyHost":true,"paths":["/api"],"pathPatterns":["^/v1"],"anyPath":true}],` +
		`"edges":[]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

// A child's effective hosts are sent even when empty: then no request reaches it.
func TestGetGraph_ChildEffectiveHosts_AreInJSON(t *testing.T) {
	reached, unreachable := graph.Hosts{Names: []string{"a.example"}}, graph.Hosts{}
	g := graph.Graph{Nodes: []graph.Node{
		{ID: graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}, EffectiveHosts: &reached},
		{ID: graph.NodeID{Kind: graph.KindRouter, Name: "b@file"}, EffectiveHosts: &unreachable},
	}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[{"id":"router:a@file","kind":"router","name":"a@file","effectiveHosts":{"hosts":["a.example"]}},` +
		`{"id":"router:b@file","kind":"router","name":"b@file","effectiveHosts":{}}],` +
		`"edges":[]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

// An open way is spelled out: the UI never has to read an empty guard.
// The router of an entrypoint redirect is marked.
func TestGetGraph_RouterWaysAndEntryPointRedirect_AreInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{{
		ID:   graph.NodeID{Kind: graph.KindRouter, Name: "a@file"},
		Ways: []graph.Way{{EntryPoint: "web", Guard: graph.GuardNone}, {EntryPoint: "websecure", Guard: graph.GuardLogin}},
	}, {
		ID:                 graph.NodeID{Kind: graph.KindRouter, Name: "web-to-websecure@internal"},
		EntryPointRedirect: true,
	}}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[{"id":"router:a@file","kind":"router","name":"a@file",` +
		`"ways":[{"entryPoint":"entrypoint:web","guard":"none"},{"entryPoint":"entrypoint:websecure","guard":"login"}]},` +
		`{"id":"router:web-to-websecure@internal","kind":"router","name":"web-to-websecure@internal","entryPointRedirect":true}],` +
		`"edges":[]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_PlaceholderService_IsMarkedInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{{ID: graph.NodeID{Kind: graph.KindService, Name: "noop@internal"}, Placeholder: true}}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[{"id":"service:noop@internal","kind":"service","name":"noop@internal","placeholder":true}],"edges":[]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_EntryPointZones_AreInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{
		{ID: graph.NodeID{Kind: graph.KindEntryPoint, Name: "public"}, Zone: graph.ZonePublic, ZoneSource: graph.ZoneSourceConfigured},
		{ID: graph.NodeID{Kind: graph.KindEntryPoint, Name: "web"}, Zone: graph.ZoneUnknown},
	}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[` +
		`{"id":"entrypoint:public","kind":"entrypoint","name":"public","zone":"public","zoneSource":"configured"},` +
		`{"id":"entrypoint:web","kind":"entrypoint","name":"web","zone":"unknown"}],` +
		`"edges":[]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_EntryPointSettings_AreInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{
		{ID: graph.NodeID{Kind: graph.KindEntryPoint, Name: "web"}, Address: ":80", RedirectTo: "websecure"},
		{ID: graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"}, Address: ":443", Middlewares: []string{"lan-allow@file"}},
	}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[` +
		`{"id":"entrypoint:web","kind":"entrypoint","name":"web","address":":80","redirectTo":"entrypoint:websecure"},` +
		`{"id":"entrypoint:websecure","kind":"entrypoint","name":"websecure","middlewares":["lan-allow@file"],"address":":443"}],` +
		`"edges":[]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_Middlewares_AreListedBesideTheGraph(t *testing.T) {
	g := graph.Graph{Middlewares: []graph.Middleware{
		{Name: "lan-allow@file", Type: "ipallowlist", Status: graph.StatusEnabled, SourceRanges: []string{"10.0.0.0/8"}},
		{Name: "auth@file", Type: "basicauth", Status: graph.StatusEnabled},
	}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[],"edges":[],"middlewares":[` +
		`{"name":"lan-allow@file","type":"ipallowlist","status":"enabled","sourceRanges":["10.0.0.0/8"]},` +
		`{"name":"auth@file","type":"basicauth","status":"enabled"}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

// The UI shows a chain's members; roles are resolved through them.
func TestGetGraph_ChainMembers_AreInJSON(t *testing.T) {
	g := graph.Graph{Middlewares: []graph.Middleware{
		{Name: "secure@file", Type: "chain", Chain: []string{"auth@file", "strip@file"}, Role: graph.RoleOther},
	}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[],"edges":[],"middlewares":[` +
		`{"name":"secure@file","type":"chain","chain":["auth@file","strip@file"],"role":"other"}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_MiddlewareRoles_AreInJSON(t *testing.T) {
	g := graph.Graph{Middlewares: []graph.Middleware{
		{Name: "lan-allow@file", Type: "ipallowlist", Role: graph.RoleAllow},
		{Name: "gone@file", Role: graph.RoleMissing},
	}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[],"edges":[],"middlewares":[` +
		`{"name":"lan-allow@file","type":"ipallowlist","role":"allow"},` +
		`{"name":"gone@file","type":"","role":"missing"}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_PrecedenceTies_AreListedApartFromTies(t *testing.T) {
	g := graph.Graph{RouterOrders: []graph.RouterOrder{{
		EntryPoint: "web", Routers: []string{"app@docker", "app@file"},
		PrecedenceTies: []graph.Tie{{First: "app@docker", Second: "app@file"}},
	}}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[],"edges":[],"routerOrders":[` +
		`{"entryPoint":"entrypoint:web","routers":["router:app@docker","router:app@file"],` +
		`"precedenceTies":[{"first":"router:app@docker","second":"router:app@file"}]}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_RouterOrders_AreListedBesideTheGraph(t *testing.T) {
	g := graph.Graph{RouterOrders: []graph.RouterOrder{
		{EntryPoint: "web", Routers: []string{"plain@file"}},
		{
			EntryPoint: "web", TLS: true, Routers: []string{"api@file", "app@file"},
			Ties: []graph.Tie{{First: "api@file", Second: "app@file"}},
		},
	}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[],"edges":[],"routerOrders":[` +
		`{"entryPoint":"entrypoint:web","routers":["router:plain@file"]},` +
		`{"entryPoint":"entrypoint:web","tls":true,"routers":["router:api@file","router:app@file"],"ties":[{"first":"router:api@file","second":"router:app@file"}]}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_ChildOrders_AreListedPerParent(t *testing.T) {
	g := graph.Graph{ChildOrders: []graph.ChildOrder{{
		Parent: "parent@file", Routers: []string{"a@file", "b@file"},
		Ties: []graph.Tie{{First: "a@file", Second: "b@file"}},
	}}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[],"edges":[],"childOrders":[` +
		`{"parent":"router:parent@file","routers":["router:a@file","router:b@file"],"ties":[{"first":"router:a@file","second":"router:b@file"}]}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

// A finding names the node it concerns; only router findings name a router.
func TestGetGraph_Findings_NameTheirNode(t *testing.T) {
	g := graph.Graph{Findings: []graph.Finding{
		{Level: graph.LevelNote, Node: graph.NodeID{Kind: graph.KindRouter, Name: "app@file"}, Router: "app@file", Title: "t"},
		{Level: graph.LevelNote, Node: graph.NodeID{Kind: graph.KindService, Name: "unused@file"}, Title: "u"},
	}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[],"edges":[],"findings":[` +
		`{"level":"note","node":"router:app@file","router":"app@file","title":"t"},` +
		`{"level":"note","node":"service:unused@file","title":"u"}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_Findings_AreListedBesideTheGraph(t *testing.T) {
	g := graph.Graph{Findings: []graph.Finding{{
		Check: graph.CheckStatus, Level: graph.LevelError, Node: graph.NodeID{Kind: graph.KindRouter, Name: "app@file"}, Router: "app@file",
		Hosts: graph.Hosts{Names: []string{"a.example"}, Patterns: []string{`^b\.`}, Any: true},
		Title: "Router disabled", Detail: `the service "<x>" does not exist`,
	}}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[],"edges":[],"findings":[{"check":"status","level":"error","node":"router:app@file","router":"app@file",` +
		`"hosts":["a.example"],"hostPatterns":["^b\\."],"anyHost":true,` +
		`"title":"Router disabled","detail":"the service \"\u003cx\u003e\" does not exist"}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

func TestGetGraph_ServiceServersAndStatus_AreInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{
		{ID: graph.NodeID{Kind: graph.KindService, Name: "app@file"}, Servers: []string{"http://10.0.0.5:8080"}, Status: graph.StatusEnabled},
	}}

	rec := get(t, web.NewHandler(staticSource(g), discardLogger(), options()), "/api/graph")

	want := `{"nodes":[` +
		`{"id":"service:app@file","kind":"service","name":"app@file","servers":["http://10.0.0.5:8080"],"status":"enabled"}],` +
		`"edges":[]}` + "\n"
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
