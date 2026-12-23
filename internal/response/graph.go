// Package response shapes the routing graph and traces into the JSON the UI
// reads. It is pure, so the HTTP adapter and the WebAssembly entry share it.
// The UI's TypeScript types are generated from its types.
package response

//go:generate go run -C ../.. ./cmd/apitypes

import (
	"cmp"
	"strconv"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Graph is the JSON form of the graph; the domain stays free of
// serialization concerns.
type Graph struct {
	Nodes       []nodeResponse       `json:"nodes"`
	Edges       []edgeResponse       `json:"edges"`
	Middlewares []middlewareResponse `json:"middlewares,omitempty"`
	// RouterOrders lists, per entrypoint and TLS, the order routers are tried in.
	RouterOrders []routerOrderResponse `json:"routerOrders,omitempty"`
	// ChildOrders lists, per parent router, the order its children are tried in.
	ChildOrders []childOrderResponse `json:"childOrders,omitempty"`
	Findings    []findingResponse    `json:"findings,omitempty"`
}

type nodeResponse struct {
	ID          string     `json:"id"`
	Kind        graph.Kind `json:"kind"`
	Name        string     `json:"name"`
	Middlewares []string   `json:"middlewares,omitempty"`
	// EntryPointMiddlewares counts the leading Middlewares the entrypoint prepends.
	EntryPointMiddlewares int              `json:"entryPointMiddlewares,omitempty"`
	Address               string           `json:"address,omitempty"`
	RedirectTo            string           `json:"redirectTo,omitempty"`
	Zone                  graph.Zone       `json:"zone,omitempty"`
	ZoneSource            graph.ZoneSource `json:"zoneSource,omitempty"`
	serviceResponse
	Status    graph.Status `json:"status,omitempty"`
	Errors    []string     `json:"errors,omitempty"`
	Rule      string       `json:"rule,omitempty"`
	RuleError string       `json:"ruleError,omitempty"`
	// Priority is decimal text, as a JSON number loses precision near
	// MaxInt64; it is shown only, the order comes from RouterOrders.
	Priority string `json:"priority,omitempty"`
	// PriorityIsRuleLength marks a priority equal to the rule's length,
	// Traefik's default; whether it was set, Traefik's API doesn't say.
	PriorityIsRuleLength bool `json:"priorityIsRuleLength,omitempty"`
	TLS                  bool `json:"tls,omitempty"`
	hostsResponse
	pathsResponse
	// EffectiveHosts are a child router's hosts as its parents narrow them;
	// sent even when empty: none named and not any host means no request
	// reaches the child.
	EffectiveHosts *hostsResponse `json:"effectiveHosts,omitempty"`
	Ways           []wayResponse  `json:"ways,omitempty"`
	// EntryPointRedirect marks the router Traefik generates for an entrypoint's redirect.
	EntryPointRedirect bool `json:"entryPointRedirect,omitempty"`
}

// serviceResponse is what only services carry, inlined into their node.
type serviceResponse struct {
	Servers     []string `json:"servers,omitempty"`
	Placeholder bool     `json:"placeholder,omitempty"` // no request ever reaches it
}

// wayResponse is an entrypoint a request reaches a router's service through,
// and what first stops it there.
type wayResponse struct {
	EntryPoint string   `json:"entryPoint"`
	Guard      wayGuard `json:"guard"`
}

// wayGuard is a graph.Guard as the UI reads it, none spelled out. Its
// constants list the values the UI accepts: its types are generated from them.
type wayGuard string

const (
	guardNone     wayGuard = "none"
	guardLogin             = wayGuard(graph.GuardLogin)
	guardRedirect          = wayGuard(graph.GuardRedirect)
)

// hostsResponse are a router's hosts, inlined into the object that embeds it.
type hostsResponse struct {
	Hosts        []string `json:"hosts,omitempty"`
	HostPatterns []string `json:"hostPatterns,omitempty"`
	AnyHost      bool     `json:"anyHost,omitempty"`
}

// pathsResponse are a router's paths, inlined into its node.
type pathsResponse struct {
	Paths        []string `json:"paths,omitempty"`
	PathPatterns []string `json:"pathPatterns,omitempty"`
	AnyPath      bool     `json:"anyPath,omitempty"`
}

type middlewareResponse struct {
	Name         string       `json:"name"`
	Type         string       `json:"type"`
	Status       graph.Status `json:"status,omitempty"`
	SourceRanges []string     `json:"sourceRanges,omitempty"`
	Chain        []string     `json:"chain,omitempty"`
	Role         graph.Role   `json:"role,omitempty"`
}

// routerOrderResponse is the order an entrypoint tries its plain or its TLS
// root routers in. Ties are pairs Traefik leaves in undefined order.
type routerOrderResponse struct {
	EntryPoint string        `json:"entryPoint"`
	TLS        bool          `json:"tls,omitempty"`
	Routers    []string      `json:"routers"`
	Ties       []tieResponse `json:"ties,omitempty"`
	// PrecedenceTies are decided by the assumed default providers.precedence.
	PrecedenceTies []tieResponse `json:"precedenceTies,omitempty"`
}

// childOrderResponse is the order a parent router tries its children in, once
// its own rule matched; ties as in routerOrderResponse.
type childOrderResponse struct {
	Parent         string        `json:"parent"`
	Routers        []string      `json:"routers"`
	Ties           []tieResponse `json:"ties,omitempty"`
	PrecedenceTies []tieResponse `json:"precedenceTies,omitempty"`
}

// tieResponse is two routers of equal priority that may match the same request.
type tieResponse struct {
	First  string `json:"first"`
	Second string `json:"second"`
}

// findingResponse is something an operator should look at, about the node it
// names; Check tells its kind.
type findingResponse struct {
	Check  graph.Check `json:"check,omitempty"`
	Level  graph.Level `json:"level"`
	Node   string      `json:"node"`
	Router string      `json:"router,omitempty"`
	hostsResponse
	Title  string `json:"title"`
	Detail string `json:"detail,omitempty"`
}

type edgeResponse struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// GraphOf is the JSON form of routingGraph.
func GraphOf(routingGraph graph.Graph) Graph {
	return Graph{
		Nodes:        lo.Map(routingGraph.Nodes, toNodeResponse),
		Edges:        lo.Map(routingGraph.Edges, toEdgeResponse),
		Middlewares:  lo.Map(routingGraph.Middlewares, toMiddlewareResponse),
		RouterOrders: lo.Map(routingGraph.RouterOrders, toRouterOrderResponse),
		ChildOrders:  lo.Map(routingGraph.ChildOrders, toChildOrderResponse),
		Findings:     lo.Map(routingGraph.Findings, toFindingResponse),
	}
}

func toNodeResponse(n graph.Node, _ int) nodeResponse {
	return nodeResponse{
		ID:                    n.ID.String(),
		Kind:                  n.ID.Kind,
		Name:                  n.ID.Name,
		Middlewares:           n.Middlewares,
		EntryPointMiddlewares: n.EntryPointMiddlewares,
		Address:               n.Address,
		RedirectTo:            entryPointID(n.RedirectTo),
		Zone:                  n.Zone,
		ZoneSource:            n.ZoneSource,
		serviceResponse:       serviceResponse{Servers: n.Servers, Placeholder: n.Placeholder},
		Status:                n.Status,
		Errors:                n.Errors,
		Rule:                  n.Rule,
		RuleError:             n.RuleError,
		Priority:              priorityText(n.Priority),
		PriorityIsRuleLength:  n.PriorityIsRuleLength,
		TLS:                   n.TLS,
		hostsResponse:         toHostsResponse(n.Hosts),
		EffectiveHosts:        toEffectiveHostsResponse(n.EffectiveHosts),
		pathsResponse:         pathsResponse{Paths: n.Paths.Values, PathPatterns: n.Paths.Patterns, AnyPath: n.Paths.Any},
		Ways:                  lo.Map(n.Ways, toWayResponse),
		EntryPointRedirect:    n.EntryPointRedirect,
	}
}

func routerID(name string) string {
	return graph.NodeID{Kind: graph.KindRouter, Name: name}.String()
}

func routerIDAt(name string, _ int) string { return routerID(name) }

// serviceID is the node id of the named service; empty stays empty.
func serviceID(name string) string { return optionalNodeID(graph.KindService, name) }

// entryPointID is the node id of the named entrypoint, so the UI never builds
// ids itself; empty stays empty.
func entryPointID(name string) string { return optionalNodeID(graph.KindEntryPoint, name) }

func optionalNodeID(kind graph.Kind, name string) string {
	if name == "" {
		return ""
	}
	return graph.NodeID{Kind: kind, Name: name}.String()
}

func toWayResponse(way graph.Way, _ int) wayResponse {
	return wayResponse{EntryPoint: entryPointID(way.EntryPoint), Guard: cmp.Or(wayGuard(way.Guard), guardNone)}
}

func toHostsResponse(h graph.Hosts) hostsResponse {
	return hostsResponse{Hosts: h.Names, HostPatterns: h.Patterns, AnyHost: h.Any}
}

func toEffectiveHostsResponse(h *graph.Hosts) *hostsResponse {
	if h == nil {
		return nil
	}
	response := toHostsResponse(*h)
	return &response
}

func toEdgeResponse(e graph.Edge, _ int) edgeResponse {
	return edgeResponse{From: e.From.String(), To: e.To.String()}
}

func toMiddlewareResponse(m graph.Middleware, _ int) middlewareResponse {
	return middlewareResponse{
		Name: m.Name, Type: m.Type, Status: m.Status, SourceRanges: m.SourceRanges, Chain: m.Chain, Role: m.Role,
	}
}

func toRouterOrderResponse(o graph.RouterOrder, _ int) routerOrderResponse {
	return routerOrderResponse{
		EntryPoint:     entryPointID(o.EntryPoint),
		TLS:            o.TLS,
		Routers:        lo.Map(o.Routers, routerIDAt),
		Ties:           lo.Map(o.Ties, toTieResponse),
		PrecedenceTies: lo.Map(o.PrecedenceTies, toTieResponse),
	}
}

func toChildOrderResponse(o graph.ChildOrder, _ int) childOrderResponse {
	return childOrderResponse{
		Parent:         routerID(o.Parent),
		Routers:        lo.Map(o.Routers, routerIDAt),
		Ties:           lo.Map(o.Ties, toTieResponse),
		PrecedenceTies: lo.Map(o.PrecedenceTies, toTieResponse),
	}
}

func toTieResponse(t graph.Tie, _ int) tieResponse {
	return tieResponse{First: routerID(t.First), Second: routerID(t.Second)}
}

func toFindingResponse(f graph.Finding, _ int) findingResponse {
	return findingResponse{
		Check:         f.Check,
		Level:         f.Level,
		Node:          f.Node.String(),
		Router:        f.Router,
		hostsResponse: toHostsResponse(f.Hosts),
		Title:         f.Title,
		Detail:        f.Detail,
	}
}

// decimalBase writes priorities as Traefik's API and docs show them.
const decimalBase = 10

// priorityText is a router's priority as decimal text; none (0) stays empty.
func priorityText(priority int64) string {
	if priority == 0 {
		return ""
	}
	return strconv.FormatInt(priority, decimalBase)
}
