package main

import (
	"testing"
	"time"
)

func TestLoadConfig_OnlyAPIURLSet_UsesSafeDefaults(t *testing.T) {
	env := map[string]string{"TRG_TRAEFIK_API_URL": "http://traefik:8080"}

	got, err := loadConfig(func(key string) string { return env[key] })
	if err != nil {
		t.Fatalf("loadConfig: %v", err)
	}

	want := config{
		TraefikAPIURL:  "http://traefik:8080",
		ListenAddr:     "127.0.0.1:8080",
		TraefikTimeout: 5 * time.Second,
	}
	if got != want {
		t.Errorf("config = %+v, want %+v", got, want)
	}
}

func TestLoadConfig_AllSet_UsesGivenValues(t *testing.T) {
	env := map[string]string{
		"TRG_TRAEFIK_API_URL": "http://traefik:8080",
		"TRG_LISTEN_ADDR":     ":9000",
		"TRG_TRAEFIK_TIMEOUT": "2s",
	}

	got, err := loadConfig(func(key string) string { return env[key] })
	if err != nil {
		t.Fatalf("loadConfig: %v", err)
	}

	want := config{TraefikAPIURL: "http://traefik:8080", ListenAddr: ":9000", TraefikTimeout: 2 * time.Second}
	if got != want {
		t.Errorf("config = %+v, want %+v", got, want)
	}
}

func TestLoadConfig_InvalidValues_ReturnError(t *testing.T) {
	tests := map[string]map[string]string{
		"missing API URL":     {},
		"unparseable timeout": {"TRG_TRAEFIK_API_URL": "http://traefik:8080", "TRG_TRAEFIK_TIMEOUT": "soon"},
		"zero timeout":        {"TRG_TRAEFIK_API_URL": "http://traefik:8080", "TRG_TRAEFIK_TIMEOUT": "0s"},
		"negative timeout":    {"TRG_TRAEFIK_API_URL": "http://traefik:8080", "TRG_TRAEFIK_TIMEOUT": "-1s"},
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
