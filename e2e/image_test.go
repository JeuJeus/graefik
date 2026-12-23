//go:build e2e

package e2e_test

import (
	"bytes"
	"net/http"
	"os"
	"os/exec"
	"slices"
	"strings"
	"testing"

	"github.com/samber/lo"
)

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
