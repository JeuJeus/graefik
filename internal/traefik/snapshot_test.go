package traefik_test

import (
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/traefik"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

func TestSnapshot_AllFourLists_AreWrittenWithoutSecrets(t *testing.T) {
	client := newClient(t, fakeAllLists(t))

	written := mustWriteSnapshot(t, client, []string{"web"})

	routing, err := wire.DecodeSnapshot(strings.NewReader(written))
	if err != nil || !hasOneOfEach(routing) || !slices.Equal(routing.PublicEntryPoints, []string{"web"}) {
		t.Errorf("decoded = %+v, err = %v, want one of each list and the public entrypoint", routing, err)
	}
	if strings.Contains(written, "SECRET") {
		t.Errorf("snapshot contains a secret: %s", written)
	}
}

func hasOneOfEach(routing graph.Routing) bool {
	return len(routing.Routers) == 1 && len(routing.EntryPoints) == 1 && len(routing.Middlewares) == 1 && len(routing.Services) == 1
}

func mustWriteSnapshot(t *testing.T, client *traefik.Client, publicEntryPoints []string) string {
	t.Helper()
	snapshot, err := client.Snapshot(t.Context(), publicEntryPoints)
	if err != nil {
		t.Fatalf("Snapshot: %v", err)
	}
	var written strings.Builder
	if err := wire.WriteSnapshot(&written, snapshot); err != nil {
		t.Fatalf("WriteSnapshot: %v", err)
	}
	return written.String()
}

// fakeAllLists serves one item per list, with secrets where Traefik leaks them.
func fakeAllLists(t *testing.T) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	serveList(mux, "/api/http/routers", `[{"name": "app@file", "provider": "file", "using": ["web"], "service": "app", "priority": 9223372036854775806}]`)
	serveList(mux, "/api/entrypoints", `[{"name": "web", "address": ":80"}]`)
	serveList(mux, "/api/http/middlewares", `[{"name": "auth@file", "type": "basicauth", "basicAuth": {"users": ["admin:SECRET-HASH"]}}]`)
	serveList(mux, "/api/http/services", `[{"name": "app@file", "loadBalancer": {"servers": [{"url": "https://user:SECRET-PASSWORD@10.0.0.5"}]}}]`)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	server.Client().Timeout = 5 * time.Second
	return server
}

func serveList(mux *http.ServeMux, path, body string) {
	mux.HandleFunc(path, func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, body) })
}
