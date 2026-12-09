package main

import (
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
			env: map[string]string{"TRG_TRAEFIK_API_URL": "http://traefik:8080"},
			want: config{
				TraefikAPIURL:  "http://traefik:8080",
				ListenAddr:     "127.0.0.1:8080",
				TraefikTimeout: 5 * time.Second,
				AllowedHosts:   []string{"localhost", "127.0.0.1", "::1"},
			},
		},
		"all set uses given values": {
			env: map[string]string{
				"TRG_TRAEFIK_API_URL": "http://traefik:8080",
				"TRG_LISTEN_ADDR":     ":9000",
				"TRG_TRAEFIK_TIMEOUT": "2s",
				"TRG_ALLOWED_HOSTS":   "graph.internal, localhost",
			},
			want: config{
				TraefikAPIURL:  "http://traefik:8080",
				ListenAddr:     ":9000",
				TraefikTimeout: 2 * time.Second,
				AllowedHosts:   []string{"graph.internal", "localhost"},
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
		"unparseable timeout":           {"TRG_TRAEFIK_API_URL": "http://traefik:8080", "TRG_TRAEFIK_TIMEOUT": "soon"},
		"zero timeout":                  {"TRG_TRAEFIK_API_URL": "http://traefik:8080", "TRG_TRAEFIK_TIMEOUT": "0s"},
		"exposed without allowed hosts": {"TRG_TRAEFIK_API_URL": "http://traefik:8080", "TRG_LISTEN_ADDR": ":9000"},
		"negative timeout":              {"TRG_TRAEFIK_API_URL": "http://traefik:8080", "TRG_TRAEFIK_TIMEOUT": "-1s"},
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
