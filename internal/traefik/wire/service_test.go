package wire_test

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

// A server URL may carry credentials (http://user:password@host); they are
// stripped, and a URL too broken to strip them from, or without "//" so that
// they hide in its opaque part, is left out.
func TestServices_ReturnsServerURLsWithoutCredentials(t *testing.T) {
	got := decodeList(t, "services", `[
		{"name": "app@docker", "provider": "docker", "type": "loadbalancer", "status": "enabled",
		 "loadBalancer": {"servers": [
			{"url": "http://10.0.0.5:8080"},
			{"url": "https://user:SECRET-PASSWORD@10.0.0.6/base"},
			{"url": "http://user:SECRET-BROKEN@[::1"},
			{"url": "user:SECRET-OPAQUE@backend:8080"},
			{"url": "http:user:SECRET-NO-SLASHES@backend"}
		 ]},
		 "serverStatus": {"http://10.0.0.5:8080": "UP"}, "usedBy": ["a@docker"]},
		{"name": "canary@file", "provider": "file", "type": "weighted", "status": "warning",
		 "weighted": {"services": [{"name": "app@docker", "weight": 1}]}},
		{"name": "noop@internal", "provider": "internal", "status": "enabled"}
	]`).Services

	want := []graph.Service{
		{Name: "app@docker", Servers: []string{"http://10.0.0.5:8080", "https://10.0.0.6/base"}, Status: graph.StatusEnabled},
		{Name: "canary@file", Status: graph.StatusWarning},
		{Name: "noop@internal", Status: graph.StatusEnabled},
	}
	if !slices.EqualFunc(got, want, servicesEqual) {
		t.Errorf("services = %+v, want %+v", got, want)
	}
	if dump := fmt.Sprintf("%#v", got); strings.Contains(dump, "SECRET") {
		t.Errorf("services leak a secret: %s", dump)
	}
}

func servicesEqual(a, b graph.Service) bool {
	return a.Name == b.Name && a.Status == b.Status && slices.Equal(a.Servers, b.Servers)
}
