//go:build e2e_k8s

package k8s_test

import (
	"context"
	"encoding/json"
	"slices"
	"testing"
)

// What the repository ships for Kubernetes users, applied as it is.
const graefikManifest = "../../deploy/kubernetes/graefik.yaml"

// The image of the working tree, loaded into the node: nothing is pulled.
const graefikTestImage = "graefik:e2e"

// deployGraefik builds the image, loads it into the cluster, applies the
// shipped manifest with that image and waits until the pod is ready.
func (c cluster) deployGraefik(t *testing.T) {
	t.Helper()
	ctx := t.Context()
	run(ctx, t, "docker", "build", "--tag", graefikTestImage, "../..")
	run(ctx, t, toolPath(t, "kind"), "load", "docker-image", graefikTestImage, "--name", c.name)
	c.apply(t, graefikManifest)
	c.kubectl(t, "--namespace", "graefik", "set", "image", "deployment/graefik", "graefik="+graefikTestImage)
	t.Cleanup(func() {
		if t.Failed() {
			t.Logf("graefik's log:\n%s", run(context.WithoutCancel(ctx), t, c.kubectlPath, "--kubeconfig", c.kubeconfig, "--namespace", "graefik", "logs", "deployment/graefik", "--tail=15"))
		}
	})
	c.kubectl(t, "--namespace", "graefik", "rollout", "status", "deployment/graefik", "--timeout=180s")
}

// testGraefikInCluster checks the deployment next to the Traefik of the
// cluster, reached from outside only through kubectl port-forward.
func testGraefikInCluster(t *testing.T, cluster cluster, traefikGraph graphJSON) {
	cluster.deployGraefik(t)
	appURL := "http://127.0.0.1:" + cluster.portForward(t, "graefik", "svc/graefik", 9000)

	t.Run("the graph it serves is the one it draws from outside the cluster", checkServedGraph(appURL, traefikGraph))
	t.Run("the pod runs hardened, without a service account token", checkHardenedPod(cluster))
	t.Run("a NetworkPolicy lets it out to Traefik's API and DNS only", checkNetworkPolicy(cluster))
	t.Run("its Service is reachable inside the cluster only", checkClusterIPService(cluster))
}

func checkServedGraph(appURL string, traefikGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		inCluster := eventually(t, "graefik in the cluster serving the graph", func(ctx context.Context) (graphJSON, bool) {
			var served graphJSON
			return served, getJSON(ctx, appURL+"/api/graph", &served) == nil && len(served.Nodes) == len(traefikGraph.Nodes)
		})

		if len(inCluster.Edges) != len(traefikGraph.Edges) {
			t.Errorf("edges in the cluster = %d, want %d", len(inCluster.Edges), len(traefikGraph.Edges))
		}
	}
}

func checkHardenedPod(cluster cluster) func(*testing.T) {
	return func(t *testing.T) {
		pod := cluster.graefikPod(t)

		container := pod.Spec.Containers[0]
		securityContext := container.SecurityContext
		if !securityContext.RunAsNonRoot || !securityContext.ReadOnlyRootFilesystem || securityContext.AllowPrivilegeEscalation {
			t.Errorf("securityContext = %+v, want non-root, read-only root filesystem, no privilege escalation", securityContext)
		}
		if !slices.Equal(securityContext.Capabilities.Drop, []string{"ALL"}) {
			t.Errorf("dropped capabilities = %v, want [ALL]", securityContext.Capabilities.Drop)
		}
		if len(pod.Spec.Volumes) != 0 || pod.Spec.AutomountServiceAccountToken {
			t.Errorf("volumes = %v, automount = %v, want no token mounted", pod.Spec.Volumes, pod.Spec.AutomountServiceAccountToken)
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

		if want := `["Egress"] 8080 53 53`; got != want {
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
