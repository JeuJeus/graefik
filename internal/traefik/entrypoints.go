package traefik

import (
	"context"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// EntryPoints returns all entrypoints Traefik listens on, following pagination.
func (c *Client) EntryPoints(ctx context.Context) ([]graph.EntryPoint, error) {
	entryPoints, err := fetchAll[apiEntryPoint](ctx, c, "api/entrypoints", "entrypoints")
	if err != nil {
		return nil, err
	}
	return lo.Map(entryPoints, func(ep apiEntryPoint, _ int) graph.EntryPoint { return toEntryPoint(ep) }), nil
}

// apiEntryPoint is the subset of Traefik's entrypoint representation we use.
type apiEntryPoint struct {
	Name    string `json:"name"`
	Address string `json:"address"`
	HTTP    struct {
		Middlewares  []string `json:"middlewares"` // unqualified ones belong to each router's provider
		Redirections struct {
			EntryPoint struct {
				To     string `json:"to"`
				Scheme string `json:"scheme"` // Traefik reports its default, https, when unset
			} `json:"entryPoint"`
		} `json:"redirections"`
		SanitizePath          *bool `json:"sanitizePath"` // missing is off; Traefik reports its default, true
		EncodeQuerySemicolons bool  `json:"encodeQuerySemicolons"`
	} `json:"http"`
}

func (ep apiEntryPoint) name() string { return ep.Name }

func toEntryPoint(ep apiEntryPoint) graph.EntryPoint {
	return graph.EntryPoint{
		Name:           ep.Name,
		Address:        ep.Address,
		Middlewares:    ep.HTTP.Middlewares,
		RedirectTo:     ep.HTTP.Redirections.EntryPoint.To,
		RedirectScheme: ep.HTTP.Redirections.EntryPoint.Scheme,
		Request: graph.RequestOptions{
			SanitizePath:          lo.FromPtr(ep.HTTP.SanitizePath),
			EncodeQuerySemicolons: ep.HTTP.EncodeQuerySemicolons,
		},
	}
}
