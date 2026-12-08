package main

import (
	"cmp"
	"errors"
	"fmt"
	"time"
)

// Defaults: reachable from this machine only (docs/threat-model.md); exposing
// the topology is an explicit choice.
const (
	defaultListenAddr     = "127.0.0.1:8080"
	defaultTraefikTimeout = 5 * time.Second
)

// config is the application configuration, read from TRG_* environment variables.
type config struct {
	TraefikAPIURL  string
	ListenAddr     string
	TraefikTimeout time.Duration
}

// loadConfig reads the configuration through getenv (os.Getenv in production).
// The API URL itself is validated by traefik.NewClient.
func loadConfig(getenv func(string) string) (config, error) {
	apiURL := getenv("TRG_TRAEFIK_API_URL")
	if apiURL == "" {
		return config{}, errors.New("TRG_TRAEFIK_API_URL is required")
	}
	timeout, err := parseTimeout(getenv("TRG_TRAEFIK_TIMEOUT"))
	if err != nil {
		return config{}, err
	}
	return config{
		TraefikAPIURL:  apiURL,
		ListenAddr:     cmp.Or(getenv("TRG_LISTEN_ADDR"), defaultListenAddr),
		TraefikTimeout: timeout,
	}, nil
}

func parseTimeout(raw string) (time.Duration, error) {
	if raw == "" {
		return defaultTraefikTimeout, nil
	}
	timeout, err := time.ParseDuration(raw)
	if err != nil || timeout <= 0 {
		return 0, fmt.Errorf("TRG_TRAEFIK_TIMEOUT must be a positive duration like 5s, got %q", raw)
	}
	return timeout, nil
}
