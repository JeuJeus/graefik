package graph_test

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"testing"
	"unicode"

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

// The entrypoint's own request options shape what its routers see: with
// sanitizePath off, /x/../admin isn't routed as /admin.
func TestTraceRequest_EntryPointRequestOptions_ShapeTheRoutedRequest(t *testing.T) {
	routing := tracedRouting(orderedRouter("admin@file", "Path(`/admin`)", 10))
	routing.EntryPoints[0].Request = graph.RequestOptions{SanitizePath: false}

	got := mustTraceRequest(t, routing, "http://app.example/x/../admin")

	if got.Outcome != graph.OutcomeNotFound {
		t.Errorf("trace = %+v, want not found for the unsanitized path", got)
	}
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

// A chain runs its members in its place, nested chains included.
func TestTraceRequest_RedirectInsideAChain_Redirects(t *testing.T) {
	app := orderedRouter("app@file", "Host(`app.example`)", 10)
	app.Middlewares = []string{"secure@file"}
	routing := tracedRouting(app)
	routing.Middlewares = []graph.Middleware{
		{Name: "secure@file", Type: "chain", Chain: []string{"headers@file", "inner@file"}},
		{Name: "inner@file", Type: "chain", Chain: []string{"to-https@file"}},
		{Name: "headers@file", Type: "headers"},
		{Name: "to-https@file", Type: "redirectscheme"},
	}

	got := mustTraceRequest(t, routing, "http://app.example/")

	if got.Outcome != graph.OutcomeRedirected || got.RedirectedBy != "to-https@file" {
		t.Errorf("outcome, redirected by = %q, %q, want redirected, to-https@file", got.Outcome, got.RedirectedBy)
	}
}

// Traefik refuses a chain that contains itself; the trace still ends.
func TestTraceRequest_ChainContainingItself_IsExpandedOnce(t *testing.T) {
	app := orderedRouter("app@file", "Host(`app.example`)", 10)
	app.Middlewares = []string{"loop@file"}
	routing := tracedRouting(app)
	routing.Middlewares = []graph.Middleware{
		{Name: "loop@file", Type: "chain", Chain: []string{"loop@file", "to-https@file"}},
		{Name: "to-https@file", Type: "redirectscheme"},
	}

	got := mustTraceRequest(t, routing, "http://app.example/")

	if got.RedirectedBy != "to-https@file" {
		t.Errorf("redirected by = %q, want to-https@file", got.RedirectedBy)
	}
}

func TestTraceRequest_ParentPathRewriteInsideAChain_ChangesThePathItsChildrenSee(t *testing.T) {
	routing := tracedRouting(parentRouter("parent@file", "secure@file"),
		childRouter("child@file", "Path(`/users`)", 10, "parent@file"))
	strip := stripPrefix("/api")
	strip.Name = "strip@file"
	routing.Middlewares = []graph.Middleware{{Name: "secure@file", Type: "chain", Chain: []string{"strip@file"}}, strip}

	got := mustTraceRequest(t, routing, "http://app.example/api/users")

	if takenBy(got) != "child@file" {
		t.Errorf("trace = %+v, want the child for path /users", got)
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

// A parent router hands the request to a muxer of its child routers, ordered
// like the entrypoint's routers; its middlewares run before the children's
// (v3.8.1 pkg/server/router/router.go buildChildRoutersMuxer).
func TestTraceRequest_MatchingParentRouter_HandsTheRequestToItsFirstMatchingChild(t *testing.T) {
	routing := tracedRouting(parentRouter("parent@file", "auth@file"),
		childRouter("api@file", "PathPrefix(`/api`)", 10, "parent@file"),
		childRouter("api-v1@file", "PathPrefix(`/api/v1`)", 20, "parent@file"),
	)
	routing.Services = []graph.Service{{Name: "api-v1@file", Servers: []string{"http://10.0.0.7"}}}

	got := mustTraceRequest(t, routing, "http://app.example/api/v1/users")

	assertTrace(t, got, graph.Trace{
		EntryPoint: "web", Outcome: graph.OutcomeRouted,
		Routers: []graph.RouterStep{{Name: "parent@file", Middlewares: []string{"auth@file"}}, {Name: "api-v1@file"}},
		Service: "api-v1@file", Servers: []string{"http://10.0.0.7"},
	})
}

// The parent's muxer answers 404 when no child matches, after the parent's
// middlewares ran.
func TestTraceRequest_MatchingParentWithoutMatchingChild_IsNotFound(t *testing.T) {
	routing := tracedRouting(parentRouter("parent@file"),
		childRouter("api@file", "PathPrefix(`/api`)", 10, "parent@file"),
		childRouter("admin@file", "PathPrefix(`/admin`) && Header(`X-Admin`, `1`)", 20, "parent@file"),
	)

	got := mustTraceRequest(t, routing, "http://app.example/admin")

	assertTrace(t, got, graph.Trace{
		EntryPoint: "web", Outcome: graph.OutcomeNotFound, Candidates: []string{"admin@file"},
		Routers: []graph.RouterStep{{Name: "parent@file"}},
	})
}

func TestTraceRequest_ChildThatIsAParentToo_HandsTheRequestOn(t *testing.T) {
	routing := tracedRouting(parentRouter("root@file"),
		parentRouterOf("api@file", "PathPrefix(`/api`)", "root@file"),
		childRouter("api-v1@file", "PathPrefix(`/api/v1`)", 10, "api@file"),
	)

	got := mustTraceRequest(t, routing, "http://app.example/api/v1")

	if want := []string{"root@file", "api@file", "api-v1@file"}; !slices.Equal(routerNamesOf(got), want) {
		t.Errorf("routers = %v, want %v", routerNamesOf(got), want)
	}
}

// Traefik leaves a child router with errors, even a warning, out of its
// parent's muxer (buildChildRoutersMuxer: len(childRouter.Err) > 0).
func TestTraceRequest_ChildWithErrors_IsSkipped(t *testing.T) {
	warned := childRouter("warned@file", "PathPrefix(`/`)", 20, "parent@file")
	warned.Status = graph.StatusWarning
	routing := tracedRouting(parentRouter("parent@file"), warned,
		childRouter("fallback@file", "PathPrefix(`/`)", 10, "parent@file"))

	got := mustTraceRequest(t, routing, "http://app.example/")

	if takenBy(got) != "fallback@file" {
		t.Errorf("router = %q, want fallback@file", takenBy(got))
	}
}

// Traefik breaks a cycle of parentRefs and reports it on the routers; the
// trace must end even if the routers it gets still form one.
func TestTraceRequest_CycleOfParentRefs_Ends(t *testing.T) {
	routing := tracedRouting(parentRouter("root@file"),
		parentRouterOf("a@file", "PathPrefix(`/`)", "root@file", "b@file"),
		parentRouterOf("b@file", "PathPrefix(`/`)", "a@file"),
	)

	got := mustTraceRequest(t, routing, "http://app.example/")

	if want := []string{"root@file", "a@file", "b@file"}; got.Outcome != graph.OutcomeNotFound || !slices.Equal(routerNamesOf(got), want) {
		t.Errorf("outcome, routers = %q, %v, want not found, %v", got.Outcome, routerNamesOf(got), want)
	}
}

// A parent's middlewares run before its children are matched, so its path
// rewrites change the path they see (v3.8.1 pkg/middlewares/*, the child
// muxer recomputes the routing path from the rewritten URL).
func TestTraceRequest_ParentPathRewrite_ChangesThePathItsChildrenSee(t *testing.T) {
	for _, test := range []struct {
		name, url, childSees string
		rewrite              graph.Middleware
	}{
		{"strip prefix", "/api/users", "/users", stripPrefix("/api")},
		{"strip prefix keeps escapes", "/api/a%2Fb", "/a%2Fb", stripPrefix("/api")},
		{"strip prefix regex", "/v2/users", "/users", graph.Middleware{
			Type: "stripprefixregex", PathRewrite: graph.PathRewrite{Regexes: []string{"[0-9]/", "^/v[0-9]+"}},
		}},
		{"replace path", "/anything", "/replaced", graph.Middleware{
			Type: "replacepath", PathRewrite: graph.PathRewrite{Path: "/replaced"},
		}},
		{"replace path regex", "/old/users", "/new/users", graph.Middleware{
			Type: "replacepathregex", PathRewrite: graph.PathRewrite{Regex: "^/old/(.*)", Replacement: "/new/$1"},
		}},
		// Traefik builds no middleware with an invalid regex; it strips or replaces nothing.
		{"strip prefix regex skips an invalid one", "/v2/users", "/users", graph.Middleware{
			Type: "stripprefixregex", PathRewrite: graph.PathRewrite{Regexes: []string{"(", "^/v[0-9]+"}},
		}},
		{"replace path regex, invalid", "/users", "/users", graph.Middleware{
			Type: "replacepathregex", PathRewrite: graph.PathRewrite{Regex: "(", Replacement: "/x"},
		}},
		{"add prefix", "/users", "/added/users", graph.Middleware{
			Type: "addprefix", PathRewrite: graph.PathRewrite{Prefix: "/added"},
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			got := traceBehindRewrite(t, test.rewrite, test.url, test.childSees)

			if takenBy(got) != "child@file" {
				t.Errorf("trace = %+v, want the child for path %s", got, test.childSees)
			}
		})
	}
}

// Traefik's strip middlewares answer 400 when the stripped path isn't clean.
func TestTraceRequest_ParentPathRewriteLeavingAnUncleanPath_IsRejected(t *testing.T) {
	got := traceBehindRewrite(t, stripPrefix("/a"), "/a./b", "/b")

	if got.Outcome != graph.OutcomeRejected || got.RejectedBy != "rewrite@file" || takenBy(got) != "parent@file" {
		t.Errorf("trace = %+v, want rejected by rewrite@file in parent@file", got)
	}
}

// Each parent rewrites the path its own parent's rewrites left.
func TestTraceRequest_PathRewritesOfSeveralParents_AddUp(t *testing.T) {
	routing := tracedRouting(parentRouter("root@file", "strip-api@file"),
		parentRouterOf("v1@file", "PathPrefix(`/v1`)", "root@file"),
		childRouter("users@file", "Path(`/users`)", 10, "v1@file"),
	)
	routing.Routers[1].Middlewares = []string{"strip-v1@file"}
	stripAPI, stripV1 := stripPrefix("/api"), stripPrefix("/v1")
	stripAPI.Name, stripV1.Name = "strip-api@file", "strip-v1@file"
	routing.Middlewares = []graph.Middleware{stripAPI, stripV1}

	got := mustTraceRequest(t, routing, "http://app.example/api/v1/users")

	if takenBy(got) != "users@file" {
		t.Errorf("trace = %+v, want users@file", got)
	}
}

// Middlewares run in chain order: a redirect answers before a later rewrite
// can reject the request.
func TestTraceRequest_RedirectBeforeARejectingRewrite_Redirects(t *testing.T) {
	app := orderedRouter("app@file", "Host(`app.example`)", 10)
	app.Middlewares = []string{"to-https@file", "strip@file"}
	routing := tracedRouting(app)
	strip := stripPrefix("/a")
	strip.Name = "strip@file"
	routing.Middlewares = []graph.Middleware{{Name: "to-https@file", Type: "redirectscheme"}, strip}

	got := mustTraceRequest(t, routing, "http://app.example/a./b")

	if got.Outcome != graph.OutcomeRedirected || got.RejectedBy != "" {
		t.Errorf("outcome, rejected by = %q, %q, want redirected and no rejection", got.Outcome, got.RejectedBy)
	}
}

// A rewrite that rejects the request answers before a later redirect, which
// the trace then doesn't name.
func TestTraceRequest_RejectingRewriteBeforeARedirect_IsRejectedWithoutTheRedirect(t *testing.T) {
	app := orderedRouter("app@file", "Host(`app.example`)", 10)
	app.Middlewares = []string{"strip@file", "to-https@file"}
	routing := tracedRouting(app)
	strip := stripPrefix("/a")
	strip.Name = "strip@file"
	routing.Middlewares = []graph.Middleware{strip, {Name: "to-https@file", Type: "redirectscheme"}}

	got := mustTraceRequest(t, routing, "http://app.example/a./b")

	if got.Outcome != graph.OutcomeRejected || got.RejectedBy != "strip@file" || got.RedirectedBy != "" {
		t.Errorf("outcome, rejected by, redirected by = %q, %q, %q, want rejected by strip@file only", got.Outcome, got.RejectedBy, got.RedirectedBy)
	}
}

// replacePath answers 500 for a configured path that doesn't decode.
func TestTraceRequest_ParentReplacingThePathWithAnUndecodableOne_IsRejected(t *testing.T) {
	broken := graph.Middleware{Type: "replacepath", PathRewrite: graph.PathRewrite{Path: "/a%zz"}}

	got := traceBehindRewrite(t, broken, "/x", "/x")

	if got.Outcome != graph.OutcomeRejected || got.RejectedBy != "rewrite@file" {
		t.Errorf("trace = %+v, want rejected by rewrite@file", got)
	}
}

// An entrypoint's http.encodedCharacters makes the root router that takes the
// request answer 400 for a denied escape in the path, before any middleware
// (v3.8.1 pkg/server/router denyEncodedPathCharacters).
func TestTraceRequest_EscapeTheEntryPointDenies_IsRejected(t *testing.T) {
	app := orderedRouter("app@file", "Host(`app.example`)", 10)
	app.Middlewares = []string{"auth@file"}
	routing := tracedRouting(app)
	routing.EntryPoints[0].DeniedEncodedCharacters = []byte{'/'}

	got := mustTraceRequest(t, routing, "http://app.example/a%2Fb")

	assertTrace(t, got, graph.Trace{
		EntryPoint: "web", Outcome: graph.OutcomeRejected,
		Routers: []graph.RouterStep{{Name: "app@file", Middlewares: []string{"auth@file"}}}, DeniedEncodedCharacter: "%2F",
	})
}

// The entrypoint upper-cases escapes before the check, and only denied
// characters are rejected.
func TestTraceRequest_DeniedEscapes_AreCheckedAfterNormalization(t *testing.T) {
	routing := tracedRouting(orderedRouter("app@file", "Host(`app.example`)", 10))
	routing.EntryPoints[0].DeniedEncodedCharacters = []byte{'/', '%'}
	for _, test := range []struct{ path, wantDenied string }{
		{"/a%2fb", "%2F"},
		{"/a%3Bb", ""},
		{"/a%252Fb", "%25"},
	} {
		t.Run(test.path, func(t *testing.T) {
			got := mustTraceRequest(t, routing, "http://app.example"+test.path)

			if got.DeniedEncodedCharacter != test.wantDenied {
				t.Errorf("denied = %q, want %q", got.DeniedEncodedCharacter, test.wantDenied)
			}
		})
	}
}

// Children aren't checked: an escape a parent's rewrite adds isn't denied.
func TestTraceRequest_EscapeAParentRewriteAdds_IsNotDenied(t *testing.T) {
	addPrefix := graph.Middleware{Name: "rewrite@file", Type: "addprefix", PathRewrite: graph.PathRewrite{Prefix: "/a%2Fb"}}
	routing := tracedRouting(parentRouter("parent@file", addPrefix.Name),
		childRouter("child@file", "PathPrefix(`/a`)", 10, "parent@file"))
	routing.Middlewares = []graph.Middleware{addPrefix}
	// addPrefix puts the prefix into the decoded path: the child's path
	// escapes as /a%252Fb/x.
	routing.EntryPoints[0].DeniedEncodedCharacters = []byte{'%'}

	got := mustTraceRequest(t, routing, "http://app.example/x")

	if takenBy(got) != "child@file" || got.DeniedEncodedCharacter != "" {
		t.Errorf("trace = %+v, want child@file without a denial", got)
	}
}

// Traefik denies before the redirect router's chain, so the entrypoint
// redirect isn't followed either.
func TestTraceRequest_EscapeDeniedOnAnEntryPointRedirect_IsRejectedThere(t *testing.T) {
	routing := withEntryPointRedirect(tracedRouting(), "web", "websecure", "https")
	routing.EntryPoints[0].DeniedEncodedCharacters = []byte{'/'}

	got := mustTraceHops(t, routing, "http://app.example/a%2Fb")

	if len(got) != 1 || got[0].Outcome != graph.OutcomeRejected || got[0].RedirectedBy != "" {
		t.Errorf("hops = %+v, want rejected on web without a redirect", got)
	}
}

// traceBehindRewrite traces path on app.example through a parent with the
// rewrite middleware to its only child, which matches childPath.
func traceBehindRewrite(t *testing.T, rewrite graph.Middleware, path, childPath string) graph.Trace {
	t.Helper()
	rewrite.Name = "rewrite@file"
	routing := tracedRouting(parentRouter("parent@file", rewrite.Name),
		childRouter("child@file", "Path(`"+childPath+"`)", 10, "parent@file"))
	routing.Middlewares = []graph.Middleware{rewrite}
	return mustTraceRequest(t, routing, "http://app.example"+path)
}

func stripPrefix(prefixes ...string) graph.Middleware {
	return graph.Middleware{Type: "stripprefix", PathRewrite: graph.PathRewrite{Prefixes: prefixes}}
}

// parentRouter is a root router for app.example on web without a service,
// with middlewares.
func parentRouter(name string, middlewares ...string) graph.Router {
	parent := orderedRouter(name, "Host(`app.example`)", 10)
	parent.Service = ""
	parent.Middlewares = middlewares
	return parent
}

// childRouter is a router under parents, with a service of its own name.
func childRouter(name, rule string, priority int64, parents ...string) graph.Router {
	child := orderedRouter(name, rule, priority)
	child.EntryPoints = nil
	child.Parents = parents
	child.Service = name
	return child
}

// parentRouterOf is a router under parents that is a parent itself.
func parentRouterOf(name, rule string, parents ...string) graph.Router {
	router := childRouter(name, rule, 10, parents...)
	router.Service = ""
	return router
}

func routerNamesOf(trace graph.Trace) []string {
	return lo.Map(trace.Routers, func(step graph.RouterStep, _ int) string { return step.Name })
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

// Traefik names the redirect router after the entrypoints with every run of
// other characters made "-": web_plain's is web-plain-to-websecure.
func TestTraceRequest_RedirectOfAnEntryPointWithAnUnderscore_IsFollowed(t *testing.T) {
	app := orderedRouter("app@file", "Host(`app.example`)", 10)
	app.EntryPoints = []string{"websecure"}
	app.TLS = true
	routing := tracedRouting(app)
	routing.EntryPoints[0].Name = "web_plain"
	routing = withEntryPointRedirect(routing, "web_plain", "websecure", "https")

	got, err := graph.TraceRequest(routing, "web_plain", "http://app.example/")
	if err != nil {
		t.Fatal(err)
	}

	if len(got) != 2 || got[1].Service != "app@file" {
		t.Errorf("hops = %+v, want web_plain, then websecure to app@file", got)
	}
}

// The redirect sends the client to the URL as it sent it (v3.8.1 redirect
// rawURL: the request URI), so the target entrypoint applies its own request
// options to it: here, encodeQuerySemicolons keeps b=2 inside a's value.
func TestTraceRequest_EntryPointRedirect_TargetAppliesItsOwnRequestOptions(t *testing.T) {
	app := orderedRouter("app@file", "Host(`app.example`) && Query(`a`, `1`)", 10)
	app.EntryPoints = []string{"websecure"}
	app.TLS = true
	routing := withEntryPointRedirect(tracedRouting(app), "web", "websecure", "https")
	routing.EntryPoints[1].Request.EncodeQuerySemicolons = true

	got := mustTraceHops(t, routing, "http://app.example/?a=1;b=2")

	if len(got) != 2 || got[1].Outcome != graph.OutcomeNotFound {
		t.Errorf("hops = %+v, want not found on websecure", got)
	}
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
	// Traefik joins the runs of letters and digits of the name with "-"
	// (v3.8.1 pkg/provider/configuration.go Normalize).
	name := strings.Join(strings.FieldsFunc(from+"-to-"+to, func(c rune) bool { return !unicode.IsLetter(c) && !unicode.IsNumber(c) }), "-")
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

// tracedRouting is routers behind the entrypoints web and websecure, both
// with Traefik's default request options.
func tracedRouting(routers ...graph.Router) graph.Routing {
	return graph.Routing{
		EntryPoints: []graph.EntryPoint{{Name: "web", Request: defaultOptions()}, {Name: "websecure", Request: defaultOptions()}},
		Routers:     routers,
	}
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
