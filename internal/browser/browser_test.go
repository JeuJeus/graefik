package browser_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/browser"
)

const snapshot = `{
	"routers": [{"name": "app@file", "provider": "file", "using": ["web"], "service": "app", "rule": "Host(` + "`app.example`" + `)", "status": "enabled"}],
	"entrypoints": [{"name": "web", "address": ":80"}],
	"middlewares": [],
	"services": [{"name": "app@file", "status": "enabled", "loadBalancer": {"servers": [{"url": "http://10.0.0.5:8080"}]}}]
}`

func TestGraph_Snapshot_AnswersWithTheGraphJSON(t *testing.T) {
	answer := browser.Graph(snapshot)

	var graph struct{ Nodes []struct{ ID string } }
	if err := json.Unmarshal([]byte(answer.Body), &graph); err != nil {
		t.Fatalf("body = %q: %v", answer.Body, err)
	}
	if answer.Status != http.StatusOK || len(graph.Nodes) != 3 {
		t.Errorf("status = %d, nodes = %v, want 200 and the entrypoint, router and service", answer.Status, graph.Nodes)
	}
}

func TestGraph_NotASnapshot_IsRefusedWithoutEchoingTheInput(t *testing.T) {
	answer := browser.Graph(`{"routers": "leaky-secret"`)

	if answer.Status != http.StatusBadRequest || answer.Body != "invalid snapshot\n" {
		t.Errorf("answer = %+v, want 400 and a fixed message", answer)
	}
}

func TestGraph_SnapshotAboveTheLimit_IsRefused(t *testing.T) {
	answer := browser.Graph(strings.Repeat(" ", 16<<20) + "{}")

	if answer.Status != http.StatusRequestEntityTooLarge || answer.Body != "snapshot too large\n" {
		t.Errorf("answer = %+v, want 413 and a fixed message", answer)
	}
}

func TestTrace_URLOfARoutedHost_AnswersWithTheHopsToItsService(t *testing.T) {
	answer := browser.Trace(snapshot, "web", "http://app.example/")

	var trace struct {
		Hops []struct{ Outcome, Service string }
	}
	if err := json.Unmarshal([]byte(answer.Body), &trace); err != nil {
		t.Fatalf("body = %q: %v", answer.Body, err)
	}
	if answer.Status != http.StatusOK || len(trace.Hops) != 1 || trace.Hops[0].Service != "service:app@file" {
		t.Errorf("status = %d, hops = %+v, want 200 and one hop to service:app@file", answer.Status, trace.Hops)
	}
}

func TestTrace_BadInput_IsRefusedWithAFixedMessage(t *testing.T) {
	longURL := "http://app.example/" + strings.Repeat("a", 2048)
	tests := map[string]struct {
		snapshot, entryPoint, url, want string
	}{
		"unknown entrypoint": {snapshot, "webb", "http://app.example/", "unknown entrypoint\n"},
		"invalid URL":        {snapshot, "web", "ftp://app.example/", "invalid URL\n"},
		"URL too long":       {snapshot, "web", longURL, "URL too long\n"},
		"invalid snapshot":   {"{", "web", "http://app.example/", "invalid snapshot\n"},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			answer := browser.Trace(tt.snapshot, tt.entryPoint, tt.url)

			if answer.Status != http.StatusBadRequest || answer.Body != tt.want {
				t.Errorf("answer = %+v, want 400 %q", answer, tt.want)
			}
		})
	}
}
