//go:build e2e_k8s

package k8s_test

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
)

// The node image is pinned by digest, as kind's release notes ask: a tag alone
// does not guarantee an image built for that kind release.
const nodeImage = "kindest/node:v1.37.0@sha256:a1ed56cfb0e7b93589bdf97c8cd566405a265939e3620fc4f5de89adff580ae5"

type cluster struct{ name, kubeconfig, kubectlPath string }

// startCluster creates a throwaway kind cluster and deletes it when the test
// ends. It skips the test when kind or kubectl is not installed.
func startCluster(t *testing.T) cluster {
	t.Helper()
	kind := toolPath(t, "kind")
	kubectl := toolPath(t, "kubectl")
	if vmSkipReason != "" {
		t.Skip(vmSkipReason)
	}
	// Unique per run, so parallel runs on one Docker host don't share a cluster.
	name := fmt.Sprintf("trg-e2e-%d", os.Getpid())
	kubeconfig := filepath.Join(t.TempDir(), "kubeconfig")
	// t.Context is already canceled when cleanups run.
	t.Cleanup(func() {
		run(context.WithoutCancel(t.Context()), t, kind, "delete", "cluster", "--name", name, "--kubeconfig", kubeconfig)
	})
	create := []string{"create", "cluster", "--name", name, "--image", nodeImage, "--kubeconfig", kubeconfig, "--wait", "180s"}
	run(t.Context(), t, kind, slices.Concat(create, kindConfigArgs(t))...)
	return cluster{name: name, kubeconfig: kubeconfig, kubectlPath: kubectl}
}

// kindConfigArgs publishes the API server on the port the VM forwards, when
// kind runs in one (see TestMain).
func kindConfigArgs(t *testing.T) []string {
	t.Helper()
	if apiServerPort == 0 {
		return nil
	}
	config := filepath.Join(t.TempDir(), "kind.yaml")
	content := fmt.Sprintf("kind: Cluster\napiVersion: kind.x-k8s.io/v1alpha4\nnetworking:\n  apiServerPort: %d\n", apiServerPort)
	if err := os.WriteFile(config, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return []string{"--config", config}
}

func (c cluster) kubectl(t *testing.T, args ...string) string {
	t.Helper()
	return run(t.Context(), t, c.kubectlPath, append([]string{"--kubeconfig", c.kubeconfig}, args...)...)
}

// toolPath prefers the repository's bin/ (where the pinned tools are
// installed) over PATH. A missing tool skips the test, except in CI, where a
// failed install step must not turn into a green run that tested nothing.
func toolPath(t *testing.T, tool string) string {
	t.Helper()
	if os.Getenv("CI") != "" {
		return resolveTool(tool, t.Fatalf)
	}
	return resolveTool(tool, t.Skipf)
}

// resolveTool calls onMissing, which ends the test, when the tool is nowhere.
func resolveTool(tool string, onMissing func(format string, args ...any)) string {
	local := filepath.Join("..", "..", "bin", tool)
	if _, err := os.Stat(local); err == nil {
		return local
	}
	found, err := exec.LookPath(tool)
	if err != nil {
		onMissing("%s is not installed; the Kubernetes e2e needs it", tool)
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
