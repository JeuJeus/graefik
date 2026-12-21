//go:build e2e_k8s

package k8s_test

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os/exec"
	"regexp"
	"slices"
	"testing"
	"time"

	"github.com/samber/lo"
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
	c.kubectl(t, "apply", "--server-side", "--filename", toolPath(t, "gateway-api-standard-install.yaml"))
	c.apply(t, "testdata/traefik.yaml")
	t.Cleanup(func() {
		if t.Failed() {
			t.Logf("Traefik's log:\n%s", run(context.WithoutCancel(t.Context()), t, c.kubectlPath, "--kubeconfig", c.kubeconfig, "--namespace", "edge", "logs", "deployment/traefik", "--tail=15"))
		}
	})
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
	scanner := bufio.NewScanner(stdout)
	for scanner.Scan() {
		if match := forwardedPort.FindStringSubmatch(scanner.Text()); match != nil {
			// kubectl logs every connection it proxies: a pipe nobody reads fills up and stops it.
			go func() { _, _ = io.Copy(io.Discard, stdout) }()
			return match[1]
		}
	}
	t.Fatalf("kubectl port-forward %s printed no local port", target)
	return ""
}

type rawRouter struct {
	Name        string    `json:"name"`
	Service     string    `json:"service"`
	EntryPoints []string  `json:"entryPoints"`
	ParentRefs  []string  `json:"parentRefs"`
	TLS         *struct{} `json:"tls"`
	Middlewares []string  `json:"middlewares"`
	Status      string    `json:"status"`
	Error       []string  `json:"error"`
}

type rawMiddleware struct {
	Name string `json:"name"`
	Type string `json:"type"`
}

type rawService struct {
	Name   string   `json:"name"`
	UsedBy []string `json:"usedBy"`
}

func service(t *testing.T, traefikURL, name string) rawService {
	t.Helper()
	exact := regexp.MustCompile("^" + regexp.QuoteMeta(name) + "$")
	return eventually(t, name, func(ctx context.Context) (rawService, bool) {
		return find(getList[rawService](ctx, t, traefikURL+"/api/http/services"), exact, func(s rawService) string { return s.Name })
	})
}

// router waits until Traefik reports a router whose name matches; Traefik
// needs a moment to read what the cluster holds.
func router(t *testing.T, traefikURL string, name *regexp.Regexp) rawRouter {
	t.Helper()
	return eventually(t, name.String(), func(ctx context.Context) (rawRouter, bool) {
		return find(getList[rawRouter](ctx, t, traefikURL+"/api/http/routers"), name, func(r rawRouter) string { return r.Name })
	})
}

// waitForRouters waits until Traefik reports a router for every name, against
// one deadline, and then says which are missing and what it does report.
func waitForRouters(t *testing.T, traefikURL string, names ...*regexp.Regexp) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancel()
	var reported []string
	for {
		reported = lo.Map(getList[rawRouter](ctx, t, traefikURL+"/api/http/routers"), func(r rawRouter, _ int) string { return r.Name })
		missing := lo.Filter(names, func(name *regexp.Regexp, _ int) bool {
			return !slices.ContainsFunc(reported, name.MatchString)
		})
		if len(missing) == 0 {
			return
		}
		select {
		case <-ctx.Done():
			t.Fatalf("Traefik's API has no router matching %v; it reports %v", missing, reported)
		case <-time.After(time.Second):
		}
	}
}

func middleware(t *testing.T, traefikURL, name string) rawMiddleware {
	t.Helper()
	exact := regexp.MustCompile("^" + regexp.QuoteMeta(name) + "$")
	return eventually(t, name, func(ctx context.Context) (rawMiddleware, bool) {
		return find(getList[rawMiddleware](ctx, t, traefikURL+"/api/http/middlewares"), exact, func(m rawMiddleware) string { return m.Name })
	})
}

func find[T any](items []T, name *regexp.Regexp, nameOf func(T) string) (T, bool) {
	for _, item := range items {
		if name.MatchString(nameOf(item)) {
			return item, true
		}
	}
	var none T
	return none, false
}

func eventually[T any](t *testing.T, what string, try func(context.Context) (T, bool)) T {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancel()
	for {
		if found, ok := try(ctx); ok {
			return found
		}
		select {
		case <-ctx.Done():
			t.Fatalf("timed out waiting for %s", what)
		case <-time.After(time.Second):
		}
	}
}

// getList is nil when Traefik cannot be reached yet (the port-forward may
// still be settling): the caller retries.
func getList[T any](ctx context.Context, t *testing.T, url string) []T {
	t.Helper()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, http.NoBody)
	if err != nil {
		t.Fatal(err)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil
	}
	defer func() { _ = response.Body.Close() }()
	var items []T
	if err := json.NewDecoder(response.Body).Decode(&items); err != nil {
		return nil
	}
	return items
}
