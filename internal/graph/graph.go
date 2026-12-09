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

// String is the node's canonical text ID, "kind:name" (e.g. "router:web@docker"),
// shared by every renderer. Unique because names are unique within a kind.
func (id NodeID) String() string {
	return string(id.Kind) + ":" + id.Name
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
	StatusUnknown  Status = "unknown" // anything else Traefik reports
)

// Node is a vertex of the routing graph together with its attributes.
type Node struct {
	ID          NodeID
	Middlewares []string // routers only, in the order they are applied
	Status      Status   // routers only
	Errors      []string // routers only; untrusted text from Traefik
	Rule        string   // routers only; untrusted text from Traefik
	Priority    int64    // routers only; the effective priority Traefik reports
	TLS         bool     // routers only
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
	Service     string   // empty for parent routers and for dead-end routers Traefik disabled
	Parents     []string // names of parent routers (Traefik parentRefs)
	Status      Status
	Errors      []string
	Rule        string
	Priority    int64 // effective: Traefik reports len(Rule) when none is set
	TLS         bool
}

// ErrInvalidRouter reports router data that cannot be placed in the graph.
var ErrInvalidRouter = errors.New("invalid router")

// Routing is everything Traefik reports that the graph is built from.
type Routing struct {
	Routers []Router
}

// Build constructs the routing graph from the given routing data.
func Build(routing Routing) (Graph, error) {
	routers := routing.Routers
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

// validateRouters checks what the graph relies on: every router has a unique name.
func validateRouters(routers []Router) error {
	seen := make(map[string]bool, len(routers))
	for i, r := range routers {
		switch {
		case r.Name == "":
			return fmt.Errorf("router #%d: empty name: %w", i, ErrInvalidRouter)
		case seen[r.Name]:
			return fmt.Errorf("router #%d: duplicate name %q: %w", i, r.Name, ErrInvalidRouter)
		}
		seen[r.Name] = true
	}
	return nil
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
		Rule:        r.Rule,
		Priority:    r.Priority,
		TLS:         r.TLS,
	}
}

// routerEdges are the edges traffic takes through r: in from its entrypoints
// and parent routers, out to its service.
func routerEdges(r Router, knownRouters map[string]bool) []Edge {
	return slices.Concat(entryPointEdges(r), parentEdges(r, knownRouters), serviceEdges(r))
}

func entryPointEdges(r Router) []Edge {
	return lo.Map(r.EntryPoints, func(ep string, _ int) Edge {
		return Edge{From: NodeID{Kind: KindEntryPoint, Name: ep}, To: routerID(r)}
	})
}

// parentEdges skip missing parents: Traefik already disables such a router and
// reports why in its status and errors.
func parentEdges(r Router, knownRouters map[string]bool) []Edge {
	parents := lo.Filter(r.Parents, func(parent string, _ int) bool { return knownRouters[parent] })
	return lo.Map(parents, func(parent string, _ int) Edge {
		return Edge{From: NodeID{Kind: KindRouter, Name: parent}, To: routerID(r)}
	})
}

// serviceEdges is empty for routers without a service: parent routers hand
// traffic to their children, dead-end routers are disabled by Traefik.
func serviceEdges(r Router) []Edge {
	if r.Service == "" {
		return nil
	}
	return []Edge{{From: routerID(r), To: NodeID{Kind: KindService, Name: r.Service}}}
}

func routerID(r Router) NodeID {
	return NodeID{Kind: KindRouter, Name: r.Name}
}
