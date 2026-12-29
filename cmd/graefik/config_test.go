package main

import (
	"log/slog"
	"reflect"
	"testing"
	"time"
)

func TestLoadConfig_ValidValues(t *testing.T) {
	tests := map[string]struct {
		env  map[string]string
		want config
	}{
		"only API URL set uses safe defaults": {
			env: map[string]string{"GRAEFIK_TRAEFIK_API_URL": "http://traefik:8080"},
			want: config{
				TraefikAPIURL:  "http://traefik:8080",
				ListenAddr:     "127.0.0.1:8080",
				TraefikTimeout: 5 * time.Second,
				AllowedHosts:   []string{"localhost", "127.0.0.1", "::1"},
				// No entrypoint is declared public: zones are inferred only.
				PublicEntryPoints: []string{},
				LogLevel:          slog.LevelInfo,
			},
		},
		"all set uses given values": {
			env: map[string]string{
				"GRAEFIK_TRAEFIK_API_URL":    "http://traefik:8080",
				"GRAEFIK_LISTEN_ADDR":        ":9000",
				"GRAEFIK_TRAEFIK_TIMEOUT":    "2s",
				"GRAEFIK_ALLOWED_HOSTS":      "graph.internal, localhost",
				"GRAEFIK_PUBLIC_ENTRYPOINTS": "public, ,websecure",
				"GRAEFIK_LOG_LEVEL":          "debug",
			},
			want: config{
				TraefikAPIURL:     "http://traefik:8080",
				ListenAddr:        ":9000",
				TraefikTimeout:    2 * time.Second,
				AllowedHosts:      []string{"graph.internal", "localhost"},
				PublicEntryPoints: []string{"public", "websecure"},
				LogLevel:          slog.LevelDebug,
			},
		},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			got, err := loadConfig(func(key string) string { return tt.env[key] })
			if err != nil {
				t.Fatalf("loadConfig: %v", err)
			}

			if !reflect.DeepEqual(got, tt.want) {
				t.Errorf("config = %+v, want %+v", got, tt.want)
			}
		})
	}
}

func TestLoadConfig_InvalidValues_ReturnError(t *testing.T) {
	tests := map[string]map[string]string{
		"missing API URL":               {},
		"unparseable timeout":           {"GRAEFIK_TRAEFIK_API_URL": "http://traefik:8080", "GRAEFIK_TRAEFIK_TIMEOUT": "soon"},
		"zero timeout":                  {"GRAEFIK_TRAEFIK_API_URL": "http://traefik:8080", "GRAEFIK_TRAEFIK_TIMEOUT": "0s"},
		"exposed without allowed hosts": {"GRAEFIK_TRAEFIK_API_URL": "http://traefik:8080", "GRAEFIK_LISTEN_ADDR": ":9000"},
		"negative timeout":              {"GRAEFIK_TRAEFIK_API_URL": "http://traefik:8080", "GRAEFIK_TRAEFIK_TIMEOUT": "-1s"},
		"unknown log level":             {"GRAEFIK_TRAEFIK_API_URL": "http://traefik:8080", "GRAEFIK_LOG_LEVEL": "verbose"},
		// slog would accept offsets like "info+2"; the documented names only.
		"log level with offset": {"GRAEFIK_TRAEFIK_API_URL": "http://traefik:8080", "GRAEFIK_LOG_LEVEL": "info+2"},
	}
	for name, env := range tests {
		t.Run(name, func(t *testing.T) {
			_, err := loadConfig(func(key string) string { return env[key] })

			if err == nil {
				t.Error("loadConfig: want error, got nil")
			}
		})
	}
}

func TestLoadConfig_LogLevelNames(t *testing.T) {
	tests := map[string]slog.Level{"debug": slog.LevelDebug, "info": slog.LevelInfo, "warn": slog.LevelWarn, "error": slog.LevelError, "WARN": slog.LevelWarn}
	for name, want := range tests {
		t.Run(name, func(t *testing.T) {
			env := map[string]string{"GRAEFIK_TRAEFIK_API_URL": "http://traefik:8080", "GRAEFIK_LOG_LEVEL": name}
			got, err := loadConfig(func(key string) string { return env[key] })
			if err != nil {
				t.Fatalf("loadConfig: %v", err)
			}

			if got.LogLevel != want {
				t.Errorf("LogLevel = %v, want %v", got.LogLevel, want)
			}
		})
	}
}
