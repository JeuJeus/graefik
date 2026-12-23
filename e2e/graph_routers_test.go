//go:build e2e

package e2e_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/samber/lo"
)

func checkMiddlewaresQualified(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		if got := node(t, g, "router:delorean@file").Middlewares; !slices.Equal(got, []string{"strip@file"}) {
			t.Errorf("middlewares = %v, want [strip@file]", got)
		}
	}
}

func checkEnabledRouter(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		if got := node(t, g, "router:delorean@file").Status; got != "enabled" {
			t.Errorf("status = %q, want enabled", got)
		}
	}
}

func checkDisabledRouter(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		n := node(t, g, "router:hell@file")
		if n.Status != "disabled" || len(n.Errors) == 0 {
			t.Errorf("status = %q, errors = %v; want disabled with errors", n.Status, n.Errors)
		}
	}
}

func checkRouterMatchSettings(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		n := node(t, g, "router:twinpines-admin@file")
		if n.Rule != "Host(`twinpines.localhost`) && PathPrefix(`/admin`)" || n.Priority != "1985" || !n.TLS {
			t.Errorf("router = %+v, want its rule, priority 1985 and TLS", n)
		}
	}
}

func checkRulesParse(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		withRules := lo.Filter(g.Nodes, func(n nodeJSON, _ int) bool { return n.Rule != "" })
		if len(withRules) < 5 {
			t.Fatalf("only %d routers with rules, want the whole fixture", len(withRules))
		}
		for _, n := range withRules {
			if n.RuleError != "" {
				t.Errorf("%s: rule %q: %s", n.ID, n.Rule, n.RuleError)
			}
		}
	}
}

func checkRouterHosts(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		if admin := node(t, g, "router:twinpines-admin@file"); !slices.Equal(admin.Hosts, []string{"twinpines.localhost"}) || admin.AnyHost {
			t.Errorf("twinpines-admin = %+v, want host twinpines.localhost only", admin)
		}
		if timeline := node(t, g, "router:timeline@file"); len(timeline.Hosts) != 0 || !timeline.AnyHost {
			t.Errorf("timeline = %+v, want any host (PathPrefix only)", timeline)
		}
		if redirect := node(t, g, "router:web-to-websecure@internal"); !slices.Equal(redirect.HostPatterns, []string{"^.+$"}) {
			t.Errorf("redirect router = %+v, want host pattern ^.+$", redirect)
		}
	}
}

func checkEntryPointRedirectMarked(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		for router, want := range map[string]bool{"router:web-to-websecure@internal": true, "router:delorean@file": false} {
			if marked := node(t, g, router).EntryPointRedirect; marked != want {
				t.Errorf("%s marked as entrypoint redirect = %v, want %v", router, marked, want)
			}
		}
	}
}

func checkRouterPaths(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		if admin := node(t, g, "router:twinpines-admin@file"); !slices.Equal(admin.Paths, []string{"/admin"}) || admin.AnyPath {
			t.Errorf("twinpines-admin = %+v, want path /admin only", admin)
		}
		if delorean := node(t, g, "router:delorean@file"); len(delorean.Paths) != 0 || !delorean.AnyPath {
			t.Errorf("delorean = %+v, want any path", delorean)
		}
	}
}

// A login inside a chain guards clocktower; a child's ways are its parent's
// entrypoints. web's redirect (priority MaxInt64-1) is tried before biff-a;
// bounce's (priority 50) after hillvalley, which the file provider puts first.
func checkRouterWays(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		for router, want := range map[string][]wayJSON{
			"router:clocktower@file":        {{EntryPoint: "entrypoint:open", Guard: "login"}},
			"router:clocktower-health@file": {{EntryPoint: "entrypoint:open", Guard: "none"}},
			"router:biff-a@file":            {{EntryPoint: "entrypoint:web", Guard: "redirect"}},
			"router:hillvalley@file":        {{EntryPoint: "entrypoint:bounce", Guard: "none"}},
			"router:timeline-1955@file":     {{EntryPoint: "entrypoint:websecure", Guard: "none"}},
		} {
			if ways := node(t, g, router).Ways; !slices.Equal(ways, want) {
				t.Errorf("ways of %s = %+v, want %+v", router, ways, want)
			}
		}
	}
}

func runEdgeChecks(t *testing.T, g graphJSON) {
	t.Helper()
	for _, e := range [][2]string{
		{"entrypoint:open", "router:delorean@file"},
		{"router:delorean@file", "service:delorean@file"},     // unqualified service name, qualified
		{"router:timeline@file", "router:timeline-1955@file"}, // parent -> child
	} {
		t.Run("edge "+e[0]+" -> "+e[1], func(t *testing.T) {
			if !hasEdge(g, e[0], e[1]) {
				t.Errorf("edge missing; edges = %+v", g.Edges)
			}
		})
	}
}

func checkParentHasNoServiceEdge(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		if slices.ContainsFunc(g.Edges, func(e edgeJSON) bool {
			return e.From == "router:timeline@file" && strings.HasPrefix(e.To, "service:")
		}) {
			t.Errorf("unexpected service edge from router:timeline@file; edges = %+v", g.Edges)
		}
	}
}

func hasEdge(g graphJSON, from, to string) bool {
	return slices.ContainsFunc(g.Edges, func(e edgeJSON) bool { return e.From == from && e.To == to })
}
