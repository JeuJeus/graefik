// Package graph models Traefik routing as a directed graph of entrypoints,
// routers and services. It performs no I/O.
//
// Middlewares are attributes of their router rather than nodes: Traefik shares
// middlewares between routers, and shared middleware nodes would make the graph
// show paths that don't exist.
package graph

import (
	"errors"
	"fmt"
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

// Status is Traefik's assessment of a router.
type Status string

// Router statuses as reported by Traefik.
const (
	StatusEnabled  Status = "enabled"
	StatusWarning  Status = "warning"
	StatusDisabled Status = "disabled"
)

// Node is a vertex of the routing graph together with its attributes.
type Node struct {
	ID          NodeID
	Middlewares []string // routers only, in the order they are applied
	Status      Status   // routers only
	Errors      []string // routers only; untrusted text from Traefik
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
	Service     string   // empty for parent routers, which hand traffic to their children
	Parents     []string // names of parent routers (Traefik parentRefs)
	Status      Status
	Errors      []string
}

// ErrInvalidRouter reports router data that cannot be placed in the graph.
var ErrInvalidRouter = errors.New("invalid router")

// Build constructs the routing graph from the given routers.
func Build(routers []Router) (Graph, error) {
	if err := validateRouters(routers); err != nil {
		return Graph{}, err
	}
	known := lo.SliceToMap(routers, func(r Router) (string, bool) { return r.Name, true })
	edges := lo.FlatMap(routers, func(r Router, _ int) []Edge { return routerEdges(r, known) })
	routerNodes := lo.Map(routers, func(r Router, _ int) Node { return routerNode(r) })
	return Graph{
		Nodes: slices.Concat(routerNodes, endpointNodes(edges)),
		Edges: edges,
	}, nil
}

func validateRouters(routers []Router) error {
	parents := parentNames(routers)
	for i, r := range routers {
		if err := validateRouter(r, parents[r.Name]); err != nil {
			return fmt.Errorf("router #%d: %w", i, err)
		}
	}
	return nil
}

// validateRouter mirrors Traefik's rule: a router needs a service or child routers.
func validateRouter(r Router, hasChildren bool) error {
	switch {
	case r.Name == "":
		return fmt.Errorf("empty name: %w", ErrInvalidRouter)
	case r.Service == "" && !hasChildren:
		return fmt.Errorf("%q has neither a service nor child routers: %w", r.Name, ErrInvalidRouter)
	}
	return nil
}

// parentNames is the set of router names that at least one router references as its parent.
func parentNames(routers []Router) map[string]bool {
	names := lo.FlatMap(routers, func(r Router, _ int) []string { return r.Parents })
	return lo.SliceToMap(names, func(name string) (string, bool) { return name, true })
}

// endpointNodes are the non-router nodes the edges connect, each once, in first-seen order.
func endpointNodes(edges []Edge) []Node {
	ids := lo.FlatMap(edges, func(e Edge, _ int) []NodeID { return []NodeID{e.From, e.To} })
	endpoints := lo.Filter(lo.Uniq(ids), func(id NodeID, _ int) bool { return id.Kind != KindRouter })
	return lo.Map(endpoints, func(id NodeID, _ int) Node { return Node{ID: id} })
}

func routerNode(r Router) Node {
	return Node{
		ID:          routerID(r),
		Middlewares: slices.Clone(r.Middlewares),
		Status:      r.Status,
		Errors:      slices.Clone(r.Errors),
	}
}

// routerEdges are the edges traffic takes through r: in from each entrypoint and
// known parent router, out to its service (parent routers have none; their
// children connect to them). Missing parents are skipped: Traefik already
// disables such a router and reports why in its status and errors.
func routerEdges(r Router, knownRouters map[string]bool) []Edge {
	router := routerID(r)
	fromEntryPoints := lo.Map(r.EntryPoints, func(ep string, _ int) Edge {
		return Edge{From: NodeID{Kind: KindEntryPoint, Name: ep}, To: router}
	})
	parents := lo.Filter(r.Parents, func(parent string, _ int) bool { return knownRouters[parent] })
	fromParents := lo.Map(parents, func(parent string, _ int) Edge {
		return Edge{From: NodeID{Kind: KindRouter, Name: parent}, To: router}
	})
	toService := []Edge{}
	if r.Service != "" {
		toService = []Edge{{From: router, To: NodeID{Kind: KindService, Name: r.Service}}}
	}
	return slices.Concat(fromEntryPoints, fromParents, toService)
}

func routerID(r Router) NodeID {
	return NodeID{Kind: KindRouter, Name: r.Name}
}
