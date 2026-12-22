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
	logger := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := runCommand(ctx, os.Args[1:], os.Getenv, os.Stdout, logger); err != nil {
		logger.Error("exiting", "error", err)
		os.Exit(1)
	}
}

// runCommand does what the command line asks for; stdout carries only the
// snapshot file, so redirecting it yields a clean file.
func runCommand(ctx context.Context, args []string, getenv func(string) string, stdout io.Writer, logger *slog.Logger) error {
	wanted, err := parseCommand(args)
	if err != nil {
		return err
	}
	if wanted == commandExportSnapshot {
		return exportSnapshot(ctx, getenv, stdout)
	}
	return run(ctx, getenv, logger)
}

func run(ctx context.Context, getenv func(string) string, logger *slog.Logger) error {
	cfg, err := loadConfig(getenv)
	if err != nil {
		return err
	}
	client, err := traefik.NewClient(cfg.TraefikAPIURL, &http.Client{Timeout: cfg.TraefikTimeout})
	if err != nil {
		return err
	}
	handler := web.NewHandler(newSource(client, cfg.PublicEntryPoints), logger, web.Options{
		FetchTimeout: graphFetchTimeout,
		AllowedHosts: cfg.AllowedHosts,
		Version:      version,
	})
	listener, err := listen(ctx, cfg.ListenAddr, logger)
	if err != nil {
		return err
	}
	return serve(ctx, newServer(ctx, handler, logger), listener)
}

// newSource fetches the routing data from Traefik and builds the graph from
// it, with the entrypoints the operator declared public.
func newSource(client *traefik.Client, publicEntryPoints []string) web.Source {
	return func(ctx context.Context) (web.Snapshot, error) {
		routing, err := fetchRouting(ctx, client)
		if err != nil {
			return web.Snapshot{}, err
		}
		routing.PublicEntryPoints = publicEntryPoints
		routingGraph, err := graph.Build(routing)
		return web.Snapshot{Routing: routing, Graph: routingGraph}, err
	}
}

func fetchRouting(ctx context.Context, client *traefik.Client) (graph.Routing, error) {
	routers, routersErr := client.Routers(ctx)
	if routersErr != nil {
		return graph.Routing{}, routersErr
	}
	entryPoints, entryPointsErr := client.EntryPoints(ctx)
	if entryPointsErr != nil {
		return graph.Routing{}, entryPointsErr
	}
	middlewares, middlewaresErr := client.Middlewares(ctx)
	if middlewaresErr != nil {
		return graph.Routing{}, middlewaresErr
	}
	services, servicesErr := client.Services(ctx)
	if servicesErr != nil {
		return graph.Routing{}, servicesErr
	}
	return graph.Routing{Routers: routers, EntryPoints: entryPoints, Middlewares: middlewares, Services: services}, nil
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

// listen binds addr and only then logs, so the log never claims an address
// that could not be bound.
func listen(ctx context.Context, addr string, logger *slog.Logger) (net.Listener, error) {
	listener, err := new(net.ListenConfig).Listen(ctx, "tcp", addr)
	if err != nil {
		return nil, fmt.Errorf("listen: %w", err)
	}
	logger.Info("listening", "addr", listener.Addr().String())
	return listener, nil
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
