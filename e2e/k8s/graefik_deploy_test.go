//go:build e2e_k8s

package k8s_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/samber/lo"
)

// What the repository ships for Kubernetes users, applied as it is.
const graefikManifest = "../../deploy/kubernetes/graefik.yaml"

// The image of the working tree, loaded into the node: nothing is pulled.
const graefikTestImage = "graefik:e2e"

// releasedImage is what the shipped manifest runs.
const releasedImage = "ghcr.io/jeujeus/graefik:latest"

// deployGraefik builds the image, loads it into the cluster, applies the
// shipped manifest with that image and waits until the pod is ready.
func (c cluster) deployGraefik(t *testing.T) {
	t.Helper()
	ctx := t.Context()
	run(ctx, t, "docker", "build", "--tag", graefikTestImage, "../..")
	run(ctx, t, toolPath(t, "kind"), "load", "docker-image", graefikTestImage, "--name", c.name)
	c.apply(t, manifestWithTestImage(t))
	t.Cleanup(func() {
		if t.Failed() {
			t.Logf("graefik's log:\n%s", run(context.WithoutCancel(ctx), t, c.kubectlPath, "--kubeconfig", c.kubeconfig, "--namespace", "graefik", "logs", "deployment/graefik", "--tail=15"))
		}
	})
	c.kubectl(t, "--namespace", "graefik", "rollout", "status", "deployment/graefik", "--timeout=180s")
}

// manifestWithTestImage writes the shipped manifest with the image of the
// working tree in place of the released one, so the pod is created once, with
// an image the node already holds.
func manifestWithTestImage(t *testing.T) string {
	t.Helper()
	shipped, err := os.ReadFile(graefikManifest)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(shipped), releasedImage) {
		t.Fatalf("%s does not use %s", graefikManifest, releasedImage)
	}
	directory, err := os.OpenRoot(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = directory.Close() }()
	replaced := strings.ReplaceAll(string(shipped), releasedImage, graefikTestImage)
	if err := directory.WriteFile("graefik.yaml", []byte(replaced), 0o600); err != nil {
		t.Fatal(err)
	}
	return filepath.Join(directory.Name(), "graefik.yaml")
}

// testGraefikInCluster checks the deployment next to the Traefik of the
// cluster, reached from outside only through kubectl port-forward.
func testGraefikInCluster(t *testing.T, cluster cluster, traefikGraph graphJSON) {
	cluster.deployGraefik(t)
	t.Run("a pod created under the NetworkPolicy becomes ready", checkReadyUnderPolicy(cluster))
	appURL := "http://127.0.0.1:" + cluster.portForward(t, "graefik", "svc/graefik", 9000)

	t.Run("the graph it serves is the one it draws from outside the cluster", checkServedGraph(appURL, traefikGraph))
	t.Run("the container runs hardened, with resource limits", checkHardenedContainer(cluster))
	t.Run("the pod mounts no service account token", checkNoToken(cluster))
	t.Run("a NetworkPolicy lets it out to Traefik's API and DNS only", checkNetworkPolicy(cluster))
	t.Run("its Service is reachable inside the cluster only", checkClusterIPService(cluster))
	t.Run("other pods cannot connect to it", checkOtherPodsCannotConnect(cluster))
}

// checkReadyUnderPolicy replaces the pod: the manifest creates the first one
// before the policy, so that one could have become ready without it.
func checkReadyUnderPolicy(cluster cluster) func(*testing.T) {
	return func(t *testing.T) {
		cluster.kubectl(t, "--namespace", "graefik", "delete", "pod", "--selector", "app=graefik")
		cluster.kubectl(t, "--namespace", "graefik", "wait", "pod", "--selector", "app=graefik", "--for=condition=Ready", "--timeout=60s")
	}
}

func checkServedGraph(appURL string, traefikGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		inCluster := eventually(t, "graefik in the cluster serving the graph", func(ctx context.Context) (graphJSON, bool) {
			var served graphJSON
			return served, getJSON(ctx, appURL+"/api/graph", &served) == nil && len(served.Nodes) == len(traefikGraph.Nodes)
		})

		if got, want := nodeIDs(inCluster), nodeIDs(traefikGraph); !slices.Equal(got, want) {
			t.Errorf("nodes in the cluster = %v, want %v", got, want)
		}
		if got, want := edgePairs(inCluster), edgePairs(traefikGraph); !slices.Equal(got, want) {
			t.Errorf("edges in the cluster = %v, want %v", got, want)
		}
	}
}

func nodeIDs(routingGraph graphJSON) []string {
	return slices.Sorted(slices.Values(lo.Map(routingGraph.Nodes, func(n nodeJSON, _ int) string { return n.ID })))
}

func edgePairs(routingGraph graphJSON) []string {
	return slices.Sorted(slices.Values(lo.Map(routingGraph.Edges, func(e edgeJSON, _ int) string { return e.From + " -> " + e.To })))
}

func checkNoToken(cluster cluster) func(*testing.T) {
	return func(t *testing.T) {
		pod := cluster.graefikPod(t)

		if len(pod.Spec.Volumes) != 0 || pod.Spec.AutomountServiceAccountToken {
			t.Errorf("volumes = %v, automount = %v, want no token mounted", pod.Spec.Volumes, pod.Spec.AutomountServiceAccountToken)
		}
	}
}

func checkHardenedContainer(cluster cluster) func(*testing.T) {
	return func(t *testing.T) {
		container := cluster.graefikPod(t).Spec.Containers[0]
		securityContext := container.SecurityContext
		if !securityContext.RunAsNonRoot || !securityContext.ReadOnlyRootFilesystem || securityContext.AllowPrivilegeEscalation {
			t.Errorf("securityContext = %+v, want non-root, read-only root filesystem, no privilege escalation", securityContext)
		}
		if securityContext.SeccompProfile.Type != "RuntimeDefault" {
			t.Errorf("seccomp profile = %q, want RuntimeDefault", securityContext.SeccompProfile.Type)
		}
		if !slices.Equal(securityContext.Capabilities.Drop, []string{"ALL"}) {
			t.Errorf("dropped capabilities = %v, want [ALL]", securityContext.Capabilities.Drop)
		}
		if len(container.Resources.Limits) == 0 {
			t.Error("the container has no resource limits")
		}
	}
}

func checkNetworkPolicy(cluster cluster) func(*testing.T) {
	return func(t *testing.T) {
		got := cluster.kubectl(t, "--namespace", "graefik", "get", "networkpolicy", "graefik", "-o",
			"jsonpath={.spec.policyTypes} {.spec.egress[*].ports[*].port}")

		if want := `["Ingress","Egress"] 8080 53 53`; got != want {
			t.Errorf("policy types and egress ports = %q, want %q", got, want)
		}
	}
}

func checkClusterIPService(cluster cluster) func(*testing.T) {
	return func(t *testing.T) {
		got := cluster.kubectl(t, "--namespace", "graefik", "get", "service", "graefik", "-o", "jsonpath={.spec.type}")

		if got != "ClusterIP" {
			t.Errorf("Service type = %q, want ClusterIP", got)
		}
	}
}

type graefikPodJSON struct {
	Spec struct {
		AutomountServiceAccountToken bool              `json:"automountServiceAccountToken"`
		Volumes                      []json.RawMessage `json:"volumes"`
		Containers                   []struct {
			Resources       struct{ Limits map[string]string } `json:"resources"`
			SecurityContext struct {
				RunAsNonRoot             bool `json:"runAsNonRoot"`
				ReadOnlyRootFilesystem   bool `json:"readOnlyRootFilesystem"`
				AllowPrivilegeEscalation bool `json:"allowPrivilegeEscalation"`
				Capabilities             struct{ Drop []string }
				SeccompProfile           struct{ Type string } `json:"seccompProfile"`
			} `json:"securityContext"`
		} `json:"containers"`
	} `json:"spec"`
}

func (c cluster) graefikPod(t *testing.T) graefikPodJSON {
	t.Helper()
	var pod graefikPodJSON
	out := c.kubectl(t, "--namespace", "graefik", "get", "pod", "--selector", "app=graefik", "-o", "jsonpath={.items[0]}")
	if err := json.Unmarshal([]byte(out), &pod); err != nil {
		t.Fatal(err)
	}
	return pod
}
