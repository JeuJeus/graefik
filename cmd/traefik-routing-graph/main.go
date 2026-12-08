// Command traefik-routing-graph serves a web UI and JSON API showing how a
// Traefik instance routes traffic, read live from the Traefik API.
//
// This is the imperative shell: it only wires the tested packages together.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/JeuJeus/traefik-routing-graph/internal/graph"
	"github.com/JeuJeus/traefik-routing-graph/internal/traefik"
	"github.com/JeuJeus/traefik-routing-graph/internal/web"
)

// graphFetchTimeout bounds one GET /api/graph, all Traefik pages included.
const graphFetchTimeout = 30 * time.Second

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Getenv, logger); err != nil {
		logger.Error("exiting", "error", err)
		os.Exit(1)
	}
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
	source := func(ctx context.Context) (graph.Graph, error) {
		routers, err := client.Routers(ctx)
		if err != nil {
			return graph.Graph{}, err
		}
		return graph.Build(routers)
	}

	server := &http.Server{
		Handler:           web.NewHandler(source, logger, web.Options{FetchTimeout: graphFetchTimeout, AllowedHosts: cfg.AllowedHosts}),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      graphFetchTimeout + 5*time.Second, // backstop; the handler answers 502 first
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    64 << 10,
		// Requests derive from ctx: on SIGTERM, fetches still running are
		// cancelled, so graceful shutdown finishes within its timeout.
		BaseContext: func(net.Listener) context.Context { return ctx },
		// net/http's own errors (panics, accept errors) in the same JSON log.
		ErrorLog: slog.NewLogLogger(logger.Handler(), slog.LevelError),
	}
	listener, err := new(net.ListenConfig).Listen(ctx, "tcp", cfg.ListenAddr)
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	logger.Info("listening", "addr", listener.Addr().String())
	return serve(ctx, server, listener)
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

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		return fmt.Errorf("shutdown: %w", err)
	}
	if err := <-errs; !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("serve: %w", err)
	}
	return nil
}
