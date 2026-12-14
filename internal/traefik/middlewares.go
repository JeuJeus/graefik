package traefik

import (
	"context"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

// Middlewares returns all HTTP middlewares Traefik knows about, following pagination.
func (c *Client) Middlewares(ctx context.Context) ([]graph.Middleware, error) {
	return fetchAs[wire.Middleware](ctx, c, "api/http/middlewares", "middlewares")
}
