package traefik

import (
	"context"
	"net/url"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Services returns all HTTP services Traefik knows about, following pagination.
func (c *Client) Services(ctx context.Context) ([]graph.Service, error) {
	services, err := fetchAll[apiService](ctx, c, "api/http/services", "services")
	if err != nil {
		return nil, err
	}
	return lo.Map(services, func(s apiService, _ int) graph.Service { return toService(s) }), nil
}

// apiService is the subset of Traefik's service representation we use.
type apiService struct {
	Name         string `json:"name"`
	Status       string `json:"status"`
	LoadBalancer struct {
		Servers []apiServer `json:"servers"`
	} `json:"loadBalancer"`
}

type apiServer struct {
	URL string `json:"url"`
}

func (s apiService) name() string { return s.Name }

func toService(s apiService) graph.Service {
	urls := lo.Map(s.LoadBalancer.Servers, func(server apiServer, _ int) string { return server.URL })
	return graph.Service{
		Name:    s.Name,
		Servers: lo.FilterMap(urls, func(raw string, _ int) (string, bool) { return withoutCredentials(raw) }),
		Status:  toStatus(s.Status),
	}
}

// withoutCredentials drops the user info of a server URL. A URL that doesn't
// parse, or has no "//host" so that user info would hide in its opaque part,
// is left out (ok false): its credentials can't be stripped reliably.
func withoutCredentials(raw string) (string, bool) {
	serverURL, err := url.Parse(raw)
	if err != nil || serverURL.Host == "" {
		return "", false
	}
	serverURL.User = nil
	return serverURL.String(), true
}
