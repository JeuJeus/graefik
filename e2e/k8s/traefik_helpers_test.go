//go:build e2e_k8s

package k8s_test

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os/exec"
	"regexp"
	"testing"
	"time"
)

var forwardedPort = regexp.MustCompile(`127\.0\.0\.1:(\d+) ->`)

func (c cluster) apply(t *testing.T, manifest string) {
	t.Helper()
	c.kubectl(t, "apply", "--filename", manifest)
}

// crdDefinition is installed by scripts/install-k8s-tools.sh, pinned to the
// Traefik version of the Compose e2e, and is not kept in the repository.
func crdDefinition(t *testing.T) string {
	t.Helper()
	return toolPath(t, "traefik-crd-definition.yml")
}

// startTraefik installs Traefik's CRDs and Traefik itself, waits until it is
// ready and returns the URL of its API, reached through kubectl port-forward.
func (c cluster) startTraefik(t *testing.T) string {
	t.Helper()
	c.kubectl(t, "apply", "--server-side", "--filename", crdDefinition(t))
	c.apply(t, "testdata/traefik.yaml")
	c.kubectl(t, "--namespace", "edge", "rollout", "status", "deployment/traefik", "--timeout=180s")
	return "http://127.0.0.1:" + c.portForward(t, "edge", "svc/traefik", 8080)
}

// portForward stays up until the test ends and returns the local port.
func (c cluster) portForward(t *testing.T, namespace, target string, port int) string {
	t.Helper()
	forward := exec.CommandContext(t.Context(), toolPath(t, "kubectl"), "--kubeconfig", c.kubeconfig,
		"--namespace", namespace, "port-forward", target, fmt.Sprintf(":%d", port))
	stdout, err := forward.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := forward.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = forward.Wait() })
	for scanner := bufio.NewScanner(stdout); scanner.Scan(); {
		if match := forwardedPort.FindStringSubmatch(scanner.Text()); match != nil {
			return match[1]
		}
	}
	t.Fatalf("kubectl port-forward %s printed no local port", target)
	return ""
}

type rawRouter struct {
	Name    string `json:"name"`
	Service string `json:"service"`
}

// routers waits until Traefik reports a router whose name matches, then
// returns it; Traefik needs a moment to read what the cluster holds.
func routers(t *testing.T, traefikURL string, name *regexp.Regexp) rawRouter {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancel()
	for {
		for _, router := range getRouters(ctx, t, traefikURL) {
			if name.MatchString(router.Name) {
				return router
			}
		}
		select {
		case <-ctx.Done():
			t.Fatalf("no router matching %s in Traefik's API", name)
		case <-time.After(time.Second):
		}
	}
}

func getRouters(ctx context.Context, t *testing.T, traefikURL string) []rawRouter {
	t.Helper()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, traefikURL+"/api/http/routers", http.NoBody)
	if err != nil {
		t.Fatal(err)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil // the port-forward may still be settling; the caller retries
	}
	defer func() { _ = response.Body.Close() }()
	var routers []rawRouter
	if err := json.NewDecoder(response.Body).Decode(&routers); err != nil {
		return nil
	}
	return routers
}
