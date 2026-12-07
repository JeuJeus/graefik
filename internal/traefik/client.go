// Package traefik reads routing data from the Traefik API (read-only).
package traefik

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/samber/lo"

	"github.com/JeuJeus/traefik-routing-graph/internal/graph"
)

// Client reads from one Traefik API, fixed at construction (never from user input).
type Client struct {
	baseURL string
	http    *http.Client
}

// NewClient returns a client for the Traefik API at baseURL.
func NewClient(baseURL string, httpClient *http.Client) (*Client, error) {
	return &Client{baseURL: baseURL, http: httpClient}, nil
}

// Routers returns all HTTP routers Traefik knows about.
func (c *Client) Routers(ctx context.Context) ([]graph.Router, error) {
	endpoint, err := url.JoinPath(c.baseURL, "api/http/routers")
	if err != nil {
		return nil, fmt.Errorf("build routers URL: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("build routers request: %w", err)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch routers: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("fetch routers: unexpected HTTP status %d", resp.StatusCode)
	}

	var routers []apiRouter
	if err := json.NewDecoder(resp.Body).Decode(&routers); err != nil {
		return nil, fmt.Errorf("decode routers: %w", err)
	}
	return lo.Map(routers, func(r apiRouter, _ int) graph.Router { return toRouter(r) }), nil
}

// apiRouter is the subset of Traefik's router representation we use.
type apiRouter struct {
	Name        string   `json:"name"`
	Provider    string   `json:"provider"`
	Using       []string `json:"using"` // effective entrypoints, defaults applied
	Middlewares []string `json:"middlewares"`
	Service     string   `json:"service"`
	ParentRefs  []string `json:"parentRefs"` // already qualified by Traefik
	Status      string   `json:"status"`
	Errors      []string `json:"error"`
}

func toRouter(r apiRouter) graph.Router {
	qualify := func(name string) string { return qualifiedName(name, r.Provider) }
	return graph.Router{
		Name:        r.Name,
		EntryPoints: r.Using,
		Middlewares: lo.Map(r.Middlewares, func(m string, _ int) string { return qualify(m) }),
		Service:     qualify(r.Service),
		Parents:     r.ParentRefs,
		Status:      graph.Status(r.Status),
		Errors:      r.Errors,
	}
}

// qualifiedName mirrors Traefik's GetQualifiedName: names without "@provider"
// belong to the referencing router's provider. An empty name (a parent router
// has no service) stays empty.
func qualifiedName(name, provider string) string {
	if name == "" || strings.Contains(name, "@") {
		return name
	}
	return name + "@" + provider
}
