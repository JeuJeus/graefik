package graph

import "slices"

// Service is the routing information the graph needs about a Traefik service.
type Service struct {
	Name    string
	Servers []string // load-balanced server URLs, without credentials
	Status  Status
}

func serviceNode(s Service) Node {
	return Node{ID: serviceID(s.Name), Servers: slices.Clone(s.Servers), Status: s.Status}
}

// placeholderService is what Traefik's redirect routers hand requests to: the
// redirect answers first, so no request ever arrives.
var placeholderService = serviceID("noop@internal")

func markPlaceholder(n Node, _ int) Node {
	n.Placeholder = n.ID == placeholderService
	return n
}

func serviceID(name string) NodeID {
	return NodeID{Kind: KindService, Name: name}
}
