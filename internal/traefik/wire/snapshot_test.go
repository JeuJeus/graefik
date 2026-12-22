package wire_test

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

const exampleSnapshot = `{
	"routers": [{"name": "app@file", "provider": "file", "using": ["web"], "service": "app", "rule": "Host(` + "`app.example`" + `)", "priority": 9223372036854775806, "status": "enabled"}],
	"entrypoints": [{"name": "web", "address": ":80"}],
	"middlewares": [{"name": "auth@file", "provider": "file", "type": "basicauth", "basicAuth": {"users": ["admin:hunter2-hash"]}}],
	"services": [{"name": "app@file", "status": "enabled", "loadBalancer": {"servers": [{"url": "http://user:secret@10.0.0.5:8080"}]}}]
}`

func TestDecodeSnapshot_FourLists_AreConvertedLikeTheLiveClientDoes(t *testing.T) {
	routing, err := wire.DecodeSnapshot(strings.NewReader(exampleSnapshot))
	if err != nil {
		t.Fatal(err)
	}

	router := routing.Routers[0]
	if router.Service != "app@file" || router.Priority != 9223372036854775806 {
		t.Errorf("router = %+v, want service qualified by its provider and the exact priority", router)
	}
	if routing.EntryPoints[0].Address != ":80" || routing.Middlewares[0].Type != "basicauth" {
		t.Errorf("entrypoints = %+v, middlewares = %+v", routing.EntryPoints, routing.Middlewares)
	}
	if got := routing.Services[0].Servers; len(got) != 1 || got[0] != "http://10.0.0.5:8080" {
		t.Errorf("servers = %v, want the URL without its credentials", got)
	}
}

// The server converts the lists it fetched as a pasted snapshot is converted.
func TestToRouting_FourLists_BecomeTheRoutingWithOneItemPerName(t *testing.T) {
	lists := wire.Snapshot{
		Routers:           []wire.Router{{Name: "app@file", Service: "old"}, {Name: "app@file", Provider: "file", Service: "app"}},
		EntryPoints:       []wire.EntryPoint{{Name: "web", Address: ":80"}},
		Middlewares:       []wire.Middleware{{Name: "auth@file", Type: "basicauth"}},
		Services:          []wire.Service{{Name: "app@file"}},
		PublicEntryPoints: []string{"web"},
	}

	routing := wire.ToRouting(lists)

	if len(routing.Routers) != 1 || routing.Routers[0].Service != "app@file" {
		t.Errorf("routers = %+v, want the newest copy with its service qualified", routing.Routers)
	}
	if len(routing.EntryPoints) != 1 || len(routing.Middlewares) != 1 || len(routing.Services) != 1 {
		t.Errorf("routing = %+v, want one entrypoint, middleware and service", routing)
	}
	if !slices.Equal(routing.PublicEntryPoints, []string{"web"}) {
		t.Errorf("PublicEntryPoints = %v, want [web]", routing.PublicEntryPoints)
	}
}

func TestDecodeSnapshot_InputAboveTheLimit_IsRefused(t *testing.T) {
	oversized := strings.NewReader(strings.Repeat(" ", wire.MaxSnapshotBytes) + "{}")

	_, err := wire.DecodeSnapshot(oversized)

	if !errors.Is(err, wire.ErrSnapshotTooLarge) {
		t.Errorf("error = %v, want ErrSnapshotTooLarge", err)
	}
}

func TestDecodeSnapshot_NotASnapshot_IsRefusedWithoutEchoingTheInput(t *testing.T) {
	for name, input := range map[string]string{
		"malformed":     `{"routers": [{"name": "leaky-secret"`,
		"trailing data": `{} {"name": "leaky-secret"}`,
		"wrong type":    `{"routers": "leaky-secret"}`,
	} {
		t.Run(name, func(t *testing.T) {
			_, err := wire.DecodeSnapshot(strings.NewReader(input))

			if !errors.Is(err, wire.ErrInvalidSnapshot) || strings.Contains(err.Error(), "leaky-secret") {
				t.Errorf("error = %v, want ErrInvalidSnapshot without the input", err)
			}
		})
	}
}

func TestDecodeSnapshot_PublicEntryPoints_AreTakenFromTheSnapshot(t *testing.T) {
	routing, err := wire.DecodeSnapshot(strings.NewReader(`{"publicEntrypoints": ["websecure"]}`))
	if err != nil {
		t.Fatal(err)
	}

	if !slices.Equal(routing.PublicEntryPoints, []string{"websecure"}) {
		t.Errorf("PublicEntryPoints = %v, want [websecure]", routing.PublicEntryPoints)
	}
}

func TestWriteSnapshot_OfTheAPILists_DropsSecretsAndKeepsPrioritiesExact(t *testing.T) {
	var lists wire.Snapshot
	if err := json.Unmarshal([]byte(exampleSnapshot), &lists); err != nil {
		t.Fatal(err)
	}
	var written strings.Builder

	if err := wire.WriteSnapshot(&written, lists); err != nil {
		t.Fatal(err)
	}

	for _, secret := range []string{"hunter2", "secret"} {
		if strings.Contains(written.String(), secret) {
			t.Errorf("snapshot contains %q: %s", secret, written.String())
		}
	}
	routing, err := wire.DecodeSnapshot(strings.NewReader(written.String()))
	if err != nil || routing.Routers[0].Priority != 9223372036854775806 || routing.Services[0].Servers[0] != "http://10.0.0.5:8080" {
		t.Errorf("decoded = %+v, err = %v, want the same routing as the input", routing, err)
	}
}
