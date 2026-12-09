package graph_test

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestTraceRequest_MatchingRouter_RoutesToItsServiceAndServers(t *testing.T) {
	routing := tracedRouting(orderedRouter("app@file", "Host(`app.example`)", 10))
	routing.Services = []graph.Service{{Name: "app@file", Servers: []string{"http://10.0.0.5:8080"}}}

	got := mustTraceRequest(t, routing, "http://app.example/")

	assertTrace(t, got, graph.Trace{
		EntryPoint: "web", Outcome: graph.OutcomeRouted, Routers: []graph.RouterStep{{Name: "app@file"}},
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

	if takenBy(got) != "specific@file" {
		t.Errorf("router = %q, want specific@file", takenBy(got))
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

			if takenBy(got) != test.wantRouter || got.TLS != test.wantTLS {
				t.Errorf("router, TLS = %q, %v, want %q, %v", takenBy(got), got.TLS, test.wantRouter, test.wantTLS)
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
		!slices.Equal(got.Routers[0].Middlewares, []string{"auth@file"}) {
		t.Errorf("entrypoint, router middlewares = %v, %v, want [crowdsec@file], [auth@file]",
			got.EntryPointMiddlewares, got.Routers[0].Middlewares)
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

	if want := []string{"by-header@file", "legacy@file"}; takenBy(got) != "app@file" || !slices.Equal(got.Candidates, want) {
		t.Errorf("router, candidates = %q, %v, want app@file, %v", takenBy(got), got.Candidates, want)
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

	if takenBy(got) != "tie-a@file" || !slices.Equal(got.Candidates, []string{"tie-b@file"}) {
		t.Errorf("router, candidates = %q, %v, want tie-a@file, [tie-b@file]", takenBy(got), got.Candidates)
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

	if takenBy(got) != "app@docker" || !slices.Equal(got.PrecedenceOver, []string{"app@file"}) {
		t.Errorf("router, precedence over = %q, %v, want app@docker, [app@file]", takenBy(got), got.PrecedenceOver)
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

	assertTrace(t, got, graph.Trace{EntryPoint: "web", Outcome: graph.OutcomeRouted, Routers: []graph.RouterStep{{Name: "app@file"}}, Service: "app@file"})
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
		EntryPoint: "web", Outcome: graph.OutcomeChildrenNotTraced, Routers: []graph.RouterStep{{Name: "parent@file", Middlewares: []string{"auth@file"}}},
	})
}

// An entrypoint redirect is Traefik's internal router; the redirected request
// arrives on the target entrypoint with the redirect's scheme.
func TestTraceRequest_EntryPointRedirect_IsFollowedToItsTarget(t *testing.T) {
	app := orderedRouter("app@file", "Host(`app.example`)", 10)
	app.EntryPoints = []string{"websecure"}
	app.TLS = true
	routing := withEntryPointRedirect(tracedRouting(app), "web", "websecure", "https")

	got := mustTraceHops(t, routing, "http://app.example/")

	if len(got) != 2 {
		t.Fatalf("hops = %+v, want web and websecure", got)
	}
	assertTrace(t, got[0], graph.Trace{
		EntryPoint: "web", Outcome: graph.OutcomeRedirected, Routers: []graph.RouterStep{{
			Name: "web-to-websecure@internal", Middlewares: []string{"redirect-web-to-websecure@internal"},
		}},
		RedirectedBy: "redirect-web-to-websecure@internal", Service: "noop@internal",
	})
	assertTrace(t, got[1], graph.Trace{
		EntryPoint: "websecure", TLS: true, Outcome: graph.OutcomeRouted, Routers: []graph.RouterStep{{Name: "app@file"}}, Service: "app@file",
	})
}

func TestTraceRequest_EntryPointRedirectBackToAPassedHandler_IsALoop(t *testing.T) {
	routing := withEntryPointRedirect(
		withEntryPointRedirect(tracedRouting(), "web", "websecure", "http"),
		"websecure", "web", "http")

	got := mustTraceHops(t, routing, "http://app.example/")

	outcomes := lo.Map(got, func(hop graph.Trace, _ int) graph.Outcome { return hop.Outcome })
	if want := []graph.Outcome{graph.OutcomeRedirected, graph.OutcomeRedirectLoop}; !slices.Equal(outcomes, want) {
		t.Errorf("outcomes = %v, want %v", outcomes, want)
	}
}

// Like the e2e entrypoint bounce: a redirect with a configured priority ties
// with a file router, which Traefik tries first by the default precedence.
func TestTraceRequest_RouterBeatingTheEntryPointRedirect_IsNotRedirected(t *testing.T) {
	bounceApp := orderedRouter("bounce-app@file", "Host(`bounce.example`)", 50)
	routing := withRedirectPriority(withEntryPointRedirect(tracedRouting(bounceApp), "web", "websecure", "https"), 50)

	t.Run("its host", func(t *testing.T) {
		got := mustTraceRequest(t, routing, "http://bounce.example/")

		if takenBy(got) != "bounce-app@file" || !slices.Equal(got.PrecedenceOver, []string{"web-to-websecure@internal"}) {
			t.Errorf("router, precedence over = %q, %v, want bounce-app@file, [web-to-websecure@internal]",
				takenBy(got), got.PrecedenceOver)
		}
	})
	t.Run("another host", func(t *testing.T) {
		if got := mustTraceHops(t, routing, "http://other.example/"); len(got) != 2 {
			t.Errorf("hops = %+v, want web, then websecure", got)
		}
	})
}

// The trace only follows a redirect to an entrypoint Traefik lists.
func TestTraceRequest_EntryPointRedirectToAnUnlistedEntryPoint_IsNotFollowed(t *testing.T) {
	routing := withEntryPointRedirect(tracedRouting(), "web", "ghost", "https")

	got := mustTraceRequest(t, routing, "http://app.example/")

	if got.Outcome != graph.OutcomeRedirected || takenBy(got) != "web-to-ghost@internal" {
		t.Errorf("outcome, router = %q, %q, want redirected, web-to-ghost@internal", got.Outcome, takenBy(got))
	}
}

// withRedirectPriority is routing with its internal redirect routers at a
// configured priority instead of Traefik's default MaxInt64-1.
func withRedirectPriority(routing graph.Routing, priority int64) graph.Routing {
	routing.Routers = lo.Map(routing.Routers, func(r graph.Router, _ int) graph.Router {
		if r.Provider == "internal" {
			r.Priority = priority
		}
		return r
	})
	return routing
}

// withEntryPointRedirect is routing with Traefik's redirect from one entrypoint
// to another: the internal router and middleware it creates for it.
func withEntryPointRedirect(routing graph.Routing, from, to, scheme string) graph.Routing {
	name := from + "-to-" + to
	redirect := graph.Router{
		Name: name + "@internal", Provider: "internal", EntryPoints: []string{from},
		Middlewares: []string{"redirect-" + name + "@internal"}, Service: "noop@internal",
		Status: graph.StatusEnabled, Rule: "HostRegexp(`^.+$`)", Priority: math.MaxInt64 - 1,
	}
	routing.Routers = append(slices.Clone(routing.Routers), redirect)
	routing.Middlewares = append(slices.Clone(routing.Middlewares),
		graph.Middleware{Name: "redirect-" + name + "@internal", Type: "redirectscheme"})
	routing.EntryPoints = lo.Map(routing.EntryPoints, func(ep graph.EntryPoint, _ int) graph.EntryPoint {
		if ep.Name == from {
			ep.RedirectTo, ep.RedirectScheme = to, scheme
		}
		return ep
	})
	return routing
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

// takenBy is the router that takes the traced request, the innermost of its
// router steps; empty if none does.
func takenBy(trace graph.Trace) string {
	if len(trace.Routers) == 0 {
		return ""
	}
	return trace.Routers[len(trace.Routers)-1].Name
}

func assertTrace(t *testing.T, got, want graph.Trace) {
	t.Helper()
	// %+v prints nil and empty slices alike: the trace doesn't distinguish them.
	if fmt.Sprintf("%+v", got) != fmt.Sprintf("%+v", want) {
		t.Errorf("trace = %+v\nwant    %+v", got, want)
	}
}
