package main

import (
	"bytes"
	"context"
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
