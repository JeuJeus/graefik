package wire_test

import (
	"encoding/json"
	"errors"
	"os/exec"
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

// The browser build must not carry the HTTP stack (docs/wasm-demo.md: about 2 MB).
func TestWire_DoesNotDependOnNetHTTP(t *testing.T) {
	output, err := exec.CommandContext(t.Context(), "go", "list", "-deps", ".").Output()
	if err != nil {
		t.Fatal(err)
	}

	if slices.Contains(strings.Fields(string(output)), "net/http") {
		t.Error("package wire depends on net/http")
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
