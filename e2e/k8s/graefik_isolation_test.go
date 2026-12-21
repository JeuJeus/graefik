//go:build e2e_k8s

package k8s_test

import (
	"context"
	"encoding/json"
	"os/exec"
	"strings"
	"testing"
)

// checkOtherPodsCannotConnect sends real requests from another pod, Traefik's.
// It then deletes the policy and repeats them: only their success shows that the
// policy was what stopped them. Run it last, since the policy stays deleted.
func checkOtherPodsCannotConnect(cluster cluster) func(*testing.T) {
	return func(t *testing.T) {
		podIP := cluster.kubectl(t, "--namespace", "graefik", "get", "pod", "--selector", "app=graefik", "-o", "jsonpath={.items[0].status.podIP}")
		graphURLs := map[string]string{
			"the Service":  "http://graefik.graefik.svc:9000/api/graph",
			"the pod's IP": "http://" + podIP + ":9000/api/graph",
		}

		for target, graphURL := range graphURLs {
			if out, err := cluster.requestFromTraefikPod(t.Context(), t, graphURL); err == nil || !strings.Contains(out, "timed out") {
				t.Errorf("request to %s from another pod: error %v, output %.200q, want a timeout", target, err, out)
			}
		}

		cluster.kubectl(t, "--namespace", "graefik", "delete", "networkpolicy", "graefik")
		for target, graphURL := range graphURLs {
			eventually(t, "another pod reading the graph through "+target+" without the policy", func(ctx context.Context) (struct{}, bool) {
				out, err := cluster.requestFromTraefikPod(ctx, t, graphURL)
				return struct{}{}, err == nil && json.Valid([]byte(out))
			})
		}
	}
}

// requestFromTraefikPod names localhost as the host, as a client that wants past
// the host allowlist would. It returns what wget printed.
func (c cluster) requestFromTraefikPod(ctx context.Context, t *testing.T, url string) (string, error) {
	t.Helper()
	out, err := exec.CommandContext(ctx, c.kubectlPath, "--kubeconfig", c.kubeconfig, "--namespace", "edge",
		"exec", "deployment/traefik", "--", "wget", "-q", "-T", "5", "-O", "-", "--header", "Host: localhost", url).CombinedOutput()
	return string(out), err
}
