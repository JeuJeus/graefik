//go:build e2e

package e2e_test

import (
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/samber/lo"
)

func traceURL(t *testing.T, appURL, entryPoint, tracedURL string) traceJSON {
	t.Helper()
	var traced traceJSON
	getJSON(t, appURL+"/api/trace?entrypoint="+entryPoint+"&url="+url.QueryEscape(tracedURL), &traced)
	return traced
}

// tracedRouters are the router names each hop passes.
func tracedRouters(traced traceJSON) [][]string {
	return lo.Map(traced.Hops, func(hop hopJSON, _ int) []string {
		return lo.Map(hop.Routers, func(step routerStepJSON, _ int) string { return strings.TrimPrefix(step.Router, "router:") })
	})
}

// bounce's entrypoint redirect ties with hillvalley at priority 50: for
// hillvalley.localhost the file provider wins by the default precedence; other
// hosts follow the redirect to websecure. The child timeline-1955 is reached through
// its parent timeline.
func checkTraces(appURL string) func(*testing.T) {
	return func(t *testing.T) {
		byPrecedence := traceURL(t, appURL, "bounce", "http://hillvalley.localhost/")
		if len(byPrecedence.Hops) != 1 || byPrecedence.Hops[0].Outcome != "routed" ||
			!slices.Equal(byPrecedence.Hops[0].PrecedenceOver, []string{"router:bounce-to-websecure@internal"}) {
			t.Errorf("hillvalley.localhost on bounce = %+v, want routed to hillvalley over the redirect by precedence", byPrecedence)
		}
		if redirected := traceURL(t, appURL, "bounce", "http://oldwest.localhost/"); len(redirected.Hops) != 2 ||
			redirected.Hops[0].Outcome != "redirected" || redirected.Hops[1].EntryPoint != "entrypoint:websecure" {
			t.Errorf("oldwest.localhost on bounce = %+v, want redirected on to websecure", redirected)
		}
		if child := traceURL(t, appURL, "websecure", "http://lonepine.localhost/api/v1/users"); !slices.EqualFunc(tracedRouters(child),
			[][]string{{"timeline@file", "timeline-1955@file"}}, slices.Equal[[]string]) {
			t.Errorf("/api/v1 on websecure passes %v, want [[timeline@file timeline-1955@file]]", tracedRouters(child))
		}
		if status, _ := getStatusAndHeader(t, appURL+"/api/trace?entrypoint=web&url="+url.QueryEscape("file:///etc/passwd"), ""); status != http.StatusBadRequest {
			t.Errorf("trace of a file URL: status %d, want 400 (parsed, never fetched)", status)
		}
	}
}
