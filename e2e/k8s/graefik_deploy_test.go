//go:build e2e_k8s

package k8s_test

import (
	"context"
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

	t.Run("the graph it serves is the one it draws from outside the cluster", func(t *testing.T) {
		inCluster := eventually(t, "graefik in the cluster serving the graph", func(ctx context.Context) (graphJSON, bool) {
			var served graphJSON
			return served, getJSON(ctx, appURL+"/api/graph", &served) == nil && len(served.Nodes) == len(traefikGraph.Nodes)
		})

		if len(inCluster.Edges) != len(traefikGraph.Edges) {
			t.Errorf("edges in the cluster = %d, want %d", len(inCluster.Edges), len(traefikGraph.Edges))
		}
	})
}
