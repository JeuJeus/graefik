package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

func TestExportSnapshot_WritesTheTraefikListsAndThePublicEntryPoints(t *testing.T) {
	traefik := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `[]`)
	}))
	t.Cleanup(traefik.Close)
	env := map[string]string{
		"GRAEFIK_TRAEFIK_API_URL":    traefik.URL,
		"GRAEFIK_PUBLIC_ENTRYPOINTS": "websecure",
		// Listening settings are for serving; exporting needs none of them.
		"GRAEFIK_LISTEN_ADDR": ":9000",
	}
	var out strings.Builder

	err := exportSnapshot(t.Context(), func(name string) string { return env[name] }, &out)
	if err != nil {
		t.Fatal(err)
	}

	routing, err := wire.DecodeSnapshot(strings.NewReader(out.String()))
	if err != nil || !slices.Equal(routing.PublicEntryPoints, []string{"websecure"}) {
		t.Errorf("decoded = %+v, err = %v, want the public entrypoint websecure", routing, err)
	}
}
