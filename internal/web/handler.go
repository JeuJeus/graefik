// Package web serves the routing graph over HTTP.
package web

import (
	"context"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/samber/lo"

	"github.com/JeuJeus/traefik-routing-graph/internal/graph"
)

// GraphSource supplies the current routing graph.
type GraphSource func(context.Context) (graph.Graph, error)

// Options configure the handler.
type Options struct {
	// FetchTimeout bounds how long one request may spend getting the graph.
	FetchTimeout time.Duration
	// AllowedHosts are the host names (without port) requests may be addressed to.
	AllowedHosts []string
}

// NewHandler returns the HTTP handler of the application.
func NewHandler(source GraphSource, logger *slog.Logger, opts Options) http.Handler {
	shared := &sharedSource{source: source, timeout: opts.FetchTimeout}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/graph", func(w http.ResponseWriter, r *http.Request) {
		// One deadline for the whole fetch (possibly many Traefik pages), so a
		// slow Traefik ends in a 502 instead of a dropped connection.
		ctx, cancel := context.WithTimeout(r.Context(), opts.FetchTimeout)
		defer cancel()
		g, err := shared.get(ctx)
		if err != nil {
			// Details (hostnames, ports) stay in the server log.
			logger.ErrorContext(r.Context(), "fetch routing graph", "error", err)
			http.Error(w, "routing data unavailable", http.StatusBadGateway)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(toResponse(g)); err != nil {
			// Headers are sent already; all we can do is record it.
			logger.WarnContext(r.Context(), "write routing graph", "error", err)
		}
	})
	registerUI(mux)
	return withSecurityHeaders(withAllowedHosts(opts.AllowedHosts, mux))
}

// withAllowedHosts rejects requests addressed to any other host name. Binding
// to localhost is not enough: via DNS rebinding a web page the operator visits
// can make the browser send it requests and read the answers.
func withAllowedHosts(allowed []string, next http.Handler) http.Handler {
	allowedSet := lo.Keyify(lo.Map(allowed, func(h string, _ int) string { return strings.ToLower(h) }))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := allowedSet[hostname(r.Host)]; !ok {
			http.Error(w, "host not allowed", http.StatusMisdirectedRequest)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// hostname strips the port and IPv6 brackets: "[::1]:9000" -> "::1".
func hostname(hostport string) string {
	host, _, err := net.SplitHostPort(hostport)
	if err != nil {
		host = hostport // no port
	}
	return strings.ToLower(strings.Trim(host, "[]"))
}

// withSecurityHeaders sets headers on every response, errors included
// (docs/threat-model.md): no inline or foreign scripts, no framing, no MIME
// sniffing, no referrer, and no caching of routing topology.
func withSecurityHeaders(next http.Handler) http.Handler {
	headers := map[string]string{
		"Content-Security-Policy": "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
		"X-Content-Type-Options":  "nosniff",
		"Referrer-Policy":         "no-referrer",
		"Cache-Control":           "no-store",
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for name, value := range headers {
			w.Header().Set(name, value)
		}
		next.ServeHTTP(w, r)
	})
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
				ID:          n.ID.String(),
				Kind:        string(n.ID.Kind),
				Name:        n.ID.Name,
				Middlewares: n.Middlewares,
				Status:      string(n.Status),
				Errors:      n.Errors,
			}
		}),
		Edges: lo.Map(g.Edges, func(e graph.Edge, _ int) edgeResponse {
			return edgeResponse{From: e.From.String(), To: e.To.String()}
		}),
	}
}
