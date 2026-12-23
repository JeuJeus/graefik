package response_test

import (
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/response"
)

func TestGraphOf_NodesAndEdges_AreInJSON(t *testing.T) {
	router := graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}
	service := graph.NodeID{Kind: graph.KindService, Name: "svc@file"}
	g := graph.Graph{
		Nodes: []graph.Node{
			{ID: router, Middlewares: []string{"auth@file"}, Status: graph.StatusEnabled},
			{ID: service},
		},
		Edges: []graph.Edge{{From: router, To: service}},
	}

	want := `{"nodes":[` +
		`{"id":"router:a@file","kind":"router","name":"a@file","middlewares":["auth@file"],"status":"enabled"},` +
		`{"id":"service:svc@file","kind":"service","name":"svc@file"}],` +
		`"edges":[{"from":"router:a@file","to":"service:svc@file"}]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_RouterMatchSettings_AreInJSON(t *testing.T) {
	router := graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}
	g := graph.Graph{Nodes: []graph.Node{{ID: router, Rule: "Hots(`a.example`)", RuleError: `unknown matcher "Hots": invalid rule`, Priority: 1000, TLS: true}}}

	want := `{"nodes":[` +
		`{"id":"router:a@file","kind":"router","name":"a@file","rule":"Hots(` + "`a.example`" + `)",` +
		`"ruleError":"unknown matcher \"Hots\": invalid rule","priority":"1000","tls":true}],` +
		`"edges":[]}`
	assertJSON(t, response.GraphOf(g), want)
}

// The UI marks the leading middlewares that come from the entrypoint.
func TestGraphOf_EntryPointMiddlewareCount_IsInJSON(t *testing.T) {
	router := graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}
	g := graph.Graph{Nodes: []graph.Node{{ID: router, Middlewares: []string{"lan-allow@file", "auth@file"}, EntryPointMiddlewares: 1}}}

	want := `{"nodes":[` +
		`{"id":"router:a@file","kind":"router","name":"a@file","middlewares":["lan-allow@file","auth@file"],"entryPointMiddlewares":1}],` +
		`"edges":[]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_RouterHostsAndPaths_AreInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{{
		ID:    graph.NodeID{Kind: graph.KindRouter, Name: "a@file"},
		Hosts: graph.Hosts{Names: []string{"a.example"}, Patterns: []string{"^b"}, Any: true},
		Paths: graph.Paths{Values: []string{"/api"}, Patterns: []string{"^/v1"}, Any: true},
	}}}

	want := `{"nodes":[{"id":"router:a@file","kind":"router","name":"a@file",` +
		`"hosts":["a.example"],"hostPatterns":["^b"],"anyHost":true,"paths":["/api"],"pathPatterns":["^/v1"],"anyPath":true}],` +
		`"edges":[]}`
	assertJSON(t, response.GraphOf(g), want)
}

// A child's effective hosts are sent even when empty: then no request reaches it.
func TestGraphOf_ChildEffectiveHosts_AreInJSON(t *testing.T) {
	reached, unreachable := graph.Hosts{Names: []string{"a.example"}}, graph.Hosts{}
	g := graph.Graph{Nodes: []graph.Node{
		{ID: graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}, EffectiveHosts: &reached},
		{ID: graph.NodeID{Kind: graph.KindRouter, Name: "b@file"}, EffectiveHosts: &unreachable},
	}}

	want := `{"nodes":[{"id":"router:a@file","kind":"router","name":"a@file","effectiveHosts":{"hosts":["a.example"]}},` +
		`{"id":"router:b@file","kind":"router","name":"b@file","effectiveHosts":{}}],` +
		`"edges":[]}`
	assertJSON(t, response.GraphOf(g), want)
}

// An open way is spelled out: the UI never has to read an empty guard.
// The router of an entrypoint redirect is marked.
func TestGraphOf_RouterWaysAndEntryPointRedirect_AreInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{{
		ID:   graph.NodeID{Kind: graph.KindRouter, Name: "a@file"},
		Ways: []graph.Way{{EntryPoint: "web", Guard: graph.GuardNone}, {EntryPoint: "websecure", Guard: graph.GuardLogin}},
	}, {
		ID:                 graph.NodeID{Kind: graph.KindRouter, Name: "web-to-websecure@internal"},
		EntryPointRedirect: true,
	}}}

	want := `{"nodes":[{"id":"router:a@file","kind":"router","name":"a@file",` +
		`"ways":[{"entryPoint":"entrypoint:web","guard":"none"},{"entryPoint":"entrypoint:websecure","guard":"login"}]},` +
		`{"id":"router:web-to-websecure@internal","kind":"router","name":"web-to-websecure@internal","entryPointRedirect":true}],` +
		`"edges":[]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_PriorityThatIsRuleLength_IsMarkedInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{{
		ID:                   graph.NodeID{Kind: graph.KindRouter, Name: "a@file"},
		Rule:                 "Host(`a.test`)",
		Priority:             14,
		PriorityIsRuleLength: true,
	}}}

	want := `{"nodes":[{"id":"router:a@file","kind":"router","name":"a@file",` +
		"\"rule\":\"Host(`a.test`)\",\"priority\":\"14\",\"priorityIsRuleLength\":true}],\"edges\":[]}"
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_PlaceholderService_IsMarkedInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{{ID: graph.NodeID{Kind: graph.KindService, Name: "noop@internal"}, Placeholder: true}}}

	want := `{"nodes":[{"id":"service:noop@internal","kind":"service","name":"noop@internal","placeholder":true}],"edges":[]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_EntryPointZones_AreInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{
		{ID: graph.NodeID{Kind: graph.KindEntryPoint, Name: "public"}, Zone: graph.ZonePublic, ZoneSource: graph.ZoneSourceConfigured},
		{ID: graph.NodeID{Kind: graph.KindEntryPoint, Name: "web"}, Zone: graph.ZoneUnknown},
	}}

	want := `{"nodes":[` +
		`{"id":"entrypoint:public","kind":"entrypoint","name":"public","zone":"public","zoneSource":"configured"},` +
		`{"id":"entrypoint:web","kind":"entrypoint","name":"web","zone":"unknown"}],` +
		`"edges":[]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_EntryPointSettings_AreInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{
		{ID: graph.NodeID{Kind: graph.KindEntryPoint, Name: "web"}, Address: ":80", RedirectTo: "websecure"},
		{ID: graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"}, Address: ":443", Middlewares: []string{"lan-allow@file"}},
	}}

	want := `{"nodes":[` +
		`{"id":"entrypoint:web","kind":"entrypoint","name":"web","address":":80","redirectTo":"entrypoint:websecure"},` +
		`{"id":"entrypoint:websecure","kind":"entrypoint","name":"websecure","middlewares":["lan-allow@file"],"address":":443"}],` +
		`"edges":[]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_Middlewares_AreListedBesideTheGraph(t *testing.T) {
	g := graph.Graph{Middlewares: []graph.Middleware{
		{Name: "lan-allow@file", Type: "ipallowlist", Status: graph.StatusEnabled, SourceRanges: []string{"10.0.0.0/8"}},
		{Name: "auth@file", Type: "basicauth", Status: graph.StatusEnabled},
	}}

	want := `{"nodes":[],"edges":[],"middlewares":[` +
		`{"name":"lan-allow@file","type":"ipallowlist","status":"enabled","sourceRanges":["10.0.0.0/8"]},` +
		`{"name":"auth@file","type":"basicauth","status":"enabled"}]}`
	assertJSON(t, response.GraphOf(g), want)
}

// The UI shows a chain's members; roles are resolved through them.
func TestGraphOf_ChainMembers_AreInJSON(t *testing.T) {
	g := graph.Graph{Middlewares: []graph.Middleware{
		{Name: "secure@file", Type: "chain", Chain: []string{"auth@file", "strip@file"}, Role: graph.RoleOther},
	}}

	want := `{"nodes":[],"edges":[],"middlewares":[` +
		`{"name":"secure@file","type":"chain","chain":["auth@file","strip@file"],"role":"other"}]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_MiddlewareRoles_AreInJSON(t *testing.T) {
	g := graph.Graph{Middlewares: []graph.Middleware{
		{Name: "lan-allow@file", Type: "ipallowlist", Role: graph.RoleAllow},
		{Name: "gone@file", Role: graph.RoleMissing},
	}}

	want := `{"nodes":[],"edges":[],"middlewares":[` +
		`{"name":"lan-allow@file","type":"ipallowlist","role":"allow"},` +
		`{"name":"gone@file","type":"","role":"missing"}]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_PrecedenceTies_AreListedApartFromTies(t *testing.T) {
	g := graph.Graph{RouterOrders: []graph.RouterOrder{{
		EntryPoint: "web", Routers: []string{"app@docker", "app@file"},
		PrecedenceTies: []graph.Tie{{First: "app@docker", Second: "app@file"}},
	}}}

	want := `{"nodes":[],"edges":[],"routerOrders":[` +
		`{"entryPoint":"entrypoint:web","routers":["router:app@docker","router:app@file"],` +
		`"precedenceTies":[{"first":"router:app@docker","second":"router:app@file"}]}]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_RouterOrders_AreListedBesideTheGraph(t *testing.T) {
	g := graph.Graph{RouterOrders: []graph.RouterOrder{
		{EntryPoint: "web", Routers: []string{"plain@file"}},
		{
			EntryPoint: "web", TLS: true, Routers: []string{"api@file", "app@file"},
			Ties: []graph.Tie{{First: "api@file", Second: "app@file"}},
		},
	}}

	want := `{"nodes":[],"edges":[],"routerOrders":[` +
		`{"entryPoint":"entrypoint:web","routers":["router:plain@file"]},` +
		`{"entryPoint":"entrypoint:web","tls":true,"routers":["router:api@file","router:app@file"],"ties":[{"first":"router:api@file","second":"router:app@file"}]}]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_ChildOrders_AreListedPerParent(t *testing.T) {
	g := graph.Graph{ChildOrders: []graph.ChildOrder{{
		Parent: "parent@file", Routers: []string{"a@file", "b@file"},
		Ties: []graph.Tie{{First: "a@file", Second: "b@file"}},
	}}}

	want := `{"nodes":[],"edges":[],"childOrders":[` +
		`{"parent":"router:parent@file","routers":["router:a@file","router:b@file"],"ties":[{"first":"router:a@file","second":"router:b@file"}]}]}`
	assertJSON(t, response.GraphOf(g), want)
}

// A finding names the node it concerns; only router findings name a router.
func TestGraphOf_Findings_NameTheirNode(t *testing.T) {
	g := graph.Graph{Findings: []graph.Finding{
		{Level: graph.LevelNote, Node: graph.NodeID{Kind: graph.KindRouter, Name: "app@file"}, Router: "app@file", Title: "t"},
		{Level: graph.LevelNote, Node: graph.NodeID{Kind: graph.KindService, Name: "unused@file"}, Title: "u"},
	}}

	want := `{"nodes":[],"edges":[],"findings":[` +
		`{"level":"note","node":"router:app@file","router":"app@file","title":"t"},` +
		`{"level":"note","node":"service:unused@file","title":"u"}]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_Findings_AreListedBesideTheGraph(t *testing.T) {
	g := graph.Graph{Findings: []graph.Finding{{
		Check: graph.CheckStatus, Level: graph.LevelError, Node: graph.NodeID{Kind: graph.KindRouter, Name: "app@file"}, Router: "app@file",
		Hosts: graph.Hosts{Names: []string{"a.example"}, Patterns: []string{`^b\.`}, Any: true},
		Title: "Router disabled", Detail: `the service "<x>" does not exist`,
	}}}

	want := `{"nodes":[],"edges":[],"findings":[{"check":"status","level":"error","node":"router:app@file","router":"app@file",` +
		`"hosts":["a.example"],"hostPatterns":["^b\\."],"anyHost":true,` +
		`"title":"Router disabled","detail":"the service \"\u003cx\u003e\" does not exist"}]}`
	assertJSON(t, response.GraphOf(g), want)
}

func TestGraphOf_ServiceServersAndStatus_AreInJSON(t *testing.T) {
	g := graph.Graph{Nodes: []graph.Node{
		{ID: graph.NodeID{Kind: graph.KindService, Name: "app@file"}, Servers: []string{"http://10.0.0.5:8080"}, Status: graph.StatusEnabled},
	}}

	want := `{"nodes":[` +
		`{"id":"service:app@file","kind":"service","name":"app@file","servers":["http://10.0.0.5:8080"],"status":"enabled"}],` +
		`"edges":[]}`
	assertJSON(t, response.GraphOf(g), want)
}
