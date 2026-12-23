package graph_test

import (
	"errors"
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestBuild_RouterWithoutMiddlewares_ConnectsEntryPointToRouterToService(t *testing.T) {
	routers := []graph.Router{
		{Name: "web@docker", EntryPoints: []string{"websecure"}, Service: "app@docker"},
	}

	got := mustBuild(t, routers)

	entryPoint := graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"}
	router := graph.NodeID{Kind: graph.KindRouter, Name: "web@docker"}
	service := graph.NodeID{Kind: graph.KindService, Name: "app@docker"}
	want := []graph.Edge{
		{From: entryPoint, To: router},
		{From: router, To: service},
	}
	if !slices.Equal(got.Edges, want) {
		t.Errorf("edges = %v, want %v", got.Edges, want)
	}
}

// Middlewares are shared between routers in Traefik. Drawing them as shared
// nodes would suggest paths that don't exist (r1 → auth → svcB), so they are
// attributes of their router instead of nodes on the path.
func TestBuild_RoutersSharingMiddleware_KeepMiddlewaresOnRouterAndOnlyDrawRealPaths(t *testing.T) {
	routers := []graph.Router{
		{Name: "a@docker", EntryPoints: []string{"websecure"}, Middlewares: []string{"auth@file"}, Service: "svc-a@docker"},
		{Name: "b@docker", EntryPoints: []string{"websecure"}, Middlewares: []string{"auth@file", "compress@file"}, Service: "svc-b@docker"},
	}

	got := mustBuild(t, routers)

	entryPoint := graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"}
	routerA := graph.NodeID{Kind: graph.KindRouter, Name: "a@docker"}
	routerB := graph.NodeID{Kind: graph.KindRouter, Name: "b@docker"}
	wantEdges := []graph.Edge{
		{From: entryPoint, To: routerA},
		{From: routerA, To: graph.NodeID{Kind: graph.KindService, Name: "svc-a@docker"}},
		{From: entryPoint, To: routerB},
		{From: routerB, To: graph.NodeID{Kind: graph.KindService, Name: "svc-b@docker"}},
	}
	if !slices.Equal(got.Edges, wantEdges) {
		t.Errorf("edges = %v, want %v", got.Edges, wantEdges)
	}
	assertMiddlewares(t, got, routerA, []string{"auth@file"})
	assertMiddlewares(t, got, routerB, []string{"auth@file", "compress@file"})
}

func TestBuild_InputChangedAfterwards_GraphIsUnaffected(t *testing.T) {
	middlewares := []string{"auth@file"}
	routers := []graph.Router{
		{Name: "a@docker", EntryPoints: []string{"websecure"}, Middlewares: middlewares, Service: "svc-a@docker"},
	}

	got := mustBuild(t, routers)
	middlewares[0] = "changed@file"

	assertMiddlewares(t, got, graph.NodeID{Kind: graph.KindRouter, Name: "a@docker"}, []string{"auth@file"})
}

func TestBuild_RoutersSharingEntryPointAndService_ListEachNodeOnce(t *testing.T) {
	routers := []graph.Router{
		{Name: "a@docker", EntryPoints: []string{"websecure"}, Service: "svc@docker"},
		{Name: "b@docker", EntryPoints: []string{"websecure", "web"}, Service: "svc@docker"},
	}

	got := mustBuild(t, routers)

	want := []graph.NodeID{
		{Kind: graph.KindRouter, Name: "a@docker"},
		{Kind: graph.KindRouter, Name: "b@docker"},
		{Kind: graph.KindEntryPoint, Name: "websecure"},
		{Kind: graph.KindService, Name: "svc@docker"},
		{Kind: graph.KindEntryPoint, Name: "web"},
	}
	gotIDs := make([]graph.NodeID, 0, len(got.Nodes))
	for _, n := range got.Nodes {
		gotIDs = append(gotIDs, n.ID)
	}
	if !slices.Equal(gotIDs, want) {
		t.Errorf("node IDs = %v, want %v", gotIDs, want)
	}
}

// Traefik multi-layer routing: a parent router has no service; traffic continues
// to the child routers that reference it via parentRefs.
func TestBuild_ParentRouter_ConnectsParentToChildToService(t *testing.T) {
	routers := []graph.Router{
		{Name: "api@file", EntryPoints: []string{"websecure"}},
		{Name: "api-v1@file", Parents: []string{"api@file"}, Service: "v1@file"},
	}

	got := mustBuild(t, routers)

	parent := graph.NodeID{Kind: graph.KindRouter, Name: "api@file"}
	child := graph.NodeID{Kind: graph.KindRouter, Name: "api-v1@file"}
	want := []graph.Edge{
		{From: graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"}, To: parent},
		{From: parent, To: child},
		{From: child, To: graph.NodeID{Kind: graph.KindService, Name: "v1@file"}},
	}
	if !slices.Equal(got.Edges, want) {
		t.Errorf("edges = %v, want %v", got.Edges, want)
	}
}

// Traefik disables such a child and reports the error; one misconfigured router
// must not prevent the rest of the graph from being shown.
func TestBuild_ChildOfMissingParent_KeepsChildWithoutEdgeToMissingParent(t *testing.T) {
	routers := []graph.Router{
		{
			Name:    "api-v1@file",
			Parents: []string{"missing@file"},
			Service: "v1@file",
			Status:  graph.StatusDisabled,
			Errors:  []string{`parent router "missing@file" does not exist`},
		},
	}

	got := mustBuild(t, routers)

	child := graph.NodeID{Kind: graph.KindRouter, Name: "api-v1@file"}
	want := []graph.Edge{
		{From: child, To: graph.NodeID{Kind: graph.KindService, Name: "v1@file"}},
	}
	if !slices.Equal(got.Edges, want) {
		t.Errorf("edges = %v, want %v", got.Edges, want)
	}
}

func TestBuild_RouterWithStatus_KeepsStatusAndErrorsOnRouterNode(t *testing.T) {
	routers := []graph.Router{
		{
			Name:        "a@docker",
			EntryPoints: []string{"websecure"},
			Service:     "svc@docker",
			Status:      graph.StatusWarning,
			Errors:      []string{"some warning"},
		},
	}

	got := mustBuild(t, routers)

	want := graph.Node{
		ID:     graph.NodeID{Kind: graph.KindRouter, Name: "a@docker"},
		Status: graph.StatusWarning,
		Errors: []string{"some warning"},
	}
	if n := findNode(t, got, want.ID); n.Status != want.Status || !slices.Equal(n.Errors, want.Errors) {
		t.Errorf("router node = %+v, want status %q and errors %v", n, want.Status, want.Errors)
	}
}

func TestBuild_RouterWithRuleAndPriority_KeepsMatchSettingsOnRouterNode(t *testing.T) {
	routers := []graph.Router{
		{
			Name:        "a@docker",
			EntryPoints: []string{"websecure"},
			Service:     "svc@docker",
			Rule:        "Host(`a.example`)",
			Priority:    1000,
			TLS:         true,
		},
	}

	got := mustBuild(t, routers)

	n := findNode(t, got, graph.NodeID{Kind: graph.KindRouter, Name: "a@docker"})
	if n.Rule != "Host(`a.example`)" || n.Priority != 1000 || !n.TLS {
		t.Errorf("router node = %+v, want rule Host(`a.example`), priority 1000, TLS", n)
	}
}

// Traefik's default priority is len(rule): bytes, not characters. Its API
// doesn't say whether a priority was set, only which one is used.
func TestBuild_PriorityEqualToRuleLengthInBytes_IsMarkedAsRuleLength(t *testing.T) {
	tests := []struct {
		rule     string
		priority int64
		want     bool
	}{
		{rule: "Host(`a.test`)", priority: 14, want: true},
		{rule: "Host(`ä.test`)", priority: 15, want: true},
		{rule: "Host(`ä.test`)", priority: 14, want: false},
		{rule: "Host(`a.test`)", priority: 1000, want: false},
		{rule: "", priority: 0, want: false},
	}
	for _, tt := range tests {
		got := mustBuild(t, []graph.Router{{Name: "a@file", EntryPoints: []string{"web"}, Service: "svc@file", Rule: tt.rule, Priority: tt.priority}})

		if n := findNode(t, got, graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}); n.PriorityIsRuleLength != tt.want {
			t.Errorf("rule %q, priority %d: PriorityIsRuleLength = %v, want %v", tt.rule, tt.priority, n.PriorityIsRuleLength, tt.want)
		}
	}
}

func TestBuild_ErrorsChangedAfterwards_GraphIsUnaffected(t *testing.T) {
	errs := []string{"some warning"}
	routers := []graph.Router{
		{Name: "a@docker", EntryPoints: []string{"websecure"}, Service: "svc@docker", Errors: errs},
	}

	got := mustBuild(t, routers)
	errs[0] = "changed"

	if n := got.Nodes[0]; !slices.Equal(n.Errors, []string{"some warning"}) {
		t.Errorf("errors of %v = %v, want [some warning]", n.ID, n.Errors)
	}
}

// Traefik disables such a router and reports why; one dead-end router must not
// prevent the rest of the graph from being shown.
func TestBuild_RouterWithoutServiceOrChildren_IsKeptWithoutServiceEdge(t *testing.T) {
	routers := []graph.Router{
		{
			Name:        "dead-end@docker",
			EntryPoints: []string{"websecure"},
			Status:      graph.StatusDisabled,
			Errors:      []string{"router has no service and no child routers"},
		},
	}

	got := mustBuild(t, routers)

	router := graph.NodeID{Kind: graph.KindRouter, Name: "dead-end@docker"}
	want := []graph.Edge{{From: graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"}, To: router}}
	if !slices.Equal(got.Edges, want) {
		t.Errorf("edges = %v, want %v", got.Edges, want)
	}
}

func TestBuild_InvalidName_ReturnsErrorOfTheItemKind(t *testing.T) {
	tests := map[string]struct {
		routing graph.Routing
		want    error
	}{
		"router with empty name": {
			graph.Routing{Routers: []graph.Router{{Name: "", EntryPoints: []string{"websecure"}, Service: "svc@docker"}}},
			graph.ErrInvalidRouter,
		},
		"routers with duplicate name": {
			graph.Routing{Routers: []graph.Router{
				{Name: "a@file", EntryPoints: []string{"websecure"}, Service: "s1@file"},
				{Name: "a@file", EntryPoints: []string{"websecure"}, Service: "s2@file"},
			}},
			graph.ErrInvalidRouter,
		},
		"entrypoint with empty name": {
			graph.Routing{EntryPoints: []graph.EntryPoint{{Name: "", Address: ":80"}}},
			graph.ErrInvalidEntryPoint,
		},
		"entrypoints with duplicate name": {
			graph.Routing{EntryPoints: []graph.EntryPoint{{Name: "web", Address: ":80"}, {Name: "web", Address: ":81"}}},
			graph.ErrInvalidEntryPoint,
		},
		"middleware with empty name": {
			graph.Routing{Middlewares: []graph.Middleware{{Name: "", Type: "headers"}}},
			graph.ErrInvalidMiddleware,
		},
		"middlewares with duplicate name": {
			graph.Routing{Middlewares: []graph.Middleware{{Name: "auth@file", Type: "basicauth"}, {Name: "auth@file", Type: "forwardauth"}}},
			graph.ErrInvalidMiddleware,
		},
		"service with empty name": {
			graph.Routing{Services: []graph.Service{{Name: ""}}},
			graph.ErrInvalidService,
		},
		"services with duplicate name": {
			graph.Routing{Services: []graph.Service{{Name: "app@file"}, {Name: "app@file"}}},
			graph.ErrInvalidService,
		},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			_, err := graph.Build(test.routing)

			if !errors.Is(err, test.want) {
				t.Errorf("err = %v, want %v", err, test.want)
			}
		})
	}
}

func assertMiddlewares(t *testing.T, g graph.Graph, router graph.NodeID, want []string) {
	t.Helper()
	if got := findNode(t, g, router).Middlewares; !slices.Equal(got, want) {
		t.Errorf("middlewares of %v = %v, want %v", router, got, want)
	}
}

func mustBuild(t *testing.T, routers []graph.Router) graph.Graph {
	t.Helper()
	return mustBuildRouting(t, graph.Routing{Routers: routers})
}

func mustBuildRouting(t *testing.T, routing graph.Routing) graph.Graph {
	t.Helper()
	g, err := graph.Build(routing)
	if err != nil {
		t.Fatalf("Build: unexpected error: %v", err)
	}
	return g
}

func findNode(t *testing.T, g graph.Graph, id graph.NodeID) graph.Node {
	t.Helper()
	i := slices.IndexFunc(g.Nodes, func(n graph.Node) bool { return n.ID == id })
	if i < 0 {
		t.Fatalf("node %v missing from %v", id, g.Nodes)
	}
	return g.Nodes[i]
}
