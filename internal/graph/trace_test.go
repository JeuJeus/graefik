package graph_test

import (
	"errors"
	"fmt"
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestTraceRequest_MatchingRouter_RoutesToItsServiceAndServers(t *testing.T) {
	routing := tracedRouting(orderedRouter("app@file", "Host(`app.example`)", 10))
	routing.Services = []graph.Service{{Name: "app@file", Servers: []string{"http://10.0.0.5:8080"}}}

	got := mustTraceRequest(t, routing, "http://app.example/")

	assertTrace(t, got, graph.Trace{
		EntryPoint: "web", Outcome: graph.OutcomeRouted, Router: "app@file",
		Service: "app@file", Servers: []string{"http://10.0.0.5:8080"},
	})
}

// Traefik tries the entrypoint's routers highest priority first; routers on
// other entrypoints never see the request.
func TestTraceRequest_FirstMatchInPriorityOrderOnTheEntryPoint_Wins(t *testing.T) {
	elsewhere := orderedRouter("elsewhere@file", "Host(`app.example`)", 99)
	elsewhere.EntryPoints = []string{"websecure"}
	routing := tracedRouting(
		orderedRouter("broad@file", "Host(`app.example`)", 10),
		elsewhere,
		orderedRouter("specific@file", "Host(`app.example`) && PathPrefix(`/api`)", 20),
		orderedRouter("other-host@file", "Host(`other.example`)", 30),
	)

	got := mustTraceRequest(t, routing, "http://app.example/api/users")

	if got.Router != "specific@file" {
		t.Errorf("router = %q, want specific@file", got.Router)
	}
}

// The URL scheme picks the handler: Traefik sends TLS connections to the
// entrypoint's TLS routers and the rest to its other routers (v3.8.1
// pkg/server/router/tcp ServeTCP).
func TestTraceRequest_SchemePicksTLSOrPlainRouters(t *testing.T) {
	secure := orderedRouter("secure@file", "Host(`app.example`)", 10)
	secure.TLS = true
	routing := tracedRouting(secure, orderedRouter("plain@file", "Host(`app.example`)", 10))
	for _, test := range []struct {
		url, wantRouter string
		wantTLS         bool
	}{
		{"https://app.example/", "secure@file", true},
		{"http://app.example/", "plain@file", false},
	} {
		t.Run(test.url, func(t *testing.T) {
			got := mustTraceRequest(t, routing, test.url)

			if got.Router != test.wantRouter || got.TLS != test.wantTLS {
				t.Errorf("router, TLS = %q, %v, want %q, %v", got.Router, got.TLS, test.wantRouter, test.wantTLS)
			}
		})
	}
}

// Traefik answers 404 itself when no router matches, also for https on an
// entrypoint without TLS routers (the default certificate's forwarder).
func TestTraceRequest_NoMatchingRouter_IsNotFound(t *testing.T) {
	routing := tracedRouting(orderedRouter("app@file", "Host(`app.example`)", 10))
	for _, rawURL := range []string{"http://other.example/", "https://app.example/"} {
		t.Run(rawURL, func(t *testing.T) {
			got := mustTraceRequest(t, routing, rawURL)

			assertTrace(t, got, graph.Trace{EntryPoint: "web", TLS: got.TLS, Outcome: graph.OutcomeNotFound})
		})
	}
}

func TestTraceRequest_EntryPointTraefikDoesNotList_IsAnError(t *testing.T) {
	routing := tracedRouting(orderedRouter("app@file", "Host(`app.example`)", 10))

	_, err := graph.TraceRequest(routing, "webb", "http://app.example/")

	if !errors.Is(err, graph.ErrUnknownEntryPoint) {
		t.Errorf("error = %v, want ErrUnknownEntryPoint", err)
	}
}

func TestTraceRequest_URLThatIsNotAbsoluteHTTP_IsAnError(t *testing.T) {
	routing := tracedRouting(orderedRouter("app@file", "Host(`app.example`)", 10))

	_, err := graph.TraceRequest(routing, "web", "ftp://app.example/")

	if !errors.Is(err, graph.ErrInvalidURL) {
		t.Errorf("error = %v, want ErrInvalidURL", err)
	}
}

// Traefik prepends the entrypoint's middlewares to the router's own chain;
// the trace shows which part comes from where.
func TestTraceRequest_ChainIsSplitIntoEntryPointAndRouterMiddlewares(t *testing.T) {
	app := orderedRouter("app@file", "Host(`app.example`)", 10)
	app.Middlewares = []string{"crowdsec@file", "auth@file"}
	routing := tracedRouting(app)
	routing.EntryPoints[0].Middlewares = []string{"crowdsec"}

	got := mustTraceRequest(t, routing, "http://app.example/")

	if !slices.Equal(got.EntryPointMiddlewares, []string{"crowdsec@file"}) ||
		!slices.Equal(got.RouterMiddlewares, []string{"auth@file"}) {
		t.Errorf("entrypoint, router middlewares = %v, %v, want [crowdsec@file], [auth@file]",
			got.EntryPointMiddlewares, got.RouterMiddlewares)
	}
}

// A URL carries no headers, method or client address, and rules we can't
// read can't be decided: such routers tried before the winner may take the
// request instead. Those tried after it never see it.
func TestTraceRequest_UndecidableRoutersTriedBeforeTheWinner_AreCandidates(t *testing.T) {
	v2 := orderedRouter("legacy@file", "Host(`app.example`)", 40)
	v2.RuleSyntax = "v2"
	routing := tracedRouting(
		orderedRouter("by-header@file", "Host(`app.example`) && Header(`X-Admin`, `1`)", 50),
		v2,
		orderedRouter("other-host@file", "Host(`other.example`) && Method(`POST`)", 30),
		orderedRouter("app@file", "Host(`app.example`)", 20),
		orderedRouter("by-method@file", "Method(`GET`)", 10),
	)

	got := mustTraceRequest(t, routing, "http://app.example/")

	if want := []string{"by-header@file", "legacy@file"}; got.Router != "app@file" || !slices.Equal(got.Candidates, want) {
		t.Errorf("router, candidates = %q, %v, want app@file, %v", got.Router, got.Candidates, want)
	}
}

// Traefik's order of equal-priority routers from one provider is undefined:
// if both match, the trace names neither as the winner.
func TestTraceRequest_TiedRoutersThatBothMatch_AreAmbiguous(t *testing.T) {
	routing := tracedRouting(
		orderedRouter("tie-a@file", "Host(`app.example`)", 20),
		orderedRouter("tie-b@file", "Host(`app.example`)", 20),
	)

	got := mustTraceRequest(t, routing, "http://app.example/")

	assertTrace(t, got, graph.Trace{
		EntryPoint: "web", Outcome: graph.OutcomeAmbiguous, Tied: []string{"tie-a@file", "tie-b@file"},
	})
}

// Our order puts tie-a before tie-b only by name; Traefik may try tie-b first.
func TestTraceRequest_UndecidableRouterTiedWithTheWinner_IsACandidate(t *testing.T) {
	routing := tracedRouting(
		orderedRouter("tie-a@file", "Host(`app.example`)", 20),
		orderedRouter("tie-b@file", "Host(`app.example`) && Method(`GET`)", 20),
	)

	got := mustTraceRequest(t, routing, "http://app.example/")

	if got.Router != "tie-a@file" || !slices.Equal(got.Candidates, []string{"tie-b@file"}) {
		t.Errorf("router, candidates = %q, %v, want tie-a@file, [tie-b@file]", got.Router, got.Candidates)
	}
}

// Traefik's default providers.precedence tries docker before file; the API
// doesn't report the precedence, so the trace says the win relies on it.
func TestTraceRequest_WinOverAnEqualPriorityRouterOfAnotherProvider_IsByPrecedence(t *testing.T) {
	fromDocker := orderedRouter("app@docker", "Host(`app.example`)", 20)
	fromDocker.Provider = "docker"
	routing := tracedRouting(
		orderedRouter("app@file", "Host(`app.example`)", 20),
		fromDocker,
		orderedRouter("unmatched@file", "Host(`app.example`) && Path(`/x`)", 20),
	)

	got := mustTraceRequest(t, routing, "http://app.example/")

	if got.Router != "app@docker" || !slices.Equal(got.PrecedenceOver, []string{"app@file"}) {
		t.Errorf("router, precedence over = %q, %v, want app@docker, [app@file]", got.Router, got.PrecedenceOver)
	}
}

// Where a redirect lands depends on port publishing outside Traefik, so the
// trace names the redirecting middleware and doesn't follow it.
func TestTraceRequest_RedirectMiddlewareInTheChain_Redirects(t *testing.T) {
	app := orderedRouter("app@file", "Host(`app.example`)", 10)
	app.Middlewares = []string{"headers@file", "to-https@file"}
	routing := tracedRouting(app)
	routing.Middlewares = []graph.Middleware{
		{Name: "headers@file", Type: "headers"},
		{Name: "to-https@file", Type: "redirectscheme"},
	}

	got := mustTraceRequest(t, routing, "http://app.example/")

	if got.Outcome != graph.OutcomeRedirected || got.RedirectedBy != "to-https@file" {
		t.Errorf("outcome, redirected by = %q, %q, want redirected, to-https@file", got.Outcome, got.RedirectedBy)
	}
}

// Traefik reports a router whose service is missing with an error; the trace
// still names the service but has no servers to show.
func TestTraceRequest_RouterWhoseServiceIsMissing_HasNoServers(t *testing.T) {
	routing := tracedRouting(orderedRouter("app@file", "Host(`app.example`)", 10))

	got := mustTraceRequest(t, routing, "http://app.example/")

	assertTrace(t, got, graph.Trace{EntryPoint: "web", Outcome: graph.OutcomeRouted, Router: "app@file", Service: "app@file"})
}

// Without a matching router Traefik answers 404, unless one of the routers
// the URL can't decide takes the request.
func TestTraceRequest_NoMatchButUndecidableRouters_IsNotFoundWithCandidates(t *testing.T) {
	routing := tracedRouting(
		orderedRouter("by-header@file", "Host(`app.example`) && Header(`X-Admin`, `1`)", 20),
		orderedRouter("other-host@file", "Host(`other.example`)", 10),
	)

	got := mustTraceRequest(t, routing, "http://app.example/")

	assertTrace(t, got, graph.Trace{EntryPoint: "web", Outcome: graph.OutcomeNotFound, Candidates: []string{"by-header@file"}})
}

// A parent router hands the request to its child routers, which D8c traces;
// until then the trace stops at the parent and says so.
func TestTraceRequest_MatchingParentRouter_LeavesItsChildrenUntraced(t *testing.T) {
	parent := orderedRouter("parent@file", "Host(`app.example`)", 10)
	parent.Service = ""
	parent.Middlewares = []string{"auth@file"}
	child := orderedRouter("child@file", "PathPrefix(`/api`)", 10)
	child.EntryPoints = nil
	child.Parents = []string{"parent@file"}

	got := mustTraceRequest(t, tracedRouting(parent, child), "http://app.example/api")

	assertTrace(t, got, graph.Trace{
		EntryPoint: "web", Outcome: graph.OutcomeChildrenNotTraced, Router: "parent@file",
		RouterMiddlewares: []string{"auth@file"},
	})
}

// tracedRouting is routers behind the entrypoints web and websecure.
func tracedRouting(routers ...graph.Router) graph.Routing {
	return graph.Routing{EntryPoints: []graph.EntryPoint{{Name: "web"}, {Name: "websecure"}}, Routers: routers}
}

// mustTraceRequest is the trace of rawURL arriving on the entrypoint web,
// which it passes without being redirected to another entrypoint.
func mustTraceRequest(t *testing.T, routing graph.Routing, rawURL string) graph.Trace {
	t.Helper()
	hops := mustTraceHops(t, routing, rawURL)
	if len(hops) != 1 {
		t.Fatalf("TraceRequest(web, %q) = %+v, want a single entrypoint", rawURL, hops)
	}
	return hops[0]
}

// mustTraceHops traces rawURL arriving on the entrypoint web.
func mustTraceHops(t *testing.T, routing graph.Routing, rawURL string) []graph.Trace {
	t.Helper()
	hops, err := graph.TraceRequest(routing, "web", rawURL)
	if err != nil {
		t.Fatalf("TraceRequest(web, %q): %v", rawURL, err)
	}
	return hops
}

func assertTrace(t *testing.T, got, want graph.Trace) {
	t.Helper()
	// %+v prints nil and empty slices alike: the trace doesn't distinguish them.
	if fmt.Sprintf("%+v", got) != fmt.Sprintf("%+v", want) {
		t.Errorf("trace = %+v\nwant    %+v", got, want)
	}
}
