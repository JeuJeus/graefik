// Package graph models Traefik routing as a directed graph of entrypoints,
// routers and services. It performs no I/O.
//
// Middlewares are attributes of their router rather than nodes: Traefik shares
// middlewares between routers, and shared middleware nodes would make the graph
// show paths that don't exist.
package graph

import (
	"cmp"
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
	Middlewares []string // routers and entrypoints, in the order they are applied
	Address     string   // entrypoints only
	RedirectTo  string   // entrypoints only; the entrypoint all requests are redirected to
	Status      Status   // routers only
	Errors      []string // routers only; untrusted text from Traefik
	Rule        string   // routers only; untrusted text from Traefik
	Priority    int64    // routers only; the effective priority Traefik reports
	TLS         bool     // routers only
}

// Graph is the routing graph. Middlewares are listed beside it, not as nodes
// (see the package comment); routers and entrypoints refer to them by name.
type Graph struct {
	Nodes       []Node
	Edges       []Edge
	Middlewares []Middleware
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

// ErrInvalidEntryPoint reports entrypoint data that cannot be placed in the graph.
var ErrInvalidEntryPoint = errors.New("invalid entrypoint")

// ErrInvalidMiddleware reports middleware data that cannot be listed with the graph.
var ErrInvalidMiddleware = errors.New("invalid middleware")

// Routing is everything Traefik reports that the graph is built from.
type Routing struct {
	Routers     []Router
	EntryPoints []EntryPoint
	Middlewares []Middleware
}

// EntryPoint is the routing information the graph needs about a Traefik entrypoint.
type EntryPoint struct {
	Name        string
	Address     string
	Middlewares []string // as configured: unqualified names are not yet tied to a provider
	RedirectTo  string   // entrypoint every request is redirected to; empty if none
}

// Build constructs the routing graph from the given routing data.
func Build(routing Routing) (Graph, error) {
	if err := validate(routing); err != nil {
		return Graph{}, err
	}
	routers := routing.Routers
	known := lo.SliceToMap(routers, func(r Router) (string, bool) { return r.Name, true })
	edges := lo.FlatMap(routers, func(r Router, _ int) []Edge { return routerEdges(r, known) })
	return Graph{
		Nodes:       nodes(routers, edges, routing.EntryPoints),
		Edges:       edges,
		Middlewares: cloneMiddlewares(routing.Middlewares),
	}, nil
}

// validate checks what the graph relies on: names are unique per kind.
func validate(routing Routing) error {
	routerNames := lo.Map(routing.Routers, func(r Router, _ int) string { return r.Name })
	entryPointNames := lo.Map(routing.EntryPoints, func(ep EntryPoint, _ int) string { return ep.Name })
	middlewareNames := lo.Map(routing.Middlewares, func(m Middleware, _ int) string { return m.Name })
	return cmp.Or(
		validateNames(routerNames, "router", ErrInvalidRouter),
		validateNames(entryPointNames, "entrypoint", ErrInvalidEntryPoint),
		validateNames(middlewareNames, "middleware", ErrInvalidMiddleware),
	)
}

// validateNames requires every name to be non-empty and unique. Errors name
// the item as what and wrap invalid.
func validateNames(names []string, what string, invalid error) error {
	seen := make(map[string]bool, len(names))
	for i, name := range names {
		switch {
		case name == "":
			return fmt.Errorf("%s #%d: empty name: %w", what, i, invalid)
		case seen[name]:
			return fmt.Errorf("%s #%d: duplicate name %q: %w", what, i, name, invalid)
		}
		seen[name] = true
	}
	return nil
}

// nodes lists routers first, then the nodes the edges connect, then the
// entrypoints no router uses.
func nodes(routers []Router, edges []Edge, entryPoints []EntryPoint) []Node {
	endpoints := endpointIDs(edges)
	routerNodes := lo.Map(routers, func(r Router, _ int) Node { return routerNode(r) })
	return slices.Concat(routerNodes, endpointNodes(endpoints, entryPoints), unconnectedEntryPointNodes(endpoints, entryPoints))
}

// endpointIDs are the non-router nodes the edges connect, each once, in first-seen order.
func endpointIDs(edges []Edge) []NodeID {
	ids := lo.FlatMap(edges, func(e Edge, _ int) []NodeID { return []NodeID{e.From, e.To} })
	return lo.Filter(lo.Uniq(ids), func(id NodeID, _ int) bool { return id.Kind != KindRouter })
}

// endpointNodes are the nodes of endpoints; listed entrypoints carry their data.
func endpointNodes(endpoints []NodeID, entryPoints []EntryPoint) []Node {
	listed := lo.KeyBy(entryPoints, func(ep EntryPoint) NodeID { return entryPointID(ep.Name) })
	return lo.Map(endpoints, func(id NodeID, _ int) Node { return endpointNode(id, listed) })
}

func endpointNode(id NodeID, listedEntryPoints map[NodeID]EntryPoint) Node {
	if ep, isListed := listedEntryPoints[id]; isListed {
		return entryPointNode(ep)
	}
	return Node{ID: id}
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
		return Edge{From: entryPointID(ep), To: routerID(r)}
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
