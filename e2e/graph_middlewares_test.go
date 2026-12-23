//go:build e2e

package e2e_test

import (
	"maps"
	"slices"
	"testing"

	"github.com/samber/lo"
)

func checkMiddlewareRoles(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		roles := lo.SliceToMap(g.Middlewares, func(m middlewareJSON) (string, string) { return m.Name, m.Role })
		for name, want := range map[string]string{
			"lan-allow@file":      "allow",
			"crowdsec@file":       "ban", // a plugin, recognised by its key
			"admin-auth@file":     "login",
			"secure-headers@file": "other",
			"<b>bold</b>@file":    "missing", // referenced by a router, not defined
			// Traefik's own, for the entrypoint redirect: the trace relies on its role.
			"redirect-web-to-websecure@internal": "redirect",
		} {
			if got := roles[name]; got != want {
				t.Errorf("role of %s = %q, want %q", name, got, want)
			}
		}
	}
}

func checkMiddlewares(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		want := map[string]middlewareJSON{
			"lan-allow@file":  {Name: "lan-allow@file", Type: "ipallowlist", Status: "enabled", SourceRanges: []string{"10.0.0.0/8", "192.168.0.0/16"}},
			"admin-auth@file": {Name: "admin-auth@file", Type: "basicauth", Status: "enabled"},
		}
		for _, m := range g.Middlewares {
			if w, listed := want[m.Name]; listed && (m.Type != w.Type || m.Status != w.Status || !slices.Equal(m.SourceRanges, w.SourceRanges)) {
				t.Errorf("middleware = %+v, want %+v", m, w)
			}
			delete(want, m.Name)
		}
		if len(want) > 0 {
			t.Errorf("middlewares missing: %v", slices.Collect(maps.Keys(want)))
		}
	}
}

func checkMiddlewaresQualified(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		if got := node(t, g, "router:delorean@file").Middlewares; !slices.Equal(got, []string{"strip@file"}) {
			t.Errorf("middlewares = %v, want [strip@file]", got)
		}
	}
}

func checkChainMembersQualified(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		chain, _ := lo.Find(g.Middlewares, func(m middlewareJSON) bool { return m.Name == "strip-chain@file" })
		if want := []string{"strip@file", "add-prefix@file"}; !slices.Equal(chain.Chain, want) {
			t.Errorf("strip-chain = %+v, want members %v", chain, want)
		}
	}
}
