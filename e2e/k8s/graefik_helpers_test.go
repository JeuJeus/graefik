//go:build e2e_k8s

package k8s_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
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
)

// The public JSON contract of graefik's API; the tests treat the app as a
// black box, as e2e/e2e_test.go does.
type graphJSON struct {
	Nodes       []nodeJSON       `json:"nodes"`
	Edges       []edgeJSON       `json:"edges"`
	Middlewares []middlewareJSON `json:"middlewares"`
	Findings    []findingJSON    `json:"findings"`
}

type nodeJSON struct {
	ID          string   `json:"id"`
	Middlewares []string `json:"middlewares"`
	Status      string   `json:"status"`
	TLS         bool     `json:"tls"`
	Errors      []string `json:"errors"`
	Servers     []string `json:"servers"`
}

type edgeJSON struct {
	From string `json:"from"`
	To   string `json:"to"`
}

type middlewareJSON struct {
	Name string `json:"name"`
	Role string `json:"role"`
}

type findingJSON struct {
	Check  string `json:"check"`
	Level  string `json:"level"`
	Router string `json:"router"`
}

type traceJSON struct {
	Hops []struct {
		Outcome        string   `json:"outcome"`
		PrecedenceOver []string `json:"precedenceOver"`
		Routers        []struct {
			Router string `json:"router"`
		} `json:"routers"`
	} `json:"hops"`
}

// startGraefik builds the binary, runs it against Traefik's API and stops it
// with SIGTERM when the test ends. It returns graefik's URL.
func startGraefik(t *testing.T, traefikURL string) string {
	t.Helper()
	binary := filepath.Join(t.TempDir(), "graefik")
	build := exec.CommandContext(t.Context(), "go", "build", "-o", binary, "../../cmd/graefik")
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("go build: %v\n%s", err, out)
	}
	listener, err := (&net.ListenConfig{}).Listen(t.Context(), "tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := listener.Addr().String()
	if err := listener.Close(); err != nil {
		t.Fatal(err)
	}
	var logs bytes.Buffer
	// Not tied to t.Context(): the cleanup stops it with SIGTERM.
	app := exec.CommandContext(context.WithoutCancel(t.Context()), binary)
	app.Env = append(os.Environ(), "GRAEFIK_TRAEFIK_API_URL="+traefikURL, "GRAEFIK_LISTEN_ADDR="+addr,
		"GRAEFIK_PUBLIC_ENTRYPOINTS=web")
	app.Stdout, app.Stderr = &logs, &logs
	if err := app.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = app.Process.Signal(syscall.SIGTERM)
		if err := app.Wait(); err != nil {
			t.Errorf("graefik did not shut down cleanly: %v\n%s", err, logs.String())
		}
	})
	appURL := "http://" + addr
	eventually(t, "graefik serving /api/graph", func(ctx context.Context) (struct{}, bool) {
		return struct{}{}, getJSON(ctx, appURL+"/api/graph", &graphJSON{}) == nil
	})
	return appURL
}

func getJSON(ctx context.Context, url string, into any) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, http.NoBody)
	if err != nil {
		return err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("status %d", response.StatusCode)
	}
	return json.NewDecoder(response.Body).Decode(into)
}

func graph(t *testing.T, appURL string) graphJSON {
	t.Helper()
	var routingGraph graphJSON
	if err := getJSON(t.Context(), appURL+"/api/graph", &routingGraph); err != nil {
		t.Fatal(err)
	}
	return routingGraph
}

func trace(t *testing.T, appURL, entryPoint, tracedURL string) traceJSON {
	t.Helper()
	var traced traceJSON
	if err := getJSON(t.Context(), appURL+"/api/trace?entrypoint="+entryPoint+"&url="+url.QueryEscape(tracedURL), &traced); err != nil {
		t.Fatal(err)
	}
	return traced
}

// nodeWithPrefix finds a node by the start of its ID: the CRD provider ends
// names with a hash of the route.
func nodeWithPrefix(t *testing.T, routingGraph graphJSON, prefix string) nodeJSON {
	t.Helper()
	i := slices.IndexFunc(routingGraph.Nodes, func(n nodeJSON) bool { return strings.HasPrefix(n.ID, prefix) })
	if i < 0 {
		t.Fatalf("no node starts with %s", prefix)
	}
	return routingGraph.Nodes[i]
}

func hasEdge(routingGraph graphJSON, from, to string) bool {
	return slices.ContainsFunc(routingGraph.Edges, func(e edgeJSON) bool { return e.From == from && e.To == to })
}
