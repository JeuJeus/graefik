package traefik_test

import (
	"errors"
	"fmt"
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

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/traefik"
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

	got := mustRouters(t, server)

	want := []graph.Router{{
		Name:        "web@docker",
		Provider:    "docker",
		EntryPoints: []string{"web", "websecure"},
		Service:     "app@docker",
		Status:      graph.StatusEnabled,
	}}
	assertRouters(t, got, want)
}

// Traefik qualifies names without "@provider" with the router's own provider;
// the router keeps it for references the domain qualifies later (entrypoint
// middlewares).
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

	got := mustRouters(t, server)

	want := []graph.Router{{
		Name:        "api-v1@myprovider",
		Provider:    "myprovider",
		Middlewares: []string{"strip@myprovider", "auth@file"},
		Service:     "v1@myprovider",
		Parents:     []string{"api@file"},
		Status:      graph.StatusDisabled,
		Errors:      []string{"some error"},
	}}
	assertRouters(t, got, want)
}

func TestRouters_MatchSettings_AreReturnedWithTLSAsFlag(t *testing.T) {
	server := fakeTraefik(t, `[
		{"name": "secure@file", "provider": "file", "rule": "Host(\u0060a.example\u0060)", "priority": 1000, "tls": {"certResolver": "le"}},
		{"name": "plain@file", "provider": "file", "rule": "PathPrefix(\u0060/\u0060)", "priority": 15, "ruleSyntax": "v2"}
	]`)

	got := mustRouters(t, server)

	want := []graph.Router{
		{Name: "secure@file", Provider: "file", Rule: "Host(`a.example`)", Priority: 1000, TLS: true, Status: graph.StatusUnknown},
		{Name: "plain@file", Provider: "file", RuleSyntax: "v2", Rule: "PathPrefix(`/`)", Priority: 15, Status: graph.StatusUnknown},
	}
	assertRouters(t, got, want)
}

// Entrypoint middlewares stay as configured: an unqualified name belongs to
// the provider of each router using the entrypoint, not to one fixed provider.
func TestEntryPoints_ReturnsAddressRawMiddlewaresAndRedirectTarget(t *testing.T) {
	server := fakeList(t, "/api/entrypoints", `[
		{"name": "web", "address": ":80", "transport": {"lifeCycle": {"graceTimeOut": "10s"}},
		 "http": {"redirections": {"entryPoint": {"to": "websecure", "scheme": "https", "permanent": true}}}},
		{"name": "websecure", "address": ":443", "http": {"middlewares": ["lan-allow", "headers@file"]}},
		{"name": "metrics", "address": ":8082"}
	]`)

	got, err := newClient(t, server).EntryPoints(t.Context())
	if err != nil {
		t.Fatalf("EntryPoints: unexpected error: %v", err)
	}

	want := []graph.EntryPoint{
		{Name: "web", Address: ":80", RedirectTo: "websecure", RedirectScheme: "https"},
		{Name: "websecure", Address: ":443", Middlewares: []string{"lan-allow", "headers@file"}},
		{Name: "metrics", Address: ":8082"},
	}
	if !slices.EqualFunc(got, want, entryPointsEqual) {
		t.Errorf("entrypoints = %+v, want %+v", got, want)
	}
}

// The redirect scheme picks the handler the redirected request reaches on its
// target entrypoint: TLS routers for https, the others for http.
func TestEntryPoints_ReturnsRedirectScheme(t *testing.T) {
	server := fakeList(t, "/api/entrypoints", `[
		{"name": "web", "address": ":80",
		 "http": {"redirections": {"entryPoint": {"to": "alt", "scheme": "http", "permanent": true}}}}
	]`)

	got, err := newClient(t, server).EntryPoints(t.Context())
	if err != nil {
		t.Fatalf("EntryPoints: unexpected error: %v", err)
	}

	if len(got) != 1 || got[0].RedirectScheme != "http" {
		t.Errorf("entrypoints = %+v, want web with redirect scheme http", got)
	}
}

// Request options as the API reports them (apifacts): sanitizePath always,
// encodeQuerySemicolons only when set. A missing sanitizePath is off, as
// Traefik reads it (v3.8.1 server_entrypoint_tcp.go).
func TestEntryPoints_ReturnsRequestOptions(t *testing.T) {
	server := fakeList(t, "/api/entrypoints", `[
		{"name": "web", "http": {"sanitizePath": true}},
		{"name": "raw", "http": {"sanitizePath": false, "encodeQuerySemicolons": true}},
		{"name": "bare"}
	]`)

	got, err := newClient(t, server).EntryPoints(t.Context())
	if err != nil {
		t.Fatalf("EntryPoints: unexpected error: %v", err)
	}

	want := []graph.RequestOptions{{SanitizePath: true}, {EncodeQuerySemicolons: true}, {}}
	if gotOptions := lo.Map(got, func(ep graph.EntryPoint, _ int) graph.RequestOptions { return ep.Request }); !slices.Equal(gotOptions, want) {
		t.Errorf("request options = %+v, want %+v", gotOptions, want)
	}
}

// encodedCharacters is reported only when set, and then without the allow
// fields that are false (apifacts): each of those denies its character.
func TestEntryPoints_ReturnsDeniedEncodedCharacters(t *testing.T) {
	server := fakeList(t, "/api/entrypoints", `[
		{"name": "strict", "http": {"encodedCharacters": {
			"allowEncodedBackSlash": true, "allowEncodedNullCharacter": true, "allowEncodedSemicolon": true,
			"allowEncodedPercent": true, "allowEncodedQuestionMark": true, "allowEncodedHash": true}}},
		{"name": "strictest", "http": {"encodedCharacters": {}}},
		{"name": "default", "http": {}}
	]`)

	got, err := newClient(t, server).EntryPoints(t.Context())
	if err != nil {
		t.Fatalf("EntryPoints: unexpected error: %v", err)
	}

	want := [][]byte{[]byte("/"), []byte("/\\\x00;%?#"), nil}
	if gotDenied := lo.Map(got, func(ep graph.EntryPoint, _ int) []byte { return ep.DeniedEncodedCharacters }); !slices.EqualFunc(gotDenied, want, slices.Equal) {
		t.Errorf("denied encoded characters = %q, want %q", gotDenied, want)
	}
}

// An ipStrategy that reads the client from X-Forwarded-For (depth, excludedIPs)
// lets the client choose the address the allow-list sees.
func TestMiddlewares_AllowListReadingForwardedFor_IsMarked(t *testing.T) {
	server := fakeList(t, "/api/http/middlewares", `[
		{"name": "plain@file", "provider": "file", "type": "ipallowlist", "status": "enabled", "ipAllowList": {"sourceRange": ["10.0.0.0/8"]}},
		{"name": "depth@file", "provider": "file", "type": "ipallowlist", "status": "enabled", "ipAllowList": {"sourceRange": ["10.0.0.0/8"], "ipStrategy": {"depth": 1}}},
		{"name": "excluded@file", "provider": "file", "type": "ipallowlist", "status": "enabled", "ipAllowList": {"sourceRange": ["10.0.0.0/8"], "ipStrategy": {"excludedIPs": ["1.2.3.4"]}}},
		{"name": "remote@file", "provider": "file", "type": "ipallowlist", "status": "enabled", "ipAllowList": {"sourceRange": ["10.0.0.0/8"], "ipStrategy": {"ipv6Subnet": 64}}}
	]`)

	got, err := newClient(t, server).Middlewares(t.Context())
	if err != nil {
		t.Fatal(err)
	}

	want := []bool{false, true, true, false}
	if marked := lo.Map(got, func(m graph.Middleware, _ int) bool { return m.ReadsForwardedFor }); !slices.Equal(marked, want) {
		t.Errorf("reads X-Forwarded-For = %v, want %v", marked, want)
	}
}

// Middleware config holds credentials (basicAuth hashes, header tokens,
// forwardAuth URLs, plugin API keys); only allowlisted fields may come out.
func TestMiddlewares_ReturnsOnlyAllowlistedFields(t *testing.T) {
	server := fakeList(t, "/api/http/middlewares", `[
		{"name": "lan-allow@file", "provider": "file", "type": "ipallowlist", "status": "enabled",
		 "ipAllowList": {"sourceRange": ["10.0.0.0/8", "192.168.0.0/16"], "ipStrategy": {"depth": 1}}, "usedBy": ["a@file"]},
		{"name": "auth@file", "provider": "file", "type": "basicauth", "status": "enabled",
		 "basicAuth": {"users": ["admin:SECRET-HASH"], "realm": "SECRET-REALM"}},
		{"name": "headers@file", "provider": "file", "type": "headers", "status": "warning",
		 "headers": {"customRequestHeaders": {"Authorization": "Bearer SECRET-TOKEN"}}},
		{"name": "sso@docker", "provider": "docker", "type": "forwardauth", "status": "disabled",
		 "forwardAuth": {"address": "https://user:SECRET-PASSWORD@auth.internal/verify"}, "error": ["SECRET-ERROR"]},
		{"name": "crowdsec@docker", "provider": "docker", "type": "crowdsec-bouncer-traefik-plugin", "status": "enabled",
		 "plugin": {"crowdsec-bouncer-traefik-plugin": {"crowdsecLapiKey": "SECRET-KEY"}}}
	]`)

	got, err := newClient(t, server).Middlewares(t.Context())
	if err != nil {
		t.Fatalf("Middlewares: unexpected error: %v", err)
	}

	want := []graph.Middleware{
		{Name: "lan-allow@file", Type: "ipallowlist", Status: graph.StatusEnabled, SourceRanges: []string{"10.0.0.0/8", "192.168.0.0/16"}},
		{Name: "auth@file", Type: "basicauth", Status: graph.StatusEnabled},
		{Name: "headers@file", Type: "headers", Status: graph.StatusWarning},
		{Name: "sso@docker", Type: "forwardauth", Status: graph.StatusDisabled},
		{Name: "crowdsec@docker", Type: "crowdsec-bouncer-traefik-plugin", Status: graph.StatusEnabled},
	}
	if !slices.EqualFunc(got, want, middlewaresEqual) {
		t.Errorf("middlewares = %+v, want %+v", got, want)
	}
	if dump := fmt.Sprintf("%#v", got); strings.Contains(dump, "SECRET") {
		t.Errorf("middlewares leak a secret: %s", dump)
	}
}

// A parent router's path rewrites change the path its children see; the
// fields that describe them are allowlisted, nothing else of their config.
func TestMiddlewares_ReturnsPathRewrites(t *testing.T) {
	server := fakeList(t, "/api/http/middlewares", `[
		{"name": "strip@file", "type": "stripprefix", "status": "enabled",
		 "stripPrefix": {"prefixes": ["/a", "/b"]}},
		{"name": "strip-regex@file", "type": "stripprefixregex", "status": "enabled",
		 "stripPrefixRegex": {"regex": ["^/v[0-9]+"]}},
		{"name": "replace@file", "type": "replacepath", "status": "enabled", "replacePath": {"path": "/new"}},
		{"name": "replace-regex@file", "type": "replacepathregex", "status": "enabled",
		 "replacePathRegex": {"regex": "^/old/(.*)", "replacement": "/new/$1"}},
		{"name": "add@file", "type": "addprefix", "status": "enabled", "addPrefix": {"prefix": "/added"}}
	]`)

	got, err := newClient(t, server).Middlewares(t.Context())
	if err != nil {
		t.Fatalf("Middlewares: unexpected error: %v", err)
	}

	want := []graph.PathRewrite{
		{Prefixes: []string{"/a", "/b"}},
		{Regexes: []string{"^/v[0-9]+"}},
		{Path: "/new"},
		{Regex: "^/old/(.*)", Replacement: "/new/$1"},
		{Prefix: "/added"},
	}
	rewrites := lo.Map(got, func(m graph.Middleware, _ int) graph.PathRewrite { return m.PathRewrite })
	if fmt.Sprintf("%+v", rewrites) != fmt.Sprintf("%+v", want) {
		t.Errorf("path rewrites = %+v, want %+v", rewrites, want)
	}
}

// Traefik qualifies a chain's members with the chain's provider, as it does a
// router's middlewares.
func TestMiddlewares_ReturnsChainMembersQualified(t *testing.T) {
	server := fakeList(t, "/api/http/middlewares", `[
		{"name": "secure@docker", "provider": "docker", "type": "chain", "status": "enabled",
		 "chain": {"middlewares": ["auth", "strip@file"]}}
	]`)

	got, err := newClient(t, server).Middlewares(t.Context())
	if err != nil {
		t.Fatalf("Middlewares: unexpected error: %v", err)
	}

	want := []string{"auth@docker", "strip@file"}
	if len(got) != 1 || !slices.Equal(got[0].Chain, want) {
		t.Errorf("middlewares = %+v, want one chain of %v", got, want)
	}
}

// A server URL may carry credentials (http://user:password@host); they are
// stripped, and a URL too broken to strip them from, or without "//" so that
// they hide in its opaque part, is left out.
func TestServices_ReturnsServerURLsWithoutCredentials(t *testing.T) {
	server := fakeList(t, "/api/http/services", `[
		{"name": "app@docker", "provider": "docker", "type": "loadbalancer", "status": "enabled",
		 "loadBalancer": {"servers": [
			{"url": "http://10.0.0.5:8080"},
			{"url": "https://user:SECRET-PASSWORD@10.0.0.6/base"},
			{"url": "http://user:SECRET-BROKEN@[::1"},
			{"url": "user:SECRET-OPAQUE@backend:8080"},
			{"url": "http:user:SECRET-NO-SLASHES@backend"}
		 ]},
		 "serverStatus": {"http://10.0.0.5:8080": "UP"}, "usedBy": ["a@docker"]},
		{"name": "canary@file", "provider": "file", "type": "weighted", "status": "warning",
		 "weighted": {"services": [{"name": "app@docker", "weight": 1}]}},
		{"name": "noop@internal", "provider": "internal", "status": "enabled"}
	]`)

	got, err := newClient(t, server).Services(t.Context())
	if err != nil {
		t.Fatalf("Services: unexpected error: %v", err)
	}

	want := []graph.Service{
		{Name: "app@docker", Servers: []string{"http://10.0.0.5:8080", "https://10.0.0.6/base"}, Status: graph.StatusEnabled},
		{Name: "canary@file", Status: graph.StatusWarning},
		{Name: "noop@internal", Status: graph.StatusEnabled},
	}
	if !slices.EqualFunc(got, want, servicesEqual) {
		t.Errorf("services = %+v, want %+v", got, want)
	}
	if dump := fmt.Sprintf("%#v", got); strings.Contains(dump, "SECRET") {
		t.Errorf("services leak a secret: %s", dump)
	}
}

func TestRouters_ParentRouterWithoutService_KeepsServiceEmpty(t *testing.T) {
	server := fakeTraefik(t, `[{"name": "api@myprovider", "provider": "myprovider", "using": ["websecure"], "status": "enabled"}]`)

	got := mustRouters(t, server)

	assertRouters(t, got, []graph.Router{{Name: "api@myprovider", Provider: "myprovider", EntryPoints: []string{"websecure"}, Status: graph.StatusEnabled}})
}

// Status is untrusted text; the graph only ever carries one of its known values.
func TestRouters_UnknownStatus_BecomesStatusUnknown(t *testing.T) {
	server := fakeTraefik(t, `[{"name": "a@file", "service": "svc@file", "status": "<b>new-status</b>"}]`)

	got := mustRouters(t, server)

	assertRouters(t, got, []graph.Router{{Name: "a@file", Service: "svc@file", Status: graph.StatusUnknown}})
}

// A truncated or concatenated response must not be half-trusted.
func TestRouters_TrailingDataAfterJSON_ReturnsError(t *testing.T) {
	server := fakeTraefik(t, `[{"name": "a@file", "service": "svc@file"}]<html>proxy error</html>`)

	_, err := newClient(t, server).Routers(t.Context())

	if err == nil {
		t.Fatal("Routers: want error for trailing data, got nil")
	}
}

// A proxy that keeps the stream open after the JSON must surface as an error
// once the client timeout hits, not be swallowed while draining.
func TestRouters_StreamHeldOpenAfterJSON_ReturnsError(t *testing.T) {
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

	_, err = client.Routers(t.Context())

	if err == nil {
		t.Fatal("Routers: want timeout error, got nil")
	}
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
	server := pagedTraefik(t, map[string]page{
		"1": {body: `[{"name": "a@file", "service": "svc@file", "status": "enabled"}]`, next: "2"},
		"2": {body: `[{"name": "b@file", "service": "svc@file", "status": "enabled"}]`, next: "1"},
	})

	got := mustRouters(t, server)

	assertRouters(t, got, []graph.Router{
		{Name: "a@file", Service: "svc@file", Status: graph.StatusEnabled},
		{Name: "b@file", Service: "svc@file", Status: graph.StatusEnabled},
	})
}

// Traefik's configuration can change between page requests, shifting a router
// onto the next page as well.
func TestRouters_RouterOnTwoPages_IsReturnedOnce(t *testing.T) {
	server := pagedTraefik(t, map[string]page{
		"1": {body: `[{"name": "a@file", "service": "svc@file", "status": "enabled"}]`, next: "2"},
		"2": {body: `[{"name": "a@file", "service": "svc@file", "status": "enabled"}, {"name": "b@file", "service": "svc@file", "status": "enabled"}]`, next: "1"},
	})

	got := mustRouters(t, server)

	assertRouters(t, got, []graph.Router{
		{Name: "a@file", Service: "svc@file", Status: graph.StatusEnabled},
		{Name: "b@file", Service: "svc@file", Status: graph.StatusEnabled},
	})
}

// Traefik's json.Encoder ends each body with a newline the JSON decoder never
// reads; unless the client reads to the end, every page costs a new connection
// (and TLS handshake). The newline is sent as a separate, slightly later chunk,
// so the decoder reliably finishes before it arrives.
func TestRouters_MultiplePages_ReuseOneConnection(t *testing.T) {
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
func TestRouters_RouterOnTwoPages_NewestCopyWins(t *testing.T) {
	server := pagedTraefik(t, map[string]page{
		"1": {body: `[{"name": "a@file", "service": "old@file", "status": "enabled"}]`, next: "2"},
		"2": {body: `[{"name": "b@file", "service": "svc@file", "status": "enabled"}, {"name": "a@file", "service": "new@file", "status": "enabled"}]`, next: "1"},
	})

	got := mustRouters(t, server)

	assertRouters(t, got, []graph.Router{
		{Name: "a@file", Service: "new@file", Status: graph.StatusEnabled},
		{Name: "b@file", Service: "svc@file", Status: graph.StatusEnabled},
	})
}

// Fewer, larger pages: 10x fewer sequential round trips than Traefik's default of 100.
func TestRouters_RequestsPagesOf1000(t *testing.T) {
	server := routersServer(t, func(w http.ResponseWriter, r *http.Request) {
		if got := r.URL.Query().Get("per_page"); got != "1000" {
			t.Errorf("per_page = %q, want 1000", got)
		}
		w.Header().Set("X-Next-Page", "1")
		_, _ = w.Write([]byte(`[]`))
	})

	mustRouters(t, server)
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
	body := "[" + strings.Repeat(router, 17<<20/len(router)) // above the 16 MiB limit + `{"name": "b@file", "service": "svc@file"}]`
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
	if !slices.EqualFunc(got, want, routersEqual) {
		t.Errorf("routers = %+v, want %+v", got, want)
	}
}

func routersEqual(a, b graph.Router) bool {
	return a.Name == b.Name && a.Provider == b.Provider && a.Service == b.Service && a.Status == b.Status &&
		a.Rule == b.Rule && a.RuleSyntax == b.RuleSyntax && a.Priority == b.Priority && a.TLS == b.TLS && routerListsEqual(a, b)
}

func routerListsEqual(a, b graph.Router) bool {
	return slices.Equal(a.EntryPoints, b.EntryPoints) && slices.Equal(a.Middlewares, b.Middlewares) &&
		slices.Equal(a.Parents, b.Parents) && slices.Equal(a.Errors, b.Errors)
}

func entryPointsEqual(a, b graph.EntryPoint) bool {
	return a.Name == b.Name && a.Address == b.Address && a.RedirectTo == b.RedirectTo &&
		a.RedirectScheme == b.RedirectScheme && slices.Equal(a.Middlewares, b.Middlewares)
}

func middlewaresEqual(a, b graph.Middleware) bool {
	return a.Name == b.Name && a.Type == b.Type && a.Status == b.Status && slices.Equal(a.SourceRanges, b.SourceRanges)
}

func servicesEqual(a, b graph.Service) bool {
	return a.Name == b.Name && a.Status == b.Status && slices.Equal(a.Servers, b.Servers)
}

// fakeTraefik serves body as the only page of GET /api/http/routers.
func fakeTraefik(t *testing.T, body string) *httptest.Server {
	t.Helper()
	return fakeList(t, "/api/http/routers", body)
}

// fakeList serves body as the only page of the Traefik list at path.
func fakeList(t *testing.T, path, body string) *httptest.Server {
	t.Helper()
	return apiServer(t, path, pagesHandler(t, map[string]page{"1": {body: body, next: "1"}}))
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

func mustRouters(t *testing.T, server *httptest.Server) []graph.Router {
	t.Helper()
	routers, err := newClient(t, server).Routers(t.Context())
	if err != nil {
		t.Fatalf("Routers: unexpected error: %v", err)
	}
	return routers
}

// routersServer fakes Traefik's GET /api/http/routers with handle; configure
// can adjust the server (e.g. hook connection states) before it starts.
func routersServer(t *testing.T, handle http.HandlerFunc, configure ...func(*http.Server)) *httptest.Server {
	t.Helper()
	return apiServer(t, "/api/http/routers", handle, configure...)
}

// apiServer fakes Traefik's GET path with handle; any other request fails the test.
func apiServer(t *testing.T, path string, handle http.HandlerFunc, configure ...func(*http.Server)) *httptest.Server {
	t.Helper()
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != path {
			t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		handle(w, r)
	}))
	for _, c := range configure {
		c(server.Config)
	}
	server.Start()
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
