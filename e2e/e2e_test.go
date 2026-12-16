//go:build e2e

// Package e2e_test runs the real binary against a real Traefik (Docker
// Compose; the file provider, and the Docker provider against a stand-in for
// the Docker API). Run with: go test -tags e2e ./e2e/...
// Set GOCOVERDIR to collect coverage of the binary (it is built with -cover).
package e2e_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/samber/lo"
)

// graphJSON mirrors the public JSON contract of GET /api/graph; the test treats
// the app as a black box and does not import its packages.
type graphJSON struct {
	Nodes        []nodeJSON        `json:"nodes"`
	Edges        []edgeJSON        `json:"edges"`
	Middlewares  []middlewareJSON  `json:"middlewares"`
	RouterOrders []routerOrderJSON `json:"routerOrders"`
	ChildOrders  []childOrderJSON  `json:"childOrders"`
	Findings     []findingJSON     `json:"findings"`
}

type childOrderJSON struct {
	Parent  string   `json:"parent"`
	Routers []string `json:"routers"`
}

type findingJSON struct {
	Check  string   `json:"check"`
	Level  string   `json:"level"`
	Node   string   `json:"node"`
	Router string   `json:"router"`
	Hosts  []string `json:"hosts"`
	Title  string   `json:"title"`
	Detail string   `json:"detail"`
}

type routerOrderJSON struct {
	EntryPoint string    `json:"entryPoint"`
	TLS        bool      `json:"tls"`
	Routers    []string  `json:"routers"`
	Ties       []tieJSON `json:"ties"`
	// PrecedenceTies are decided by the assumed default providers.precedence.
	PrecedenceTies []tieJSON `json:"precedenceTies"`
}

type tieJSON struct {
	First  string `json:"first"`
	Second string `json:"second"`
}

type middlewareJSON struct {
	Name         string   `json:"name"`
	Type         string   `json:"type"`
	Status       string   `json:"status"`
	SourceRanges []string `json:"sourceRanges"`
	Chain        []string `json:"chain"`
	Role         string   `json:"role"`
}

type nodeJSON struct {
	ID          string   `json:"id"`
	Middlewares []string `json:"middlewares"`
	// EntryPointMiddlewares counts the leading Middlewares the entrypoint prepends.
	EntryPointMiddlewares int       `json:"entryPointMiddlewares"`
	Status                string    `json:"status"`
	Errors                []string  `json:"errors"`
	Rule                  string    `json:"rule"`
	RuleError             string    `json:"ruleError"`
	Hosts                 []string  `json:"hosts"`
	HostPatterns          []string  `json:"hostPatterns"`
	AnyHost               bool      `json:"anyHost"`
	Paths                 []string  `json:"paths"`
	AnyPath               bool      `json:"anyPath"`
	Ways                  []wayJSON `json:"ways"`
	EntryPointRedirect    bool      `json:"entryPointRedirect"`
	Priority              string    `json:"priority"`
	TLS                   bool      `json:"tls"`
	Address               string    `json:"address"`
	RedirectTo            string    `json:"redirectTo"`
	Zone                  string    `json:"zone"`
	ZoneSource            string    `json:"zoneSource"`
	Servers               []string  `json:"servers"`
	Placeholder           bool      `json:"placeholder"`
}

type edgeJSON struct {
	From string `json:"from"`
	To   string `json:"to"`
}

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

// TestImage_RunsHardenedNextToTraefik runs the release image the way the README
// recommends: read-only, without capabilities, reaching Traefik by service name.
func TestImage_RunsHardenedNextToTraefik(t *testing.T) {
	if os.Getenv("GRAEFIK_E2E_IMAGE") != "1" {
		t.Skip("set GRAEFIK_E2E_IMAGE=1 to build and test the Docker image")
	}
	compose := startCompose(t, "image")
	waitForRouters(t, "http://"+compose("port", "traefik", "8080"))
	appURL := "http://" + compose("port", "app", "9000")
	waitForApp(t, appURL)

	t.Run("serves the graph read from Traefik", checkServesGraph(appURL))
	t.Run("serves the UI with a Content Security Policy", checkServesUI(appURL))
	t.Run("reports the version it was built as", checkServesVersion(appURL, "v0.0.0-e2e"))
	t.Run("runs as a non-root user", checkNonRootImage)
	containerID := compose("ps", "-q", "app")
	t.Run("pins the user, whatever the image declares", checkPinnedUser(containerID, "65532:65532"))
	t.Run("has no process running as root", checkNoRootProcess(containerID))
}

// A VERSION that holds more than a release tag would put its rest into
// -ldflags as further linker flags; the build must refuse it.
func TestImage_BuildRefusesAVersionThatAddsLinkerFlags(t *testing.T) {
	if os.Getenv("GRAEFIK_E2E_IMAGE") != "1" {
		t.Skip("set GRAEFIK_E2E_IMAGE=1 to build and test the Docker image")
	}
	for _, version := range []string{"v1.0.0 -X main.version=x", "v1.0.0\n-X main.version=x", "dev\n"} {
		build := exec.CommandContext(t.Context(), "docker", "build", "-q", "--target", "build", "--build-arg", "VERSION="+version, "..")
		if out, err := build.CombinedOutput(); err == nil {
			t.Errorf("VERSION %q: build succeeded, want it refused\n%s", version, out)
		}
	}
}

func checkServesGraph(appURL string) func(*testing.T) {
	return func(t *testing.T) {
		var routingGraph graphJSON
		getJSON(t, appURL+"/api/graph", &routingGraph)
		node(t, routingGraph, "router:delorean@file")
	}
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

func checkServesUI(appURL string) func(*testing.T) {
	return func(t *testing.T) {
		status, header := getStatusAndHeader(t, appURL+"/", "")
		if status != http.StatusOK || header.Get("Content-Security-Policy") == "" {
			t.Errorf("GET / = %d, CSP %q; want 200 with a CSP", status, header.Get("Content-Security-Policy"))
		}
	}
}

func checkNonRootImage(t *testing.T) {
	user := dockerOutput(t, "image", "inspect", "--format", "{{.Config.User}}", "graefik:e2e")
	if slices.Contains([]string{"", "root", "0", "0:0"}, user) {
		t.Errorf("image user = %q, want a non-root user", user)
	}
}

func checkPinnedUser(containerID, want string) func(*testing.T) {
	return func(t *testing.T) {
		out := dockerOutput(t, "container", "inspect", "--format", "{{.Config.User}}", containerID)
		if out != want {
			t.Errorf("container user = %q, want %q", out, want)
		}
	}
}

// checkNoRootProcess asks the host for the UIDs: the distroless image has no ps.
// They are host UIDs, so this assumes Docker without user namespace remapping
// (rootful, as on CI).
func checkNoRootProcess(containerID string) func(*testing.T) {
	return func(t *testing.T) {
		lines := strings.Split(dockerOutput(t, "top", containerID, "-eo", "pid,uid"), "\n")
		if uids := lines[1:]; len(uids) == 0 || slices.Contains(lo.Map(uids, lastField), "0") {
			t.Errorf("process UIDs = %q, want at least one and none 0", uids)
		}
	}
}

func lastField(line string, _ int) string {
	fields := strings.Fields(line)
	return fields[len(fields)-1]
}

func dockerOutput(t *testing.T, args ...string) string {
	t.Helper()
	var stderr bytes.Buffer // apart from the output, so that warnings are not parsed
	command := exec.CommandContext(t.Context(), "docker", args...)
	command.Stderr = &stderr
	out, err := command.Output()
	if err != nil {
		t.Fatalf("docker %s: %v\n%s", strings.Join(args, " "), err, stderr.String())
	}
	return strings.TrimSpace(string(out))
}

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

type wayJSON struct {
	EntryPoint string `json:"entryPoint"`
	Guard      string `json:"guard"`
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

func checkRouterOrders(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		checkWebRouterOrder(t, routerOrder(t, g, "web", false))
		checkWebsecureRouterOrders(t, routerOrder(t, g, "websecure", false), routerOrder(t, g, "websecure", true))
		checkBounceRouterOrder(t, routerOrder(t, g, "bounce", false))
	}
}

// e2e/dynamic.yaml: timeline@file is the parent of timeline-1955@file.
func checkChildOrders(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		want := []childOrderJSON{{Parent: "router:timeline@file", Routers: []string{"router:timeline-1955@file"}}}
		if !slices.EqualFunc(g.ChildOrders, want, func(a, b childOrderJSON) bool {
			return a.Parent == b.Parent && slices.Equal(a.Routers, b.Routers)
		}) {
			t.Errorf("childOrders = %+v, want %+v", g.ChildOrders, want)
		}
	}
}

// A file router with the priority of bounce's entrypoint redirect: the file
// provider precedes internal, so precedence decides the pair.
func checkBounceRouterOrder(t *testing.T, bounce routerOrderJSON) {
	t.Helper()
	want := []tieJSON{{First: "router:hillvalley@file", Second: "router:bounce-to-websecure@internal"}}
	if !slices.Equal(bounce.PrecedenceTies, want) || len(bounce.Ties) > 0 {
		t.Errorf("bounce precedence ties = %v, ties = %v, want precedence ties %v and no ties",
			bounce.PrecedenceTies, bounce.Ties, want)
	}
}

func checkWebRouterOrder(t *testing.T, web routerOrderJSON) {
	t.Helper()
	if len(web.Routers) == 0 || web.Routers[0] != "router:web-to-websecure@internal" {
		t.Errorf("web order = %v, want the entrypoint redirect (priority MaxInt64-1) first", web.Routers)
	}
	if slices.Contains(web.Routers, "router:hell@file") {
		t.Errorf("web order = %v, want disabled hell@file left out", web.Routers)
	}
	if want := []tieJSON{{First: "router:biff-a@file", Second: "router:biff-b@file"}}; !slices.Equal(web.Ties, want) {
		t.Errorf("web ties = %v, want %v (marty/doc have other hosts)", web.Ties, want)
	}
}

// Traefik builds separate TLS and non-TLS handlers; child routers sit in their parent's.
func checkWebsecureRouterOrders(t *testing.T, plain, tls routerOrderJSON) {
	t.Helper()
	if !slices.Equal(tls.Routers, []string{"router:twinpines-admin@file"}) {
		t.Errorf("websecure TLS order = %v, want only twinpines-admin@file", tls.Routers)
	}
	if slices.Contains(plain.Routers, "router:timeline-1955@file") || !slices.Contains(plain.Routers, "router:twinpines-admin-plain@file") {
		t.Errorf("websecure order = %v, want twinpines-admin-plain@file and no child router", plain.Routers)
	}
}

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

func checkChainMembersQualified(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		chain, _ := lo.Find(g.Middlewares, func(m middlewareJSON) bool { return m.Name == "strip-chain@file" })
		if want := []string{"strip@file", "add-prefix@file"}; !slices.Equal(chain.Chain, want) {
			t.Errorf("strip-chain = %+v, want members %v", chain, want)
		}
	}
}

func checkServices(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		for id, servers := range map[string][]string{
			"service:delorean@file":   {"http://127.0.0.1:9"},
			"service:hoverboard@file": {"http://127.0.0.1:9"}, // credentials stripped
		} {
			if got := node(t, g, id).Servers; !slices.Equal(got, servers) {
				t.Errorf("%s servers = %v, want %v", id, got, servers)
			}
		}
	}
}

func checkPlaceholder(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		marked := lo.FilterMap(g.Nodes, func(n nodeJSON, _ int) (string, bool) { return n.ID, n.Placeholder })
		if want := []string{"service:noop@internal"}; !slices.Equal(marked, want) {
			t.Errorf("placeholders = %v, want %v", marked, want)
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

// startTraefik starts Traefik with dynamic.yaml and waits until its file
// provider has loaded our routers (the API answers before that).
func startTraefik(t *testing.T) string {
	t.Helper()
	compose := startCompose(t)
	url := "http://" + compose("port", "traefik", "8080")
	waitForRouters(t, url)
	return url
}

// Traefik's Docker provider adds a default service for a container that
// defines none; it goes unused when the container's router names another.
func TestDocker_UnusedDefaultServiceIsExplained(t *testing.T) {
	project := fmt.Sprintf("trg-e2e-docker-%d", os.Getpid())
	compose := startStack(t, project, "compose.docker.yaml")
	traefikURL := "http://" + compose("port", "traefik", "8080")
	name := "traefik-" + project + "@docker"
	waitFor(t, "Traefik to read the container's labels", func() bool {
		var services []struct{ Name string }
		return tryGetJSON(t.Context(), traefikURL+"/api/http/services", &services) == nil &&
			slices.ContainsFunc(services, func(s struct{ Name string }) bool { return s.Name == name })
	})

	var routingGraph graphJSON
	getJSON(t, startApp(t, traefikURL)+"/api/graph", &routingGraph)

	finding, _ := lo.Find(routingGraph.Findings, func(f findingJSON) bool { return f.Node == "service:"+name })
	if finding.Check != "unused-service" || !strings.Contains(finding.Detail, "Docker provider creates a default service") {
		t.Errorf("finding = %+v, want the service unused and explained; all: %+v", finding, routingGraph.Findings)
	}
}

// startCompose brings up the compose stack (plus the services of profiles) and
// returns a function running further compose commands against it.
func startCompose(t *testing.T, profiles ...string) func(args ...string) string {
	t.Helper()
	// Unique per run, so parallel runs on one Docker host don't share a stack.
	return startStack(t, fmt.Sprintf("trg-e2e-%d", os.Getpid()), "compose.yaml", profiles...)
}

// startStack is startCompose for the stack of file, as project.
func startStack(t *testing.T, project, file string, profiles ...string) func(args ...string) string {
	t.Helper()
	compose := func(args ...string) string {
		t.Helper()
		out, err := composeCommand(t.Context(), project, file, profiles, args...).CombinedOutput()
		if err != nil {
			t.Fatalf("docker compose %s: %v\n%s", strings.Join(args, " "), err, out)
		}
		return strings.TrimSpace(string(out))
	}
	t.Cleanup(func() {
		// t.Context() is already cancelled when cleanups run.
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		defer cancel()
		if out, err := composeCommand(ctx, project, file, profiles, "down", "--volumes", "--remove-orphans").CombinedOutput(); err != nil {
			t.Logf("docker compose down: %v\n%s", err, out)
		}
	})
	compose("up", "-d", "--quiet-pull", "--build")
	return compose
}

func waitForRouters(t *testing.T, traefikURL string) {
	t.Helper()
	waitFor(t, "Traefik to load dynamic.yaml", func() bool {
		var routers []struct{ Name string }
		return tryGetJSON(t.Context(), traefikURL+"/api/http/routers", &routers) == nil &&
			slices.ContainsFunc(routers, func(r struct{ Name string }) bool { return r.Name == "hell@file" })
	})
}

func composeCommand(ctx context.Context, project, file string, profiles []string, args ...string) *exec.Cmd {
	profileArgs := lo.FlatMap(profiles, func(p string, _ int) []string { return []string{"--profile", p} })
	return exec.CommandContext(ctx, "docker", slices.Concat([]string{"compose", "-p", project, "-f", file}, profileArgs, args)...)
}

// startApp builds the binary with coverage, runs it against traefikURL and
// stops it with SIGTERM, so a clean shutdown (and coverage output) is exercised.
func startApp(t *testing.T, traefikURL string) string {
	t.Helper()
	binary := filepath.Join(t.TempDir(), "app")
	build := exec.CommandContext(t.Context(), "go", "build", "-cover", "-o", binary, "../cmd/graefik")
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("go build: %v\n%s", err, out)
	}

	addr := freeAddr(t)
	var logs bytes.Buffer
	// Not tied to t.Context(): the cleanup stops it with SIGTERM to exercise shutdown.
	app := exec.CommandContext(context.Background(), binary)
	app.Env = append(os.Environ(), "GRAEFIK_TRAEFIK_API_URL="+traefikURL, "GRAEFIK_LISTEN_ADDR="+addr,
		"GRAEFIK_PUBLIC_ENTRYPOINTS=web,open")
	app.Stdout, app.Stderr = &logs, &logs
	if err := app.Start(); err != nil {
		t.Fatalf("start app: %v", err)
	}
	t.Cleanup(func() {
		_ = app.Process.Signal(syscall.SIGTERM)
		if err := app.Wait(); err != nil {
			t.Errorf("app did not shut down cleanly: %v\n%s", err, logs.String())
		}
		if t.Failed() {
			t.Logf("app log:\n%s", logs.String())
		}
	})

	url := "http://" + addr
	waitForApp(t, url)
	return url
}

func waitForApp(t *testing.T, appURL string) {
	t.Helper()
	waitFor(t, "the app to serve /api/graph", func() bool {
		return tryGetJSON(t.Context(), appURL+"/api/graph", &graphJSON{}) == nil
	})
}

func freeAddr(t *testing.T) string {
	t.Helper()
	l, err := new(net.ListenConfig).Listen(t.Context(), "tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("find free port: %v", err)
	}
	defer func() { _ = l.Close() }()
	return l.Addr().String()
}

func waitFor(t *testing.T, what string, ready func() bool) {
	t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	for !ready() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(200 * time.Millisecond)
	}
}

func getJSON(t *testing.T, url string, v any) {
	t.Helper()
	if err := tryGetJSON(t.Context(), url, v); err != nil {
		t.Fatalf("GET %s: %v", url, err)
	}
}

func getBody(t *testing.T, url string) string {
	t.Helper()
	resp, err := get(t.Context(), url, "")
	if err != nil {
		t.Fatalf("GET %s: %v", url, err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read %s: %v", url, err)
	}
	return string(body)
}

func tryGetJSON(ctx context.Context, url string, v any) error {
	resp, err := get(ctx, url, "")
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("status %d", resp.StatusCode)
	}
	return json.NewDecoder(resp.Body).Decode(v)
}

// getStatusAndHeader returns status and header of the response to GET url,
// for checks that ignore the body. host as in get.
func getStatusAndHeader(t *testing.T, url, host string) (int, http.Header) {
	t.Helper()
	resp, err := get(t.Context(), url, host)
	if err != nil {
		t.Fatalf("GET %s: %v", url, err)
	}
	_ = resp.Body.Close()
	return resp.StatusCode, resp.Header
}

// get sends GET url with host as Host header ("" keeps the URL's host, as in
// net/http) and gives up after 5 s, including reading the body.
func get(ctx context.Context, url, host string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Host = host
	return (&http.Client{Timeout: 5 * time.Second}).Do(req)
}

func node(t *testing.T, g graphJSON, id string) nodeJSON {
	t.Helper()
	i := slices.IndexFunc(g.Nodes, func(n nodeJSON) bool { return n.ID == id })
	if i < 0 {
		t.Fatalf("node %s missing", id)
	}
	return g.Nodes[i]
}

func routerOrder(t *testing.T, g graphJSON, entryPoint string, tls bool) routerOrderJSON {
	t.Helper()
	i := slices.IndexFunc(g.RouterOrders, func(o routerOrderJSON) bool { return o.EntryPoint == "entrypoint:"+entryPoint && o.TLS == tls })
	if i < 0 {
		t.Fatalf("router order of %s (TLS %v) missing in %+v", entryPoint, tls, g.RouterOrders)
	}
	return g.RouterOrders[i]
}

func hasEdge(g graphJSON, from, to string) bool {
	return slices.ContainsFunc(g.Edges, func(e edgeJSON) bool { return e.From == from && e.To == to })
}

// traceJSON mirrors GET /api/trace.
type traceJSON struct {
	Hops []hopJSON `json:"hops"`
}

type hopJSON struct {
	EntryPoint     string           `json:"entryPoint"`
	Outcome        string           `json:"outcome"`
	PrecedenceOver []string         `json:"precedenceOver"`
	Routers        []routerStepJSON `json:"routers"`
}

type routerStepJSON struct {
	Router string `json:"router"`
}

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
