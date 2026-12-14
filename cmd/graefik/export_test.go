package main

import (
	"io"
	"log/slog"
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

func TestRunCommand_ExportSnapshot_WritesTheSnapshotToStdout(t *testing.T) {
	traefik := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `[]`)
	}))
	t.Cleanup(traefik.Close)
	getenv := func(name string) string { return map[string]string{"GRAEFIK_TRAEFIK_API_URL": traefik.URL}[name] }
	var stdout strings.Builder

	err := runCommand(t.Context(), []string{"export-snapshot"}, getenv, &stdout, slog.New(slog.DiscardHandler))

	if _, decodeErr := wire.DecodeSnapshot(strings.NewReader(stdout.String())); err != nil || decodeErr != nil {
		t.Errorf("err = %v, decode error = %v, stdout = %q", err, decodeErr, stdout.String())
	}
}
