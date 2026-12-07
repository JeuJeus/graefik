// Package graph models Traefik routing as a directed graph of entrypoints,
// routers and services. It performs no I/O.
//
// Middlewares are attributes of their router rather than nodes: Traefik shares
// middlewares between routers, and shared middleware nodes would make the graph
// show paths that don't exist.
package graph

import (
	"slices"

	"github.com/samber/lo"
)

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
	edges := lo.FlatMap(routers, func(r Router, _ int) []Edge { return routerEdges(r) })
	routerNodes := lo.Map(routers, func(r Router, _ int) Node { return routerNode(r) })
	return Graph{
		Nodes: slices.Concat(routerNodes, endpointNodes(edges)),
		Edges: edges,
	}
}

// endpointNodes are the non-router nodes the edges connect, each once, in first-seen order.
func endpointNodes(edges []Edge) []Node {
	ids := lo.FlatMap(edges, func(e Edge, _ int) []NodeID { return []NodeID{e.From, e.To} })
	endpoints := lo.Filter(lo.Uniq(ids), func(id NodeID, _ int) bool { return id.Kind != KindRouter })
	return lo.Map(endpoints, func(id NodeID, _ int) Node { return Node{ID: id} })
}

func routerNode(r Router) Node {
	return Node{ID: routerID(r), Middlewares: slices.Clone(r.Middlewares)}
}

// routerEdges are the edges traffic takes through r: in from each entrypoint, out to its service.
func routerEdges(r Router) []Edge {
	router := routerID(r)
	incoming := lo.Map(r.EntryPoints, func(ep string, _ int) Edge {
		return Edge{From: NodeID{Kind: KindEntryPoint, Name: ep}, To: router}
	})
	return append(incoming, Edge{From: router, To: NodeID{Kind: KindService, Name: r.Service}})
}

func routerID(r Router) NodeID {
	return NodeID{Kind: KindRouter, Name: r.Name}
}
