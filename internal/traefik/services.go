package traefik

import (
	"context"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
)

// Services returns all HTTP services Traefik knows about, following pagination.
func (c *Client) Services(ctx context.Context) ([]graph.Service, error) {
	return fetchAs[wire.Service](ctx, c, "api/http/services", "services")
}
