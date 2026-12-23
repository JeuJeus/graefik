//go:build e2e

package e2e_test

import (
	"bytes"
	"context"
	"fmt"
	"net"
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

// startTraefik starts Traefik with dynamic.yaml and waits until its file
// provider has loaded our routers (the API answers before that).
func startTraefik(t *testing.T) string {
	t.Helper()
	compose := startCompose(t)
	url := "http://" + compose("port", "traefik", "8080")
	waitForRouters(t, url)
	return url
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
