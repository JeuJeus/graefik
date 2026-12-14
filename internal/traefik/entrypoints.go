package traefik

import (
	"context"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

// EntryPoints returns all entrypoints Traefik listens on, following pagination.
func (c *Client) EntryPoints(ctx context.Context) ([]graph.EntryPoint, error) {
	return fetchAs[wire.EntryPoint](ctx, c, "api/entrypoints", "entrypoints")
}
