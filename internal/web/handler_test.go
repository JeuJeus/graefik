package web_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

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
	handler := web.NewHandler(func(context.Context) (graph.Graph, error) { return g, nil })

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
