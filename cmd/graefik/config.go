package main

import (
	"cmp"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"strings"
	"time"

	"github.com/samber/lo"
)

// Defaults: reachable from this machine only (docs/threat-model.md); exposing
// the topology is an explicit choice.
const (
	defaultListenAddr     = "127.0.0.1:8080"
	defaultTraefikTimeout = 5 * time.Second
)

// config is the application configuration, read from GRAEFIK_* environment variables.
type config struct {
	TraefikAPIURL  string
	ListenAddr     string
	TraefikTimeout time.Duration
	AllowedHosts   []string
	// PublicEntryPoints are internet-facing; Traefik can't know it (zones).
	PublicEntryPoints []string
	LogLevel          slog.Level
}

// loadConfig reads the configuration through getenv (os.Getenv in production).
// The API URL itself is validated by traefik.NewClient.
func loadConfig(getenv func(string) string) (config, error) {
	apiURL, timeout, err := loadTraefikAccess(getenv)
	if err != nil {
		return config{}, err
	}
	listenAddr := cmp.Or(getenv("GRAEFIK_LISTEN_ADDR"), defaultListenAddr)
	allowedHosts, err := parseAllowedHosts(getenv("GRAEFIK_ALLOWED_HOSTS"), listenAddr)
	if err != nil {
		return config{}, err
	}
	logLevel, err := parseLogLevel(getenv("GRAEFIK_LOG_LEVEL"))
	if err != nil {
		return config{}, err
	}
	return config{
		TraefikAPIURL:     apiURL,
		ListenAddr:        listenAddr,
		TraefikTimeout:    timeout,
		AllowedHosts:      allowedHosts,
		PublicEntryPoints: commaSeparated(getenv("GRAEFIK_PUBLIC_ENTRYPOINTS")),
		LogLevel:          logLevel,
	}, nil
}

// loadTraefikAccess reads how to reach the Traefik API, which serving and
// exporting a snapshot both need.
func loadTraefikAccess(getenv func(string) string) (apiURL string, timeout time.Duration, err error) {
	apiURL = getenv("GRAEFIK_TRAEFIK_API_URL")
	if apiURL == "" {
		return "", 0, errors.New("GRAEFIK_TRAEFIK_API_URL is required")
	}
	timeout, err = parseTimeout(getenv("GRAEFIK_TRAEFIK_TIMEOUT"))
	return apiURL, timeout, err
}

// parseAllowedHosts reads the comma-separated GRAEFIK_ALLOWED_HOSTS. Unset, it
// defaults to the loopback names when listening on loopback only; anything
// else is an exposure decision and has to name its hosts explicitly.
func parseAllowedHosts(raw, listenAddr string) ([]string, error) {
	hosts := commaSeparated(raw)
	switch {
	case len(hosts) > 0:
		return hosts, nil
	case isLoopback(listenAddr):
		return []string{"localhost", "127.0.0.1", "::1"}, nil
	default:
		return nil, fmt.Errorf("GRAEFIK_ALLOWED_HOSTS is required when listening on %q (not loopback-only)", listenAddr)
	}
}

// commaSeparated splits a comma-separated list, dropping blanks.
func commaSeparated(raw string) []string {
	return lo.Compact(lo.Map(strings.Split(raw, ","), func(item string, _ int) string { return strings.TrimSpace(item) }))
}

func isLoopback(listenAddr string) bool {
	host, _, err := net.SplitHostPort(listenAddr)
	if err != nil {
		return false
	}
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func parseTimeout(raw string) (time.Duration, error) {
	if raw == "" {
		return defaultTraefikTimeout, nil
	}
	timeout, err := time.ParseDuration(raw)
	if err != nil || timeout <= 0 {
		return 0, fmt.Errorf("GRAEFIK_TRAEFIK_TIMEOUT must be a positive duration like 5s, got %q", raw)
	}
	return timeout, nil
}

// parseLogLevel accepts the documented names only; slog's own parser would
// also accept offsets like "info+2".
func parseLogLevel(raw string) (slog.Level, error) {
	switch strings.ToLower(raw) {
	case "debug":
		return slog.LevelDebug, nil
	case "", "info":
		return slog.LevelInfo, nil
	case "warn":
		return slog.LevelWarn, nil
	case "error":
		return slog.LevelError, nil
	default:
		return 0, fmt.Errorf("GRAEFIK_LOG_LEVEL must be debug, info, warn or error, got %q", raw)
	}
}
