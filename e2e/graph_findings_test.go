//go:build e2e

package e2e_test

import (
	"slices"
	"testing"

	"github.com/samber/lo"
)

func checkStatusFindings(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		byRouter := lo.GroupBy(g.Findings, func(f findingJSON) string { return f.Router })
		hell := byRouter["hell@file"]
		if len(hell) != 1 || hell[0].Level != "error" || !slices.Equal(hell[0].Hosts, []string{"hell.localhost"}) ||
			hell[0].Detail == "" {
			t.Errorf("findings of hell@file = %+v, want one error for hell.localhost with a detail", hell)
		}
		statusFindings := lo.Reject(byRouter["delorean@file"], func(f findingJSON, _ int) bool { return f.Level == "note" })
		if len(statusFindings) != 0 {
			t.Errorf("status findings of delorean@file = %+v, want none", statusFindings)
		}
	}
}

// open is public (GRAEFIK_PUBLIC_ENTRYPOINTS): delorean serves on it without a
// login, clocktower only behind one inside a chain. clocktower-spare has clocktower's rule
// on spare without that login; clocktower-health is tried before clocktower. gigawatt
// repeats a middleware websecure prepends.
func checkExposureFindings(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		byRouter := lo.GroupBy(g.Findings, func(f findingJSON) string { return f.Router })
		for router, want := range map[string][]string{
			"delorean@file":         {"Public router without login: public entrypoints: open"},
			"clocktower@file":       nil,
			"gigawatt@file":         {"warning Middleware runs twice: on the entrypoint and the router: lan-allow@file"},
			"clocktower-spare@file": {"Login on other entrypoints only: login on: open; none on: spare"},
			"clocktower-health@file": {
				"Public router without login: public entrypoints: open",
				"Tried before a router with login: skips the login of: clocktower@file on open",
			},
			"biff-a@file": nil, // public too, but web's redirect is tried first
		} {
			if got := lo.Map(byRouter[router], noteText); !slices.Equal(got, want) {
				t.Errorf("findings of %s = %q, want notes %q", router, got, want)
			}
		}
	}
}

// spare's zone is unknown (not public, no allow-list): clocktower-spare serves on
// it without login. hoverboard@file is a service no router uses.
func checkNodeFindings(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		byNode := lo.GroupBy(g.Findings, func(f findingJSON) string { return f.Node })
		for node, want := range map[string][]string{
			"entrypoint:spare":        {"Unknown zone, serves without login: routers without login: clocktower-spare@file"},
			"service:hoverboard@file": {"Service used by no router: "},
		} {
			if got := lo.Map(byNode[node], noteText); !slices.Equal(got, want) {
				t.Errorf("findings of %s = %q, want notes %q", node, got, want)
			}
		}
	}
}

// noteText is f as "title: detail", prefixed with its level unless a note.
func noteText(f findingJSON, _ int) string {
	return lo.Ternary(f.Level == "note", "", f.Level+" ") + f.Title + ": " + f.Detail
}

func checkFindingChecks(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		known := []string{"status", "public-without-login", "login-elsewhere", "before-login", "runs-twice", "unused-service", "unknown-zone"}
		for _, finding := range g.Findings {
			if !slices.Contains(known, finding.Check) {
				t.Errorf("finding %q has check %q, want one of %v", finding.Title, finding.Check, known)
			}
		}
		if len(g.Findings) == 0 {
			t.Error("no findings")
		}
	}
}
