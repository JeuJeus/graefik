// Package graph models Traefik routing as a directed graph of entrypoints,
// routers and services. It performs no I/O.
//
// Middlewares are attributes of their router rather than nodes: Traefik shares
// middlewares between routers, and shared middleware nodes would make the graph
// show paths that don't exist.
package graph

import "slices"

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

// Node is a vertex of the routing graph together with its attributes.
type Node struct {
	ID          NodeID
	Middlewares []string // routers only, in the order they are applied
}

// Graph is the routing graph.
type Graph struct {
	Nodes []Node
	Edges []Edge
}

// Router is the routing information the graph needs about a Traefik router.
type Router struct {
	Name        string
	EntryPoints []string
	Middlewares []string // applied in this order
	Service     string
}

// Build constructs the routing graph from the given routers.
func Build(routers []Router) Graph {
	var g Graph
	for _, r := range routers {
		router := NodeID{Kind: KindRouter, Name: r.Name}
		g.Nodes = append(g.Nodes, Node{ID: router, Middlewares: slices.Clone(r.Middlewares)})
		for _, ep := range r.EntryPoints {
			g.connect(NodeID{Kind: KindEntryPoint, Name: ep}, router)
		}
		g.connect(router, NodeID{Kind: KindService, Name: r.Service})
	}
	return g
}

func (g *Graph) connect(from, to NodeID) {
	g.Edges = append(g.Edges, Edge{From: from, To: to})
}
