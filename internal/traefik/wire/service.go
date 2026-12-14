package wire

import (
	"net/url"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Service is the subset of Traefik's service representation we use.
type Service struct {
	Name         string `json:"name"`
	Status       string `json:"status"`
	LoadBalancer struct {
		Servers []server `json:"servers"`
	} `json:"loadBalancer"`
}

type server struct {
	URL string `json:"url"`
}

// Key is the name, unique in its list.
func (s Service) Key() string { return s.Name }

// ToGraph is the service as the graph model has it.
func (s Service) ToGraph() graph.Service {
	urls := lo.Map(s.LoadBalancer.Servers, func(server server, _ int) string { return server.URL })
	return graph.Service{
		Name:    s.Name,
		Servers: lo.FilterMap(urls, func(raw string, _ int) (string, bool) { return withoutCredentials(raw) }),
		Status:  toStatus(s.Status),
	}
}

// withoutCredentials is the service with its server URLs stripped of user info.
func (s Service) withoutCredentials() Service {
	s.LoadBalancer.Servers = lo.FilterMap(s.LoadBalancer.Servers, func(sv server, _ int) (server, bool) {
		stripped, ok := withoutCredentials(sv.URL)
		return server{URL: stripped}, ok
	})
	return s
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
