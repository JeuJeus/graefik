package graph_test

import (
	"slices"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Types are Traefik's lower-cased config field names (pkg/api extractType).
func TestBuild_Middleware_GetsTheRoleOfItsType(t *testing.T) {
	tests := map[string]graph.Role{
		"ipallowlist":     graph.RoleAllow,
		"ipwhitelist":     graph.RoleAllow, // deprecated name, still accepted by Traefik
		"basicauth":       graph.RoleLogin,
		"digestauth":      graph.RoleLogin,
		"forwardauth":     graph.RoleLogin,
		"redirectscheme":  graph.RoleRedirect,
		"redirectregex":   graph.RoleRedirect,
		"requestredirect": graph.RoleRedirect, // Gateway API filter
		"headers":         graph.RoleOther,
		"ratelimit":       graph.RoleOther,
		"":                graph.RoleOther, // a type Traefik could not tell
		// Plugins report their key from the static config, chosen by the user.
		"crowdsec-bouncer-traefik-plugin": graph.RoleBan,
		"crowdsec":                        graph.RoleBan,
		"geoblock":                        graph.RoleOther,
	}
	for middlewareType, want := range tests {
		t.Run(middlewareType, func(t *testing.T) {
			routing := graph.Routing{Middlewares: []graph.Middleware{{Name: "m@file", Type: middlewareType}}}

			got := mustBuildRouting(t, routing)

			assertRole(t, got, "m@file", want)
		})
	}
}

// Traefik disables a router whose middleware doesn't exist but still lists the
// reference; the graph lists such a middleware so every chain name resolves.
func TestBuild_MiddlewareReferencedButNotListed_IsListedAsMissing(t *testing.T) {
	routing := graph.Routing{
		Routers: []graph.Router{
			{Name: "a@file", Middlewares: []string{"lan-allow@file", "gone@file"}, Status: graph.StatusDisabled},
			{Name: "b@file", Middlewares: []string{"gone@file"}, Status: graph.StatusDisabled},
		},
		Middlewares: []graph.Middleware{{Name: "lan-allow@file", Type: "ipallowlist"}},
	}

	got := mustBuildRouting(t, routing)

	names := lo.Map(got.Middlewares, func(m graph.Middleware, _ int) string { return m.Name })
	if want := []string{"lan-allow@file", "gone@file"}; !slices.Equal(names, want) {
		t.Errorf("middlewares = %v, want %v", names, want)
	}
	assertRole(t, got, "gone@file", graph.RoleMissing)
}

func assertRole(t *testing.T, g graph.Graph, middleware string, want graph.Role) {
	t.Helper()
	for _, m := range g.Middlewares {
		if m.Name == middleware {
			if m.Role != want {
				t.Errorf("role of %s = %q, want %q", middleware, m.Role, want)
			}
			return
		}
	}
	t.Fatalf("middleware %s missing from %+v", middleware, g.Middlewares)
}
