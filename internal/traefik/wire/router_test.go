package wire_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

func TestRouters_EffectiveEntryPoints_AreTheRoutersEntryPoints(t *testing.T) {
	got := decodeList(t, "routers", `[{
		"name": "web@docker",
		"provider": "docker",
		"entryPoints": ["web"],
		"using": ["web", "websecure"],
		"service": "app@docker",
		"status": "enabled"
	}]`).Routers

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
	got := decodeList(t, "routers", `[{
		"name": "api-v1@myprovider",
		"provider": "myprovider",
		"middlewares": ["strip", "auth@file"],
		"service": "v1",
		"parentRefs": ["api@file"],
		"status": "disabled",
		"error": ["some error"]
	}]`).Routers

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
	got := decodeList(t, "routers", `[
		{"name": "secure@file", "provider": "file", "rule": "Host(\u0060a.example\u0060)", "priority": 1000, "tls": {"certResolver": "le"}},
		{"name": "plain@file", "provider": "file", "rule": "PathPrefix(\u0060/\u0060)", "priority": 15, "ruleSyntax": "v2"}
	]`).Routers

	want := []graph.Router{
		{Name: "secure@file", Provider: "file", Rule: "Host(`a.example`)", Priority: 1000, TLS: true, Status: graph.StatusUnknown},
		{Name: "plain@file", Provider: "file", RuleSyntax: "v2", Rule: "PathPrefix(`/`)", Priority: 15, Status: graph.StatusUnknown},
	}
	assertRouters(t, got, want)
}

func TestRouters_ParentRouterWithoutService_KeepsServiceEmpty(t *testing.T) {
	got := decodeList(t, "routers", `[{"name": "api@myprovider", "provider": "myprovider", "using": ["websecure"], "status": "enabled"}]`).Routers

	assertRouters(t, got, []graph.Router{{Name: "api@myprovider", Provider: "myprovider", EntryPoints: []string{"websecure"}, Status: graph.StatusEnabled}})
}

// Status is untrusted text; the graph only ever carries one of its known values.
func TestRouters_UnknownStatus_BecomesStatusUnknown(t *testing.T) {
	got := decodeList(t, "routers", `[{"name": "a@file", "service": "svc@file", "status": "<b>new-status</b>"}]`).Routers

	assertRouters(t, got, []graph.Router{{Name: "a@file", Service: "svc@file", Status: graph.StatusUnknown}})
}

// decodeList converts one list, as the Traefik API serves it, under its snapshot key.
func decodeList(t *testing.T, key, list string) graph.Routing {
	t.Helper()
	routing, err := wire.DecodeSnapshot(strings.NewReader(`{"` + key + `": ` + list + `}`))
	if err != nil {
		t.Fatalf("DecodeSnapshot: %v", err)
	}
	return routing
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
