// Command graefik serves a web UI and JSON API showing how a
// Traefik instance routes traffic, read live from the Traefik API.
//
// This is the imperative shell: it only wires the tested packages together.
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/traefik"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
	"github.com/JeuJeus/graefik/internal/web"
)

// version is what the binary was built as: the release build sets the tag
// (-ldflags "-X main.version=v1.2.3"); any other build is dev. A var, not a
// const, only because -X can set nothing else; nothing assigns it at run time.
var version = "dev"

// graphFetchTimeout bounds one GET /api/graph, all Traefik pages included.
const graphFetchTimeout = 30 * time.Second

// The server's limits on slow or large clients (docs/threat-model.md, DoS).
const (
	readHeaderTimeout = 5 * time.Second
	readTimeout       = 10 * time.Second
	// writeMargin is the backstop after graphFetchTimeout: the handler answers
	// 502 first, and only a stuck write is cut off.
	writeMargin           = 5 * time.Second
	idleTimeout           = 60 * time.Second
	maxRequestHeaderBytes = 64 << 10
)

// shutdownTimeout bounds the graceful shutdown on SIGINT or SIGTERM.
const shutdownTimeout = 10 * time.Second

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := runCommand(ctx, os.Args[1:], os.Getenv, os.Stdout, os.Stderr); err != nil {
		// Before the configuration is read, so at the default level; an error always shows.
		slog.New(slog.NewJSONHandler(os.Stderr, nil)).Error("exiting", "error", err)
		os.Exit(1)
	}
}

// runCommand does what the command line asks for; stdout carries only the
// snapshot file, so redirecting it yields a clean file; the log goes to stderr.
func runCommand(ctx context.Context, args []string, getenv func(string) string, stdout, stderr io.Writer) error {
	wanted, err := parseCommand(args)
	if err != nil {
		return err
	}
	if wanted == commandExportSnapshot {
		return exportSnapshot(ctx, getenv, stdout)
	}
	return run(ctx, getenv, stderr)
}

func run(ctx context.Context, getenv func(string) string, stderr io.Writer) error {
	cfg, err := loadConfig(getenv)
	if err != nil {
		return err
	}
	logger := slog.New(slog.NewJSONHandler(stderr, &slog.HandlerOptions{Level: cfg.LogLevel}))
	client, err := traefik.NewClient(cfg.TraefikAPIURL, &http.Client{Timeout: cfg.TraefikTimeout})
	if err != nil {
		return err
	}
	handler := web.NewHandler(newSource(client, cfg.PublicEntryPoints), logger, web.Options{
		FetchTimeout: graphFetchTimeout,
		AllowedHosts: cfg.AllowedHosts,
		Version:      version,
	})
	listener, err := listen(ctx, cfg, logger)
	if err != nil {
		return err
	}
	return serve(ctx, newServer(ctx, handler, logger), listener)
}

// newSource fetches the routing data from Traefik and builds the graph from
// it, with the entrypoints the operator declared public.
func newSource(client *traefik.Client, publicEntryPoints []string) web.Source {
	return func(ctx context.Context) (web.Snapshot, error) {
		lists, err := client.Snapshot(ctx, publicEntryPoints)
		if err != nil {
			return web.Snapshot{}, err
		}
		routing := wire.ToRouting(lists)
		routingGraph, err := graph.Build(routing)
		return web.Snapshot{Routing: routing, Graph: routingGraph}, err
	}
}

func newServer(ctx context.Context, handler http.Handler, logger *slog.Logger) *http.Server {
	return &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      graphFetchTimeout + writeMargin,
		IdleTimeout:       idleTimeout,
		MaxHeaderBytes:    maxRequestHeaderBytes,
		// Requests derive from ctx: on SIGTERM, fetches still running are
		// cancelled, so graceful shutdown finishes within its timeout.
		BaseContext: func(net.Listener) context.Context { return ctx },
		// net/http's own errors (panics, accept errors) in the same JSON log.
		ErrorLog: slog.NewLogLogger(logger.Handler(), slog.LevelError),
	}
}

// listen binds the configured address and only then logs, so the log never
// claims an address that could not be bound.
func listen(ctx context.Context, cfg config, logger *slog.Logger) (net.Listener, error) {
	listener, err := new(net.ListenConfig).Listen(ctx, "tcp", cfg.ListenAddr)
	if err != nil {
		return nil, fmt.Errorf("listen: %w", err)
	}
	logger.Info("listening", slog.String("addr", listener.Addr().String()), slog.Group("", configAttributes(cfg)...))
	return listener, nil
}

// configAttributes is the effective configuration for the log, none of it secret.
func configAttributes(cfg config) []any {
	return []any{
		slog.String("traefikAPIURL", cfg.TraefikAPIURL),
		slog.String("traefikTimeout", cfg.TraefikTimeout.String()),
		slog.Any("allowedHosts", cfg.AllowedHosts),
		slog.Any("publicEntryPoints", cfg.PublicEntryPoints),
		slog.String("logLevel", cfg.LogLevel.String()),
	}
}

// serve runs server on listener until ctx is cancelled, then shuts it down gracefully.
func serve(ctx context.Context, server *http.Server, listener net.Listener) error {
	errs := make(chan error, 1)
	go func() { errs <- server.Serve(listener) }()

	select {
	case err := <-errs:
		return fmt.Errorf("serve: %w", err)
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		return fmt.Errorf("shutdown: %w", err)
	}
	if err := <-errs; !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("serve: %w", err)
	}
	return nil
}
