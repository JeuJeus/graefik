// Package graph models Traefik routing as a directed graph of
// entrypoints, routers, middlewares and services. It performs no I/O.
package graph

// Kind identifies what a node in the routing graph represents.
type Kind string

// Node kinds, in the order traffic passes through them.
const (
	KindEntryPoint Kind = "entrypoint"
	KindRouter     Kind = "router"
	KindService    Kind = "service"
)

// NodeID uniquely identifies a node; names are only unique within a kind.
type NodeID struct {
	Kind Kind
	Name string
}

// Edge is a directed connection in the direction traffic flows.
type Edge struct {
	From NodeID
	To   NodeID
}

// Graph is the routing graph.
type Graph struct {
	Edges []Edge
}

// Router is the routing information the graph needs about a Traefik router.
type Router struct {
	Name        string
	EntryPoints []string
	Service     string
}

// Build constructs the routing graph from the given routers.
func Build(routers []Router) Graph {
	var g Graph
	for _, r := range routers {
		router := NodeID{Kind: KindRouter, Name: r.Name}
		for _, ep := range r.EntryPoints {
			g.Edges = append(g.Edges, Edge{From: NodeID{Kind: KindEntryPoint, Name: ep}, To: router})
		}
		g.Edges = append(g.Edges, Edge{From: router, To: NodeID{Kind: KindService, Name: r.Service}})
	}
	return g
}
