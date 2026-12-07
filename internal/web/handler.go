// Package web serves the routing graph over HTTP.
package web

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"

	"github.com/samber/lo"

	"github.com/JeuJeus/traefik-routing-graph/internal/graph"
)

// GraphSource supplies the current routing graph.
type GraphSource func(context.Context) (graph.Graph, error)

// NewHandler returns the HTTP handler of the application.
func NewHandler(source GraphSource, logger *slog.Logger) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/graph", func(w http.ResponseWriter, r *http.Request) {
		g, err := source(r.Context())
		if err != nil {
			// Details (hostnames, ports) stay in the server log.
			logger.ErrorContext(r.Context(), "fetch routing graph", "error", err)
			http.Error(w, "routing data unavailable", http.StatusBadGateway)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(toResponse(g))
	})
	return mux
}

// graphResponse is the JSON form of the graph; the domain stays free of
// serialization concerns.
type graphResponse struct {
	Nodes []nodeResponse `json:"nodes"`
	Edges []edgeResponse `json:"edges"`
}

type nodeResponse struct {
	ID          string   `json:"id"`
	Kind        string   `json:"kind"`
	Name        string   `json:"name"`
	Middlewares []string `json:"middlewares,omitempty"`
	Status      string   `json:"status,omitempty"`
	Errors      []string `json:"errors,omitempty"`
}

type edgeResponse struct {
	From string `json:"from"`
	To   string `json:"to"`
}

func toResponse(g graph.Graph) graphResponse {
	return graphResponse{
		Nodes: lo.Map(g.Nodes, func(n graph.Node, _ int) nodeResponse {
			return nodeResponse{
				ID:          nodeID(n.ID),
				Kind:        string(n.ID.Kind),
				Name:        n.ID.Name,
				Middlewares: n.Middlewares,
				Status:      string(n.Status),
				Errors:      n.Errors,
			}
		}),
		Edges: lo.Map(g.Edges, func(e graph.Edge, _ int) edgeResponse {
			return edgeResponse{From: nodeID(e.From), To: nodeID(e.To)}
		}),
	}
}

// nodeID is unique because names are unique within a kind.
func nodeID(id graph.NodeID) string {
	return string(id.Kind) + ":" + id.Name
}
