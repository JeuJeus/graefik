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

	// EntryPointMiddlewares counts, for routers, the leading Middlewares that
	// the router's entrypoint prepends; the rest are the router's own.
	EntryPointMiddlewares int
	Address               string     // entrypoints only
	RedirectTo            string     // entrypoints only; the entrypoint all requests are redirected to
	Zone                  Zone       // entrypoints only
	ZoneSource            ZoneSource // entrypoints only; empty for ZoneUnknown
	Servers               []string   // services only: the URLs it balances over
	Placeholder           bool       // services only: no request ever reaches it
	Status                Status     // routers and services
	Errors                []string   // routers only; untrusted text from Traefik
	Rule                  string     // routers only; untrusted text from Traefik
	RuleError             string     // routers only; why Rule cannot be parsed, empty if it can
	Hosts                 Hosts      // routers only; empty if the rule cannot be parsed
	// EffectiveHosts are, for child routers only, the hosts a request can
	// have when it reaches the router through its parents (see
	// effectiveHosts); nil for root routers, whose hosts are their own.
	EffectiveHosts *Hosts
	Paths          Paths // routers only; empty if the rule cannot be parsed
	Priority       int64 // routers only; the effective priority Traefik reports
	// PriorityIsRuleLength marks a priority equal to the rule's length,
	// Traefik's default; whether it was set, Traefik's API doesn't say.
	PriorityIsRuleLength bool
	TLS                  bool // routers only
	// EntryPointRedirect marks the router Traefik generates for an
	// entrypoint's redirect (see EntryPoint.RedirectTo).
	EntryPointRedirect bool
	// Ways are, for routers with a service, the entrypoints a request reaches
	// that service through and what first stops it on each.
	Ways []Way
}

// Graph is the routing graph. Middlewares are listed beside it, not as nodes
// (see the package comment); routers and entrypoints refer to them by name.
// Middlewares a router refers to but Traefik doesn't list have RoleMissing.
type Graph struct {
	Nodes        []Node
	Edges        []Edge
	Middlewares  []Middleware
	RouterOrders []RouterOrder // per entrypoint and TLS, ordered by entrypoint then non-TLS first
	ChildOrders  []ChildOrder  // per parent router, by parent name
	Findings     []Finding     // in the order of the nodes they concern
}

// Router is the routing information the graph needs about a Traefik router.
type Router struct {
	Name        string
	Provider    string // qualifies the router's unqualified references, as Traefik does
	EntryPoints []string
	Middlewares []string // applied in this order
	Service     string   // empty for parent routers and for dead-end routers Traefik disabled
	Parents     []string // names of parent routers (Traefik parentRefs)
	Status      Status
	Errors      []string
	Rule        string
	RuleSyntax  string // "v2" or "v3"; empty means v3
	Priority    int64  // effective: Traefik reports len(Rule) when none is set
	TLS         bool
}

// ErrInvalidRouter reports router data that cannot be placed in the graph.
var ErrInvalidRouter = errors.New("invalid router")

// ErrInvalidEntryPoint reports entrypoint data that cannot be placed in the graph.
var ErrInvalidEntryPoint = errors.New("invalid entrypoint")

// ErrInvalidMiddleware reports middleware data that cannot be listed with the graph.
var ErrInvalidMiddleware = errors.New("invalid middleware")

// ErrInvalidService reports service data that cannot be placed in the graph.
var ErrInvalidService = errors.New("invalid service")

// Routing is everything the graph is built from: what Traefik reports, plus
// what only the operator knows.
type Routing struct {
	Routers     []Router
	EntryPoints []EntryPoint
	Middlewares []Middleware
	Services    []Service

	PublicEntryPoints []string // operator-declared internet-facing entrypoints
}

// EntryPoint is the routing information the graph needs about a Traefik entrypoint.
type EntryPoint struct {
	Name        string
	Address     string
	Middlewares []string // as configured: unqualified names are not yet tied to a provider
	RedirectTo  string   // entrypoint every request is redirected to; empty if none
	// RedirectScheme is the scheme of that redirect, as Traefik reports it
	// (its default is https).
	RedirectScheme string
	Request        RequestOptions // how the entrypoint changes a request before routing it
	// DeniedEncodedCharacters are the characters a root router on the
	// entrypoint rejects percent-encoded in the path (http.encodedCharacters).
	DeniedEncodedCharacters []byte
}

// Build constructs the routing graph from the given routing data.
func Build(routing Routing) (Graph, error) {
	if err := validate(routing); err != nil {
		return Graph{}, err
	}
	routers := routing.Routers
	known := lo.SliceToMap(routers, func(r Router) (string, bool) { return r.Name, true })
	edges := lo.FlatMap(routers, func(r Router, _ int) []Edge { return routerEdges(r, known) })
	routingNodes := withEffectiveHosts(nodes(routers, edges, routing), parentsOf(edges))
	listed := middlewares(routing)
	orders := routerOrders(routers)
	view := newExposureView(routingNodes, edges, listed, orders)
	return Graph{
		Nodes:        withWays(routingNodes, view.ways),
		Edges:        edges,
		Middlewares:  listed,
		RouterOrders: orders,
		ChildOrders:  childOrders(routers),
		Findings:     findings(routingNodes, view),
	}, nil
}

// validate checks what the graph relies on: names are unique per kind.
func validate(routing Routing) error {
	routerNames := lo.Map(routing.Routers, func(r Router, _ int) string { return r.Name })
	entryPointNames := lo.Map(routing.EntryPoints, func(ep EntryPoint, _ int) string { return ep.Name })
	middlewareNames := lo.Map(routing.Middlewares, func(m Middleware, _ int) string { return m.Name })
	serviceNames := lo.Map(routing.Services, func(s Service, _ int) string { return s.Name })
	return cmp.Or(
		validateNames(routerNames, "router", ErrInvalidRouter),
		validateNames(entryPointNames, "entrypoint", ErrInvalidEntryPoint),
		validateNames(middlewareNames, "middleware", ErrInvalidMiddleware),
		validateNames(serviceNames, "service", ErrInvalidService),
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
// listed entrypoints and services nothing connects (open ports without
// routers, unused services).
func nodes(routers []Router, edges []Edge, routing Routing) []Node {
	endpoints := endpointIDs(edges)
	listed := listedNodes(routing)
	entryPoints := lo.KeyBy(routing.EntryPoints, func(ep EntryPoint) string { return ep.Name })
	routerNodes := lo.Map(routers, func(r Router, _ int) Node { return routerNode(r, entryPoints) })
	all := slices.Concat(routerNodes, endpointNodes(endpoints, listed), unconnectedNodes(endpoints, listed))
	return markPlaceholder(all, edges)
}

// listedNodes are the nodes of the entrypoints and services Traefik lists, with their data.
func listedNodes(routing Routing) []Node {
	return slices.Concat(
		lo.Map(routing.EntryPoints, func(ep EntryPoint, _ int) Node { return entryPointNode(ep, routing) }),
		lo.Map(routing.Services, func(s Service, _ int) Node { return serviceNode(s) }),
	)
}

// endpointIDs are the non-router nodes the edges connect, each once, in first-seen order.
func endpointIDs(edges []Edge) []NodeID {
	ids := lo.FlatMap(edges, func(e Edge, _ int) []NodeID { return []NodeID{e.From, e.To} })
	return lo.Filter(lo.Uniq(ids), func(id NodeID, _ int) bool { return id.Kind != KindRouter })
}

// endpointNodes are the nodes of endpoints; listed ones carry their data.
func endpointNodes(endpoints []NodeID, listed []Node) []Node {
	listedByID := lo.KeyBy(listed, func(n Node) NodeID { return n.ID })
	return lo.Map(endpoints, func(id NodeID, _ int) Node { return lo.ValueOr(listedByID, id, Node{ID: id}) })
}

// unconnectedNodes are the listed nodes no edge connects.
func unconnectedNodes(connected []NodeID, listed []Node) []Node {
	isConnected := lo.Keyify(connected)
	return lo.Filter(listed, func(n Node, _ int) bool {
		_, found := isConnected[n.ID]
		return !found
	})
}

func routerNode(r Router, entryPoints map[string]EntryPoint) Node {
	return Node{
		ID:                    routerID(r),
		Middlewares:           slices.Clone(r.Middlewares),
		EntryPointMiddlewares: EntryPointMiddlewareCount(r, entryPoints),
		Status:                r.Status,
		Errors:                slices.Clone(r.Errors),
		Rule:                  r.Rule,
		RuleError:             ruleError(r),
		Hosts:                 hostsOf(r),
		Paths:                 pathsOf(r),
		Priority:              r.Priority,
		PriorityIsRuleLength:  isRuleLength(r),
		TLS:                   r.TLS,
		EntryPointRedirect:    isEntryPointRedirect(r, entryPoints),
	}
}

// isRuleLength reports whether r's priority is its rule's length, which is
// what Traefik uses when none is set: len, so bytes.
func isRuleLength(r Router) bool {
	return r.Rule != "" && r.Priority == int64(len(r.Rule))
}

// isEntryPointRedirect reports whether r is the router Traefik generates for
// one of its entrypoints' redirect.
func isEntryPointRedirect(r Router, entryPoints map[string]EntryPoint) bool {
	return lo.SomeBy(r.EntryPoints, func(name string) bool {
		entryPoint, isListed := entryPoints[name]
		return isListed && entryPoint.RedirectTo != "" && RedirectRouterName(entryPoint) == r.Name
	})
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
	return []Edge{{From: routerID(r), To: serviceID(r.Service)}}
}

func routerID(r Router) NodeID {
	return NodeID{Kind: KindRouter, Name: r.Name}
}

// RedirectRouterName is the name of the internal router Traefik creates for
// the entrypoint's redirect (v3.8.1 pkg/provider/traefik/internal.go).
func RedirectRouterName(entryPoint EntryPoint) string {
	return traefikNormalized(entryPoint.Name+"-to-"+entryPoint.RedirectTo) + "@internal"
}
