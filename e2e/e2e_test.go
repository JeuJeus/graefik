//go:build e2e

// Package e2e_test runs the real binary against a real Traefik (Docker
// Compose; the file provider, and the Docker provider against a stand-in for
// the Docker API). Run with: go test -tags e2e ./e2e/...
// Set GOCOVERDIR to collect coverage of the binary (it is built with -cover).
package e2e_test

import (
	"net/http"
	"os"
	"os/exec"
	"slices"
	"strings"
	"testing"
)

func TestGraph_AgainstRealTraefik(t *testing.T) {
	traefikURL := startTraefik(t)
	appURL := startApp(t, traefikURL)

	var routingGraph graphJSON
	getJSON(t, appURL+"/api/graph", &routingGraph)

	t.Run("unqualified middleware gets the router's provider", checkMiddlewaresQualified(routingGraph))
	t.Run("trace: precedence, entrypoint redirect, child router", checkTraces(appURL))
	t.Run("enabled router reports enabled", checkEnabledRouter(routingGraph))
	t.Run("router with missing service is disabled with an error", checkDisabledRouter(routingGraph))
	t.Run("disabled router is an error finding, enabled one no status finding", checkStatusFindings(routingGraph))
	t.Run("protection findings: exposure, bypasses, duplicates", checkExposureFindings(routingGraph))
	t.Run("entrypoint and service findings name their node", checkNodeFindings(routingGraph))
	t.Run("every finding names the check that found it", checkFindingChecks(routingGraph))
	t.Run("router carries rule, priority and TLS", checkRouterMatchSettings(routingGraph))
	t.Run("every rule Traefik accepts parses", checkRulesParse(routingGraph))
	t.Run("routers list the hosts their rule matches", checkRouterHosts(routingGraph))
	t.Run("routers list the paths their rule matches", checkRouterPaths(routingGraph))
	t.Run("routers list their ways in and what guards each", checkRouterWays(routingGraph))
	t.Run("the router of an entrypoint redirect is marked", checkEntryPointRedirectMarked(routingGraph))
	t.Run("entrypoints order routers by priority and flag ties", checkRouterOrders(routingGraph))
	t.Run("parents order their children", checkChildOrders(routingGraph))
	t.Run("entrypoints carry address, middlewares and redirect", checkEntryPoints(routingGraph))
	t.Run("middlewares are listed with type and source ranges", checkMiddlewares(routingGraph))
	t.Run("entrypoints have zones: configured, inferred, unknown", checkZones(routingGraph))
	t.Run("middlewares have roles, missing ones included", checkMiddlewareRoles(routingGraph))
	t.Run("chain members are qualified with the chain's provider", checkChainMembersQualified(routingGraph))
	t.Run("router counts the middlewares its entrypoint prepends", checkEntryPointMiddlewareCount(routingGraph))
	t.Run("services carry servers, unused ones included", checkServices(routingGraph))
	t.Run("noop@internal, and only it, is a placeholder", checkPlaceholder(routingGraph))
	t.Run("credentials never reach the JSON", checkNoSecrets(appURL))
	runEdgeChecks(t, routingGraph)
	t.Run("parent router has no service edge", checkParentHasNoServiceEdge(routingGraph))
	t.Run("request for a foreign host (DNS rebinding) is rejected", checkForeignHostRejected(appURL))
	t.Run("a build without a release version reports dev", checkServesVersion(appURL, "dev"))
	t.Run("browser", runBrowserTests(appURL))
	t.Run("Traefik API facts", runAPIFactChecks(traefikURL))
}

func checkServesVersion(appURL, want string) func(*testing.T) {
	return func(t *testing.T) {
		var got struct {
			Version string `json:"version"`
		}
		getJSON(t, appURL+"/api/version", &got)
		if got.Version != want {
			t.Errorf("version = %q, want %q", got.Version, want)
		}
	}
}

// The fixture hides fake credentials in middleware config and a server URL.
func checkNoSecrets(appURL string) func(*testing.T) {
	return func(t *testing.T) {
		if body := getBody(t, appURL+"/api/graph"); strings.Contains(body, "e2e-secret-marker") {
			t.Errorf("graph JSON leaks credentials: %s", body)
		}
	}
}

func checkForeignHostRejected(appURL string) func(*testing.T) {
	return func(t *testing.T) {
		if status, _ := getStatusAndHeader(t, appURL+"/api/graph", "attacker.example"); status != http.StatusMisdirectedRequest {
			t.Errorf("status = %d, want %d", status, http.StatusMisdirectedRequest)
		}
	}
}

// runBrowserTests runs the Playwright tests against appURL.
func runBrowserTests(appURL string) func(*testing.T) {
	return func(t *testing.T) {
		if os.Getenv("GRAEFIK_E2E_BROWSER") != "1" {
			t.Skip("set GRAEFIK_E2E_BROWSER=1 to run the Playwright tests (needs `npx playwright install chromium`)")
		}
		cmd := exec.CommandContext(t.Context(), "npx", "playwright", "test")
		cmd.Dir = ".."
		cmd.Env = append(os.Environ(), "GRAEFIK_E2E_APP_URL="+appURL)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Errorf("playwright: %v\n%s", err, out)
		}
	}
}

func node(t *testing.T, g graphJSON, id string) nodeJSON {
	t.Helper()
	i := slices.IndexFunc(g.Nodes, func(n nodeJSON) bool { return n.ID == id })
	if i < 0 {
		t.Fatalf("node %s missing", id)
	}
	return g.Nodes[i]
}
