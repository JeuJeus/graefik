package main

import (
	"bytes"
	"context"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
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
	var line map[string]any
	if err := json.Unmarshal([]byte(logs), &line); err != nil {
		t.Fatalf("not one JSON line: %v; logs = %q", err, logs)
	}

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
