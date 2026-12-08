package web_test

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/JeuJeus/traefik-routing-graph/internal/graph"
	"github.com/JeuJeus/traefik-routing-graph/internal/web"
)

func TestGetGraph_ReturnsGraphAsJSON(t *testing.T) {
	router := graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}
	service := graph.NodeID{Kind: graph.KindService, Name: "svc@file"}
	g := graph.Graph{
		Nodes: []graph.Node{
			{ID: router, Middlewares: []string{"auth@file"}, Status: graph.StatusEnabled},
			{ID: service},
		},
		Edges: []graph.Edge{{From: router, To: service}},
	}
	handler := web.NewHandler(func(context.Context) (graph.Graph, error) { return g, nil }, discardLogger(), time.Minute)

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/graph", nil))

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
		t.Errorf("Content-Type = %q, want application/json", ct)
	}
	want := `{"nodes":[` +
		`{"id":"router:a@file","kind":"router","name":"a@file","middlewares":["auth@file"],"status":"enabled"},` +
		`{"id":"service:svc@file","kind":"service","name":"svc@file"}],` +
		`"edges":[{"from":"router:a@file","to":"service:svc@file"}]}` + "\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("body =\n%s\nwant\n%s", got, want)
	}
}

// Error details (e.g. internal hostnames) go to the server log, never to the client.
func TestGetGraph_SourceFails_Returns502WithoutDetails(t *testing.T) {
	var logs bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	failing := func(context.Context) (graph.Graph, error) {
		return graph.Graph{}, errors.New("dial tcp traefik.internal:8080: connection refused")
	}

	rec := httptest.NewRecorder()
	web.NewHandler(failing, logger, time.Minute).ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/graph", nil))

	if rec.Code != http.StatusBadGateway {
		t.Errorf("status = %d, want %d", rec.Code, http.StatusBadGateway)
	}
	if strings.Contains(rec.Body.String(), "traefik.internal") {
		t.Errorf("response leaks error details: %q", rec.Body.String())
	}
	if !strings.Contains(logs.String(), "traefik.internal") {
		t.Errorf("error not logged; logs = %q", logs.String())
	}
}

func discardLogger() *slog.Logger { return slog.New(slog.DiscardHandler) }

// Every response, including errors, carries the headers from docs/threat-model.md.
func TestAllResponses_CarrySecurityHeaders(t *testing.T) {
	want := map[string]string{
		"Content-Security-Policy": "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
		"X-Content-Type-Options":  "nosniff",
		"Referrer-Policy":         "no-referrer",
		"Cache-Control":           "no-store",
	}
	handler := web.NewHandler(func(context.Context) (graph.Graph, error) { return graph.Graph{}, nil }, discardLogger(), time.Minute)
	for _, path := range []string{"/api/graph", "/does-not-exist"} {
		t.Run(path, func(t *testing.T) {
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, path, nil))

			for name, value := range want {
				if got := rec.Header().Get(name); got != value {
					t.Errorf("%s = %q, want %q", name, got, value)
				}
			}
		})
	}
}

// A slow Traefik must end in the designed 502, not in a request that runs
// until the server's write deadline drops the connection.
func TestGetGraph_SourceExceedsFetchTimeout_Returns502(t *testing.T) {
	hanging := func(ctx context.Context) (graph.Graph, error) {
		<-ctx.Done()
		return graph.Graph{}, ctx.Err()
	}
	handler := web.NewHandler(hanging, discardLogger(), 50*time.Millisecond)

	done := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/graph", nil))
		done <- rec
	}()

	select {
	case rec := <-done:
		if rec.Code != http.StatusBadGateway {
			t.Errorf("status = %d, want %d", rec.Code, http.StatusBadGateway)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no response within 2s: fetch has no deadline")
	}
}

// A failed write (e.g. client gone) must not vanish silently.
func TestGetGraph_WriteFails_IsLogged(t *testing.T) {
	var logs bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	handler := web.NewHandler(func(context.Context) (graph.Graph, error) { return graph.Graph{}, nil }, logger, time.Minute)

	handler.ServeHTTP(failingWriter{header: http.Header{}}, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/graph", nil))

	if !strings.Contains(logs.String(), "connection reset") {
		t.Errorf("write error not logged; logs = %q", logs.String())
	}
}

type failingWriter struct{ header http.Header }

func (w failingWriter) Header() http.Header     { return w.header }
func (failingWriter) WriteHeader(int)           {}
func (failingWriter) Write([]byte) (int, error) { return 0, errors.New("connection reset") }
