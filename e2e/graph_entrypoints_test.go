//go:build e2e

package e2e_test

import (
	"slices"
	"testing"
)

func checkEntryPoints(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		if web := node(t, g, "entrypoint:web"); web.Address != ":80" || web.RedirectTo != "entrypoint:websecure" {
			t.Errorf("web = %+v, want address :80, redirect to websecure", web)
		}
		if spare := node(t, g, "entrypoint:spare"); spare.Address != ":1985" {
			t.Errorf("spare = %+v, want an entrypoint node with address :1985 although no router uses it", spare)
		}
		websecure := node(t, g, "entrypoint:websecure")
		if want := []string{"lan-allow@file", "secure-headers"}; !slices.Equal(websecure.Middlewares, want) {
			t.Errorf("websecure middlewares = %v, want %v", websecure.Middlewares, want)
		}
	}
}

func checkZones(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		for id, want := range map[string][2]string{
			"entrypoint:web":       {"public", "configured"}, // GRAEFIK_PUBLIC_ENTRYPOINTS
			"entrypoint:open":      {"public", "configured"},
			"entrypoint:websecure": {"lan", "inferred"}, // lan-allow: private ranges only
			"entrypoint:spare":     {"unknown", ""},
		} {
			if n := node(t, g, id); n.Zone != want[0] || n.ZoneSource != want[1] {
				t.Errorf("%s zone = %q (%q), want %q (%q)", id, n.Zone, n.ZoneSource, want[0], want[1])
			}
		}
	}
}

func checkEntryPointMiddlewareCount(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		split := node(t, g, "router:websecure-twinpines@file")
		if want := []string{"lan-allow@file", "secure-headers@file", "strip@file"}; !slices.Equal(split.Middlewares, want) || split.EntryPointMiddlewares != 2 {
			t.Errorf("websecure-twinpines = %+v, want middlewares %v of which the first 2 from the entrypoint", split, want)
		}
		if parent := node(t, g, "router:timeline@file"); parent.EntryPointMiddlewares != 2 {
			t.Errorf("timeline = %+v, want both websecure middlewares counted", parent)
		}
		if unsplit := node(t, g, "router:twinpines@file"); unsplit.EntryPointMiddlewares != 0 {
			t.Errorf("twinpines = %+v, want no entrypoint middlewares (web has none)", unsplit)
		}
	}
}
