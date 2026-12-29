package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/JeuJeus/graefik/internal/traefik"
	"github.com/JeuJeus/graefik/internal/web"
)

// run with an already-cancelled context binds, logs and shuts down at once.
func runUntilStarted(t *testing.T, env map[string]string) string {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	var logs bytes.Buffer
	if err := run(ctx, func(key string) string { return env[key] }, &logs); err != nil {
		t.Fatalf("run: %v", err)
	}
	return logs.String()
}

func TestRun_LogsAtTheConfiguredLevel(t *testing.T) {
	tests := map[string]struct {
		level         string
		wantListening bool
	}{
		"default info logs the start": {level: "", wantListening: true},
		"warn leaves out info":        {level: "warn", wantListening: false},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			logs := runUntilStarted(t, map[string]string{
				"GRAEFIK_TRAEFIK_API_URL": "http://traefik:8080",
				"GRAEFIK_LISTEN_ADDR":     "127.0.0.1:0",
				"GRAEFIK_LOG_LEVEL":       tt.level,
			})

			if got := strings.Contains(logs, `"msg":"listening"`); got != tt.wantListening {
				t.Errorf("listening logged = %v, want %v; logs = %q", got, tt.wantListening, logs)
			}
		})
	}
}

// The start line says how Graefik is configured, so a wrong setting shows
// without guessing; nothing in it is secret (the API URL has no credentials).
func TestRun_ListeningLineCarriesTheConfiguration(t *testing.T) {
	logs := runUntilStarted(t, map[string]string{
		"GRAEFIK_TRAEFIK_API_URL":    "http://traefik:8080",
		"GRAEFIK_LISTEN_ADDR":        "127.0.0.1:0",
		"GRAEFIK_TRAEFIK_TIMEOUT":    "2s",
		"GRAEFIK_ALLOWED_HOSTS":      "graph.internal,localhost",
		"GRAEFIK_PUBLIC_ENTRYPOINTS": "websecure",
	})
	line := listeningLine(t, logs)

	want := map[string]any{
		"traefikAPIURL":     "http://traefik:8080",
		"traefikTimeout":    "2s",
		"allowedHosts":      []any{"graph.internal", "localhost"},
		"publicEntryPoints": []any{"websecure"},
		"logLevel":          "INFO",
	}
	for key, value := range want {
		if !reflect.DeepEqual(line[key], value) {
			t.Errorf("%s = %#v, want %#v", key, line[key], value)
		}
	}
}

// Traefik returns full middleware config, credentials included; even the
// debug log only counts the middlewares.
func TestServe_DebugLog_HoldsNoMiddlewareConfiguration(t *testing.T) {
	traefikAPI := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body := `[]`
		if r.URL.Path == "/api/http/middlewares" {
			body = `[{"name":"auth@file","type":"basicauth","status":"enabled","basicAuth":{"users":["admin:SECRET-HASH"]}},
				{"name":"headers@file","type":"headers","status":"enabled","headers":{"customRequestHeaders":{"Authorization":"Bearer SECRET-TOKEN"}}}]`
		}
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(traefikAPI.Close)
	client, err := traefik.NewClient(traefikAPI.URL, &http.Client{Timeout: time.Minute})
	if err != nil {
		t.Fatal(err)
	}
	var logs bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	handler := web.NewHandler(newSource(client, nil), logger, web.Options{FetchTimeout: time.Minute, AllowedHosts: []string{"example.com"}})

	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/graph", nil))

	if !strings.Contains(logs.String(), `"middlewares":2`) {
		t.Fatalf("no debug fetch line; logs = %q", logs.String())
	}
	if strings.Contains(logs.String(), "SECRET") {
		t.Errorf("log holds middleware configuration: %q", logs.String())
	}
}

// listeningLine is the log line that reports the start.
func listeningLine(t *testing.T, logs string) map[string]any {
	t.Helper()
	decoder := json.NewDecoder(strings.NewReader(logs))
	for decoder.More() {
		var line map[string]any
		if err := decoder.Decode(&line); err != nil {
			t.Fatalf("not JSON lines: %v; logs = %q", err, logs)
		}
		if line["msg"] == "listening" {
			return line
		}
	}
	t.Fatalf("no listening line; logs = %q", logs)
	return nil
}
