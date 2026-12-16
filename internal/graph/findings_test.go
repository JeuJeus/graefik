package graph_test

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
)

func TestBuild_RouterStatus_IsAFinding(t *testing.T) {
	tests := []struct {
		name   string
		status graph.Status
		errors []string
		want   []graph.Finding
	}{
		{
			name:   "disabled router is an error",
			status: graph.StatusDisabled,
			errors: []string{`the service "missing@file" does not exist`, "second"},
			want: []graph.Finding{{
				Level:  graph.LevelError,
				Router: "app@file", Node: routerNode("app@file"),
				Hosts: graph.Hosts{Names: []string{"a.example"}},
				Check: graph.CheckStatus, Title: "Router disabled",
				Detail: `the service "missing@file" does not exist; second`,
			}},
		},
		{
			name:   "router with warnings is a warning",
			status: graph.StatusWarning,
			errors: []string{"some warning"},
			want: []graph.Finding{{
				Level:  graph.LevelWarning,
				Router: "app@file", Node: routerNode("app@file"),
				Hosts: graph.Hosts{Names: []string{"a.example"}},
				Check: graph.CheckStatus, Title: "Router has warnings",
				Detail: "some warning",
			}},
		},
		{
			name:   "router with an unknown status is a warning",
			status: graph.StatusUnknown,
			want: []graph.Finding{{
				Level:  graph.LevelWarning,
				Router: "app@file", Node: routerNode("app@file"),
				Hosts: graph.Hosts{Names: []string{"a.example"}},
				Check: graph.CheckStatus, Title: "Router status unknown",
			}},
		},
		{
			name:   "enabled router is no finding",
			status: graph.StatusEnabled,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)
			router.Status, router.Errors = tt.status, tt.errors

			got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{router}})

			if !slices.EqualFunc(got.Findings, tt.want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, tt.want)
			}
		})
	}
}

// Traefik leaves a child with any error, even a warning, out of its parent's
// muxer, so it serves nothing.
func TestBuild_ChildRouterWithWarnings_IsAnError(t *testing.T) {
	parent := graph.Router{Name: "api@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled, Rule: "Host(`a.example`)"}
	child := graph.Router{
		Name: "api-v1@file", Parents: []string{"api@file"}, Service: "app@file",
		Status: graph.StatusWarning, Errors: []string{"some warning"}, Rule: "PathPrefix(`/v1`)",
	}

	got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{parent, child}})

	want := []graph.Finding{{
		Level: graph.LevelError, Router: "api-v1@file", Node: routerNode("api-v1@file"), Hosts: graph.Hosts{Names: []string{"a.example"}},
		Check: graph.CheckStatus, Title: "Child router left out by its parent", Detail: "some warning",
	}}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

// The trace follows enabled children only; a status graefik doesn't know is
// no promise that the parent keeps the child, so exposure leaves it out too.
func TestBuild_PublicChildRouterOfUnknownStatus_IsLeftOut(t *testing.T) {
	parent := graph.Router{Name: "api@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled, Rule: "Host(`a.example`)"}
	child := graph.Router{Name: "api-v1@file", Parents: []string{"api@file"}, Service: "app@file", Status: graph.StatusUnknown, Rule: "PathPrefix(`/v1`)"}

	got := mustBuildRouting(t, publicRouting(parent, child))

	want := []graph.Finding{{
		Level: graph.LevelError, Router: "api-v1@file", Node: routerNode("api-v1@file"), Hosts: graph.Hosts{Names: []string{"a.example"}},
		Check: graph.CheckStatus, Title: "Child router left out by its parent",
	}}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

// Router findings are about routers; a service's status is not one of them.
func TestBuild_DisabledService_IsNoRouterFinding(t *testing.T) {
	routing := graph.Routing{
		Routers:  []graph.Router{graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)},
		Services: []graph.Service{{Name: "app@file", Status: graph.StatusDisabled}},
	}

	got := mustBuildRouting(t, routing)

	if len(got.Findings) != 0 {
		t.Errorf("Findings = %+v, want none", got.Findings)
	}
}

// A public router without login may be meant to be open, so it's only a note.
func TestBuild_PublicRouterWithoutLogin_IsANote(t *testing.T) {
	tests := []struct {
		name        string
		middlewares []string
		listed      []graph.Middleware
		want        bool
	}{
		{name: "no middlewares", want: true},
		{name: "login on the router", middlewares: []string{"auth@file"}, listed: []graph.Middleware{basicAuth()}},
		{
			name: "login inside a chain", middlewares: []string{"secure@file"},
			listed: []graph.Middleware{{Name: "secure@file", Type: "chain", Chain: []string{"auth@file"}}, basicAuth()},
		},
		{
			name: "redirect before any login", middlewares: []string{"to-https@file", "auth@file"},
			listed: []graph.Middleware{{Name: "to-https@file", Type: "redirectscheme"}, basicAuth()},
		},
		{
			name: "redirect without login", middlewares: []string{"to-https@file"},
			listed: []graph.Middleware{{Name: "to-https@file", Type: "redirectscheme"}},
		},
		{
			name: "login before a redirect", middlewares: []string{"auth@file", "to-https@file"},
			listed: []graph.Middleware{basicAuth(), {Name: "to-https@file", Type: "redirectscheme"}},
		},
		{
			name: "other middlewares only", middlewares: []string{"headers@file", "missing@file"},
			listed: []graph.Middleware{{Name: "headers@file", Type: "headers"}}, want: true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)
			router.Middlewares = tt.middlewares
			routing := publicRouting(router)
			routing.Middlewares = tt.listed

			got := mustBuildRouting(t, routing)

			want := lo.Ternary(tt.want, []graph.Finding{publicWithoutLogin("app@file", graph.Hosts{Names: []string{"a.example"}})}, nil)
			if !slices.EqualFunc(got.Findings, want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, want)
			}
		})
	}
}

// A router left out serves nothing, so its exposure doesn't matter.
func TestBuild_DisabledPublicRouter_IsOnlyAStatusFinding(t *testing.T) {
	router := graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)
	router.Status = graph.StatusDisabled

	got := mustBuildRouting(t, publicRouting(router))

	if len(got.Findings) != 1 || got.Findings[0].Title != "Router disabled" {
		t.Errorf("Findings = %+v, want only Router disabled", got.Findings)
	}
}

// A child serves through its parents, whose middlewares run before its own;
// a parent without a service serves nothing itself.
func TestBuild_ChildRouter_IsJudgedThroughItsParents(t *testing.T) {
	tests := []struct {
		name                  string
		parentAuth, childAuth []string
		wantChildWithoutLogin bool
	}{
		{name: "neither has login", wantChildWithoutLogin: true},
		{name: "parent has login", parentAuth: []string{"auth@file"}},
		{name: "child has login", childAuth: []string{"auth@file"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			parent := graph.Router{
				Name: "api@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled,
				Rule: "Host(`a.example`)", Middlewares: tt.parentAuth,
			}
			child := graph.Router{
				Name: "api-v1@file", Parents: []string{"api@file"}, Service: "app@file",
				Status: graph.StatusEnabled, Rule: "PathPrefix(`/v1`)", Middlewares: tt.childAuth,
			}
			routing := publicRouting(parent, child)
			routing.Middlewares = []graph.Middleware{basicAuth()}

			got := mustBuildRouting(t, routing)

			// The child is reached only through its parent: the parent's host.
			reached := graph.Hosts{Names: []string{"a.example"}}
			want := lo.Ternary(tt.wantChildWithoutLogin, []graph.Finding{publicWithoutLogin("api-v1@file", reached)}, nil)
			if !slices.EqualFunc(got.Findings, want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, want)
			}
		})
	}
}

// Traefik matches a child only after its parent: a child naming hosts its
// parent never passes is never reached. An unread rule is no such case.
func TestBuild_ChildRouterNoRequestReaches_IsAWarning(t *testing.T) {
	tests := map[string]struct {
		childRule string
		want      bool
	}{
		"hosts that never meet":    {"Host(`b.example`)", true},
		"a host the parent passes": {"Host(`a.example`)", false},
		"an unread rule":           {"Hots(`b.example`)", false},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			parent := graph.Router{Name: "api@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled, Rule: "Host(`a.example`)"}
			child := graph.Router{
				Name: "api-v1@file", Parents: []string{"api@file"}, Service: "app@file",
				Status: graph.StatusEnabled, Rule: test.childRule, Middlewares: []string{"auth@file"},
			}
			routing := graph.Routing{Routers: []graph.Router{parent, child}, Middlewares: []graph.Middleware{basicAuth()}}

			got := mustBuildRouting(t, routing)

			want := lo.Ternary(test.want, []graph.Finding{{
				Level: graph.LevelWarning, Router: "api-v1@file", Node: routerNode("api-v1@file"),
				Check: graph.CheckUnreachableChild, Title: "Child router no request reaches",
				Detail: "its hosts: b.example; its parents pass: a.example",
			}}, nil)
			if !slices.EqualFunc(got.Findings, want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, want)
			}
		})
	}
}

// Traefik breaks a cycle of parents; judging a router inside one still ends.
func TestBuild_RouterInACycleOfParents_IsJudged(t *testing.T) {
	root := graph.Router{Name: "root@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled, Rule: "Host(`a.example`)"}
	first := graph.Router{Name: "first@file", Parents: []string{"root@file", "second@file"}, Status: graph.StatusEnabled, Rule: "PathPrefix(`/a`)"}
	second := graph.Router{Name: "second@file", Parents: []string{"first@file"}, Service: "app@file", Status: graph.StatusEnabled, Rule: "PathPrefix(`/a/b`)"}

	got := mustBuildRouting(t, publicRouting(root, first, second))

	want := []graph.Finding{publicWithoutLogin("second@file", graph.Hosts{Any: true})}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

// Each diamond of parents doubles the paths to the routers below it, so
// judging a deep stack path by path never ends; labels can build one.
func TestBuild_StackOfParentDiamonds_IsJudgedInTime(t *testing.T) {
	const depth = 20
	routers := []graph.Router{{Name: "r0@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled, Rule: "Host(`a.example`)"}}
	for level := range depth {
		top := fmt.Sprintf("r%d@file", level)
		left, right := fmt.Sprintf("a%d@file", level), fmt.Sprintf("b%d@file", level)
		routers = append(routers,
			graph.Router{Name: left, Parents: []string{top}, Status: graph.StatusEnabled, Rule: "PathPrefix(`/`)"},
			graph.Router{Name: right, Parents: []string{top}, Status: graph.StatusEnabled, Rule: "PathPrefix(`/`)"},
			graph.Router{Name: fmt.Sprintf("r%d@file", level+1), Parents: []string{left, right}, Status: graph.StatusEnabled, Rule: "PathPrefix(`/`)"})
	}
	bottom := fmt.Sprintf("r%d@file", depth)
	routers[len(routers)-1].Service = "app@file"

	got := buildWithin(t, 10*time.Second, publicRouting(routers...))

	want := []graph.Finding{publicWithoutLogin(bottom, graph.Hosts{Names: []string{"a.example"}})}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

func buildWithin(t *testing.T, limit time.Duration, routing graph.Routing) graph.Graph {
	t.Helper()
	built := make(chan lo.Tuple2[graph.Graph, error], 1)
	go func() { built <- lo.T2(graph.Build(routing)) }()
	select {
	case result := <-built:
		g, err := result.Unpack()
		if err != nil {
			t.Fatalf("Build: %v", err)
		}
		return g
	case <-time.After(limit):
		t.Fatalf("Build took longer than %v", limit)
		return graph.Graph{}
	}
}

// Routers with the same rule serve the same requests; a login on one
// entrypoint is bypassed through another without it.
func TestBuild_SameRuleWithLoginOnAnotherEntryPointOnly_IsANote(t *testing.T) {
	tests := []struct {
		name        string
		secureAuth  []string
		plainAuth   []string
		wantFinding bool
	}{
		{name: "login on websecure only", secureAuth: []string{"auth@file"}, wantFinding: true},
		{name: "login on both", secureAuth: []string{"auth@file"}, plainAuth: []string{"auth@file"}},
		{name: "login on neither"},
		{name: "plain one redirects", secureAuth: []string{"auth@file"}, plainAuth: []string{"to-https@file"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			plain := graphtest.OrderedRouter("shop@file", "Host(`shop.example`)", 10)
			plain.Middlewares = tt.plainAuth
			secure := graphtest.OrderedRouter("websecure-shop@file", "Host(`shop.example`)", 10)
			secure.EntryPoints, secure.Middlewares = []string{"websecure"}, tt.secureAuth
			routing := graph.Routing{
				Routers:     []graph.Router{plain, secure},
				Middlewares: []graph.Middleware{basicAuth(), {Name: "to-https@file", Type: "redirectscheme"}},
			}

			got := mustBuildRouting(t, routing)

			want := lo.Ternary(tt.wantFinding, []graph.Finding{{
				Level: graph.LevelNote, Router: "shop@file", Node: routerNode("shop@file"), Hosts: graph.Hosts{Names: []string{"shop.example"}},
				Check: graph.CheckLoginElsewhere, Title: "Login on other entrypoints only", Detail: "login on: websecure; none on: web",
			}}, nil)
			if !slices.EqualFunc(got.Findings, want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, want)
			}
		})
	}
}

// The first matching router wins, so a router tried before a login-protected
// one for the same host serves its requests without that login.
func TestBuild_RouterBeforeALoginProtectedOneOfItsHost_IsANote(t *testing.T) {
	tests := []struct {
		name        string
		rule        string
		priority    int64
		middlewares []string
		wantFinding bool
	}{
		{name: "open and tried first", rule: "Host(`shop.example`) && PathPrefix(`/api`)", priority: 20, wantFinding: true},
		{name: "with its own login", rule: "Host(`shop.example`) && PathPrefix(`/api`)", priority: 20, middlewares: []string{"auth@file"}},
		{name: "redirecting", rule: "Host(`shop.example`) && PathPrefix(`/api`)", priority: 20, middlewares: []string{"to-https@file"}},
		{name: "tried after it", rule: "Host(`shop.example`) && PathPrefix(`/api`)", priority: 5},
		{name: "other host", rule: "Host(`other.example`)", priority: 20},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			protected := graphtest.OrderedRouter("shop@file", "Host(`shop.example`)", 10)
			protected.Middlewares = []string{"auth@file"}
			before := graphtest.OrderedRouter("api@file", tt.rule, tt.priority)
			before.Middlewares = tt.middlewares
			routing := graph.Routing{
				Routers:     []graph.Router{protected, before},
				Middlewares: []graph.Middleware{basicAuth(), {Name: "to-https@file", Type: "redirectscheme"}},
			}

			got := mustBuildRouting(t, routing)

			want := lo.Ternary(tt.wantFinding, []graph.Finding{{
				Level: graph.LevelNote, Router: "api@file", Node: routerNode("api@file"), Hosts: graph.Hosts{Names: []string{"shop.example"}},
				Check: graph.CheckBeforeLogin, Title: "Tried before a router with login", Detail: "skips the login of: shop@file on web",
			}}, nil)
			if !slices.EqualFunc(got.Findings, want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, want)
			}
		})
	}
}

// Traefik's entrypoint redirect is tried before both routers: neither serves there.
func TestBuild_RouterBeforeALoginBehindAnEntryPointRedirect_IsNoNote(t *testing.T) {
	protected := graphtest.OrderedRouter("shop@file", "Host(`shop.example`)", 10)
	protected.Middlewares = []string{"auth@file"}
	before := graphtest.OrderedRouter("api@file", "Host(`shop.example`) && PathPrefix(`/api`)", 20)
	routing := graphtest.WithEntryPointRedirect(graph.Routing{
		EntryPoints: []graph.EntryPoint{{Name: "web"}, {Name: "websecure"}},
		Routers:     []graph.Router{protected, before},
		Middlewares: []graph.Middleware{basicAuth()},
	}, "web", "websecure", "https")

	got := mustBuildRouting(t, routing)

	if found := lo.Filter(got.Findings, func(f graph.Finding, _ int) bool { return f.Check == graph.CheckBeforeLogin }); len(found) > 0 {
		t.Errorf("Findings = %+v, want none of %s", found, graph.CheckBeforeLogin)
	}
}

// Only the assumed default providers.precedence puts a router of another
// provider and equal priority first; the operator may have changed it.
func TestBuild_RouterBeforeALoginByProviderPrecedence_SaysItIsAssumed(t *testing.T) {
	protected := graphtest.OrderedRouter("shop@file", "Host(`shop.example`)", 10)
	protected.Middlewares = []string{"auth@file"}
	before := graphtest.OrderedRouter("api@docker", "Host(`shop.example`) && PathPrefix(`/api`)", 10)
	before.Provider = "docker"
	routing := graph.Routing{Routers: []graph.Router{protected, before}, Middlewares: []graph.Middleware{basicAuth()}}

	got := mustBuildRouting(t, routing)

	want := []graph.Finding{{
		Level: graph.LevelNote, Router: "api@docker", Node: routerNode("api@docker"), Hosts: graph.Hosts{Names: []string{"shop.example"}},
		Check: graph.CheckBeforeLogin, Title: "Tried before a router with login",
		Detail: "skips the login of: shop@file on web (by the assumed default providers.precedence)",
	}}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

// Traefik leaves the order of equal priorities from one provider undefined;
// only graefik's tie-break by name puts api before shop.
func TestBuild_RouterBeforeALoginByTieBreak_SaysTheOrderIsUndefined(t *testing.T) {
	protected := graphtest.OrderedRouter("shop@file", "Host(`shop.example`)", 10)
	protected.Middlewares = []string{"auth@file"}
	before := graphtest.OrderedRouter("api@file", "Host(`shop.example`) && PathPrefix(`/api`)", 10)
	routing := graph.Routing{Routers: []graph.Router{protected, before}, Middlewares: []graph.Middleware{basicAuth()}}

	got := mustBuildRouting(t, routing)

	want := []graph.Finding{{
		Level: graph.LevelNote, Router: "api@file", Node: routerNode("api@file"), Hosts: graph.Hosts{Names: []string{"shop.example"}},
		Check: graph.CheckBeforeLogin, Title: "Tried before a router with login",
		Detail: "skips the login of: shop@file on web (order undefined: equal priority)",
	}}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

// Traefik prepends an entrypoint's middlewares to the router's own, so one
// that both list runs twice; a path rewrite run twice changes the request.
func TestBuild_MiddlewareOfTheEntryPointRepeatedByTheRouter_IsAWarning(t *testing.T) {
	tests := []struct {
		name        string
		own         []string
		wantFinding bool
	}{
		{name: "listed again", own: []string{"strip@file"}, wantFinding: true},
		{name: "inside a chain", own: []string{"secure@file"}, wantFinding: true},
		{name: "not repeated", own: []string{"auth@file"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)
			router.Middlewares = slices.Concat([]string{"strip@file"}, tt.own)
			routing := graph.Routing{
				Routers:     []graph.Router{router},
				EntryPoints: []graph.EntryPoint{{Name: "web", Middlewares: []string{"strip"}}},
				Middlewares: []graph.Middleware{
					basicAuth(), {Name: "strip@file", Type: "stripprefix"},
					{Name: "secure@file", Type: "chain", Chain: []string{"auth@file", "strip@file"}},
				},
			}

			got := mustBuildRouting(t, routing)

			want := lo.Ternary(tt.wantFinding, []graph.Finding{{
				Level: graph.LevelWarning, Router: "app@file", Node: routerNode("app@file"), Hosts: graph.Hosts{Names: []string{"a.example"}},
				Check: graph.CheckRunsTwice, Title: "Middleware runs twice", Detail: "on the entrypoint and the router: strip@file",
			}}, nil)
			routerFindings := lo.Filter(got.Findings, func(f graph.Finding, _ int) bool { return f.Node == routerNode("app@file") })
			if !slices.EqualFunc(routerFindings, want, equalFinding) {
				t.Errorf("router findings = %+v, want %+v", routerFindings, want)
			}
		})
	}
}

// Housekeeping: a service no router hands requests to serves nothing.
// Traefik's own services can't be removed, so they're left out.
func TestBuild_ServiceNoRouterUses_IsANote(t *testing.T) {
	routing := graph.Routing{
		Routers:  []graph.Router{graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)},
		Services: []graph.Service{{Name: "app@file"}, {Name: "unused@file"}, {Name: "api@internal"}},
	}

	got := mustBuildRouting(t, routing)

	want := []graph.Finding{{
		Level: graph.LevelNote, Node: graph.NodeID{Kind: graph.KindService, Name: "unused@file"},
		Check: graph.CheckUnusedService, Title: "Service used by no router",
	}}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

// graefik can't tell whether an entrypoint of unknown zone is internet-facing,
// so one that serves without login asks the operator to declare it.
func TestBuild_UnknownZoneEntryPointServingWithoutLogin_IsANote(t *testing.T) {
	tests := []struct {
		name        string
		entryPoint  graph.EntryPoint
		public      []string
		middlewares []string
		wantFinding bool
	}{
		{name: "unknown zone, no login", entryPoint: graph.EntryPoint{Name: "web"}, wantFinding: true},
		{name: "unknown zone, login", entryPoint: graph.EntryPoint{Name: "web"}, middlewares: []string{"auth@file"}},
		{name: "public zone", entryPoint: graph.EntryPoint{Name: "web"}, public: []string{"web"}},
		{name: "lan zone", entryPoint: graph.EntryPoint{Name: "web", Middlewares: []string{"lan@file"}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)
			router.Middlewares = tt.middlewares
			routing := graph.Routing{
				Routers: []graph.Router{router}, EntryPoints: []graph.EntryPoint{tt.entryPoint}, PublicEntryPoints: tt.public,
				Middlewares: []graph.Middleware{basicAuth(), {Name: "lan@file", Type: "ipallowlist", SourceRanges: []string{"10.0.0.0/8"}}},
			}

			got := mustBuildRouting(t, routing)

			entryPointFindings := lo.Filter(got.Findings, func(f graph.Finding, _ int) bool { return f.Node.Kind == graph.KindEntryPoint })
			want := lo.Ternary(tt.wantFinding, []graph.Finding{{
				Level: graph.LevelNote, Node: graph.NodeID{Kind: graph.KindEntryPoint, Name: "web"},
				Check: graph.CheckUnknownZone, Title: "Unknown zone, serves without login", Detail: "routers without login: app@file",
			}}, nil)
			if !slices.EqualFunc(entryPointFindings, want, equalFinding) {
				t.Errorf("entrypoint findings = %+v, want %+v", entryPointFindings, want)
			}
		})
	}
}

// A caller that edits a finding's hosts must not change the router node's.
func TestBuild_FindingHosts_AreNotTheNodes(t *testing.T) {
	router := graphtest.OrderedRouter("app@file", "Host(`a.example`) || HostRegexp(`^b`)", 10)
	router.Status = graph.StatusDisabled
	got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{router}})

	got.Findings[0].Hosts.Names[0] = "changed"
	got.Findings[0].Hosts.Patterns[0] = "changed"

	node, _ := lo.Find(got.Nodes, func(n graph.Node) bool { return n.ID == routerNode("app@file") })
	want := graph.Hosts{Names: []string{"a.example"}, Patterns: []string{"^b"}}
	if !reflect.DeepEqual(node.Hosts, want) {
		t.Errorf("node Hosts = %+v, want %+v", node.Hosts, want)
	}
}

// publicRouting is routers on the entrypoint web, which the operator declared public.
func publicRouting(routers ...graph.Router) graph.Routing {
	return graph.Routing{
		Routers:           routers,
		EntryPoints:       []graph.EntryPoint{{Name: "web"}},
		PublicEntryPoints: []string{"web"},
	}
}

func basicAuth() graph.Middleware {
	return graph.Middleware{Name: "auth@file", Type: "basicauth", Status: graph.StatusEnabled}
}

func publicWithoutLogin(router string, hosts graph.Hosts) graph.Finding {
	return graph.Finding{
		Level: graph.LevelNote, Router: router, Node: routerNode(router), Hosts: hosts,
		Check: graph.CheckPublicWithoutLogin, Title: "Public router without login", Detail: "public entrypoints: web",
	}
}

func routerNode(name string) graph.NodeID {
	return graph.NodeID{Kind: graph.KindRouter, Name: name}
}

// equalFinding compares findings; hosts as sets of values, where no list and
// an empty one are the same.
func equalFinding(a, b graph.Finding) bool {
	aHosts, bHosts := a.Hosts, b.Hosts
	a.Hosts, b.Hosts = graph.Hosts{}, graph.Hosts{}
	return reflect.DeepEqual(a, b) && hostsEqual(aHosts, bHosts)
}

// Traefik's Docker provider creates a default service for a container that
// defines none, so an unused @docker service is rarely the user's doing.
func TestBuild_UnusedDockerService_ExplainsTheDefaultService(t *testing.T) {
	const explanation = "Traefik's Docker provider creates a default service for a labelled container " +
		"that defines no service of its own. Under Compose it is named <service>-<project>, so your " +
		"configuration never mentions it. It goes unused when the container's routers name another " +
		"service, such as api@internal. If this is that default, it is harmless."
	routing := graph.Routing{Services: []graph.Service{
		{Name: "traefik-traefik@docker"}, {Name: "app@swarm"}, {Name: "app@file"},
	}}

	got := mustBuildRouting(t, routing)

	want := map[string]string{"traefik-traefik@docker": explanation, "app@swarm": "", "app@file": ""}
	details := lo.SliceToMap(got.Findings, func(f graph.Finding) (string, string) { return f.Node.Name, f.Detail })
	if !maps.Equal(details, want) {
		t.Errorf("details = %v, want %v", details, want)
	}
}
