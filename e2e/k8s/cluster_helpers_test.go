//go:build e2e_k8s

package k8s_test

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// The node image is pinned by digest, as kind's release notes ask: a tag alone
// does not guarantee an image built for that kind release.
const nodeImage = "kindest/node:v1.37.0@sha256:a1ed56cfb0e7b93589bdf97c8cd566405a265939e3620fc4f5de89adff580ae5"

type cluster struct{ kubeconfig string }

// startCluster creates a throwaway kind cluster and deletes it when the test
// ends. It skips the test when kind or kubectl is not installed.
func startCluster(t *testing.T) cluster {
	t.Helper()
	kind := toolPath(t, "kind")
	toolPath(t, "kubectl")
	skipOnZFS(t)
	// Unique per run, so parallel runs on one Docker host don't share a cluster.
	name := fmt.Sprintf("trg-e2e-%d", os.Getpid())
	kubeconfig := filepath.Join(t.TempDir(), "kubeconfig")
	// t.Context is already canceled when cleanups run.
	t.Cleanup(func() {
		run(context.WithoutCancel(t.Context()), t, kind, "delete", "cluster", "--name", name, "--kubeconfig", kubeconfig)
	})
	run(t.Context(), t, kind, "create", "cluster", "--name", name, "--image", nodeImage, "--kubeconfig", kubeconfig, "--wait", "180s")
	return cluster{kubeconfig: kubeconfig}
}

// kind's nodes crash on Docker's zfs storage driver (kubelet cannot read the
// root filesystem; fixed upstream in cAdvisor, not yet released), so the test
// says so instead of failing after a minute.
func skipOnZFS(t *testing.T) {
	t.Helper()
	driver := strings.TrimSpace(run(t.Context(), t, "docker", "info", "--format", "{{.Driver}}"))
	if driver == "zfs" {
		t.Skip("kind does not start on Docker's zfs storage driver; CI runs this test")
	}
}

func (c cluster) kubectl(t *testing.T, args ...string) string {
	t.Helper()
	return run(t.Context(), t, toolPath(t, "kubectl"), append([]string{"--kubeconfig", c.kubeconfig}, args...)...)
}

// toolPath prefers the repository's bin/ (where the pinned tools are
// installed) over PATH, and skips the test when the tool is nowhere.
func toolPath(t *testing.T, tool string) string {
	t.Helper()
	if local, err := filepath.Abs(filepath.Join("..", "..", "bin", tool)); err == nil {
		if _, statErr := os.Stat(local); statErr == nil {
			return local
		}
	}
	found, err := exec.LookPath(tool)
	if err != nil {
		t.Skipf("%s is not installed; the Kubernetes e2e needs it", tool)
	}
	return found
}

func run(ctx context.Context, t *testing.T, name string, args ...string) string {
	t.Helper()
	out, err := exec.CommandContext(ctx, name, args...).CombinedOutput()
	if err != nil {
		t.Fatalf("%s %v: %v\n%s", filepath.Base(name), args, err, out)
	}
	return string(out)
}
