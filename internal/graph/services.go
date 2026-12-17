package graph

import (
	"slices"

	"github.com/samber/lo"
)

// Service is the routing information the graph needs about a Traefik service.
type Service struct {
	Name    string
	Servers []string // load-balanced server URLs, without credentials
	Status  Status
}

func serviceNode(s Service) Node {
	return Node{ID: serviceID(s.Name), Servers: slices.Clone(s.Servers), Status: s.Status}
}

// noopService is what Traefik's redirect routers hand requests to.
func noopService() NodeID { return serviceID("noop@internal") }

// markPlaceholder marks noop@internal when redirect routers alone use it:
// each redirect answers first, so no request ever arrives.
func markPlaceholder(nodes []Node, edges []Edge) []Node {
	isPlaceholder := isUsedByRedirectsOnly(noopService(), nodes, edges)
	return lo.Map(nodes, func(n Node, _ int) Node {
		n.Placeholder = n.ID == noopService() && isPlaceholder
		return n
	})
}

// isUsedByRedirectsOnly reports whether routers use the service and every one
// of them is the router of an entrypoint redirect.
func isUsedByRedirectsOnly(service NodeID, nodes []Node, edges []Edge) bool {
	redirects := lo.FilterSliceToMap(nodes, func(n Node) (NodeID, bool, bool) { return n.ID, true, n.EntryPointRedirect })
	users := lo.Filter(edges, func(e Edge, _ int) bool { return e.To == service })
	return len(users) > 0 && lo.EveryBy(users, func(e Edge) bool { return redirects[e.From] })
}

func serviceID(name string) NodeID {
	return NodeID{Kind: KindService, Name: name}
}
