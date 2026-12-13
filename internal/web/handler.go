// Package web serves the routing graph over HTTP.
package web

import (
	"cmp"
	"context"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Snapshot is Traefik's routing at one moment and the graph built from it.
type Snapshot struct {
	Routing graph.Routing
	Graph   graph.Graph
}

// Source supplies the current snapshot.
type Source func(context.Context) (Snapshot, error)

// Options configure the handler.
type Options struct {
	// FetchTimeout bounds how long one request may spend getting the graph.
	FetchTimeout time.Duration
	// AllowedHosts are the host names (without port) requests may be addressed to.
	AllowedHosts []string
}

// NewHandler returns the HTTP handler of the application.
func NewHandler(source Source, logger *slog.Logger, opts Options) http.Handler {
	shared := &sharedSource{source: source, timeout: opts.FetchTimeout}
	mux := http.NewServeMux()
	mux.Handle("GET /api/graph", graphHandler(shared, logger, opts.FetchTimeout))
	mux.Handle("GET /api/trace", traceHandler(shared, logger, opts.FetchTimeout))
	registerUI(mux)
	return withSecurityHeaders(withAllowedHosts(opts.AllowedHosts, mux))
}

// graphHandler serves the routing graph as JSON. One deadline covers the whole
// fetch (possibly many Traefik pages), so a slow Traefik ends in a 502 instead
// of a dropped connection.
func graphHandler(shared *sharedSource, logger *slog.Logger, fetchTimeout time.Duration) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if snapshot, isFetched := snapshotOrBadGateway(w, r, shared, logger, fetchTimeout); isFetched {
			writeJSON(w, r, logger, toResponse(snapshot.Graph))
		}
	}
}

// snapshotOrBadGateway is the routing fetched within fetchTimeout, or false
// once it has answered 502.
func snapshotOrBadGateway(w http.ResponseWriter, r *http.Request, shared *sharedSource, logger *slog.Logger, fetchTimeout time.Duration) (Snapshot, bool) {
	ctx, cancel := context.WithTimeout(r.Context(), fetchTimeout)
	defer cancel()
	snapshot, err := shared.get(ctx)
	if err != nil {
		// Details (hostnames, ports) stay in the server log.
		logger.ErrorContext(r.Context(), "fetch routing", "error", err)
		http.Error(w, "routing data unavailable", http.StatusBadGateway)
		return Snapshot{}, false
	}
	return snapshot, true
}

// withAllowedHosts rejects requests addressed to any other host name. Binding
// to localhost is not enough: via DNS rebinding a web page the operator visits
// can make the browser send it requests and read the answers.
func withAllowedHosts(allowed []string, next http.Handler) http.Handler {
	allowedHosts := lo.Keyify(lo.Map(allowed, func(h string, _ int) string { return strings.ToLower(h) }))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, isAllowed := allowedHosts[hostname(r.Host)]; !isAllowed {
			http.Error(w, "host not allowed", http.StatusMisdirectedRequest)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// hostname strips the port and IPv6 brackets: "[::1]:9000" -> "::1".
func hostname(hostport string) string {
	host, _, err := net.SplitHostPort(hostport)
	if err != nil {
		host = hostport // no port
	}
	return strings.ToLower(strings.Trim(host, "[]"))
}

// withSecurityHeaders sets headers on every response, errors included
// (docs/threat-model.md): nothing loads unless allowed, and only from our own
// origin (no inline or foreign scripts); no framing, MIME sniffing, referrer,
// cross-origin window or resource access, powerful browser features, or
// caching of routing topology.
func withSecurityHeaders(next http.Handler) http.Handler {
	headers := map[string]string{
		"Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; " +
			"object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
		"X-Content-Type-Options":       "nosniff",
		"Referrer-Policy":              "no-referrer",
		"Cache-Control":                "no-store",
		"Cross-Origin-Opener-Policy":   "same-origin",
		"Cross-Origin-Resource-Policy": "same-origin",
		"Permissions-Policy":           "camera=(), microphone=(), geolocation=(), usb=(), payment=(), display-capture=()",
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for name, value := range headers {
			w.Header().Set(name, value)
		}
		next.ServeHTTP(w, r)
	})
}

// graphResponse is the JSON form of the graph; the domain stays free of
// serialization concerns.
type graphResponse struct {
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
	ID          string   `json:"id"`
	Kind        string   `json:"kind"`
	Name        string   `json:"name"`
	Middlewares []string `json:"middlewares,omitempty"`
	// EntryPointMiddlewares counts the leading Middlewares the entrypoint prepends.
	EntryPointMiddlewares int      `json:"entryPointMiddlewares,omitempty"`
	Address               string   `json:"address,omitempty"`
	RedirectTo            string   `json:"redirectTo,omitempty"`
	Zone                  string   `json:"zone,omitempty"`
	ZoneSource            string   `json:"zoneSource,omitempty"`
	Servers               []string `json:"servers,omitempty"`
	Status                string   `json:"status,omitempty"`
	Errors                []string `json:"errors,omitempty"`
	Rule                  string   `json:"rule,omitempty"`
	RuleError             string   `json:"ruleError,omitempty"`
	Priority              string   `json:"priority,omitempty"` // a string: JSON numbers lose precision near MaxInt64
	TLS                   bool     `json:"tls,omitempty"`
	hostsResponse
	Paths        []string `json:"paths,omitempty"`
	PathPatterns []string `json:"pathPatterns,omitempty"`
	AnyPath      bool     `json:"anyPath,omitempty"`
	// EffectiveHosts are a child router's hosts as its parents narrow them; sent even when empty.
	EffectiveHosts *hostsResponse `json:"effectiveHosts,omitempty"`
	Ways           []wayResponse  `json:"ways,omitempty"`
	// EntryPointRedirect marks the router Traefik generates for an entrypoint's redirect.
	EntryPointRedirect bool `json:"entryPointRedirect,omitempty"`
}

type wayResponse struct {
	EntryPoint string `json:"entryPoint"`
	Guard      string `json:"guard"` // "none", "login" or "redirect"
}

// hostsResponse are a router's hosts, inlined into the object that embeds it.
type hostsResponse struct {
	Hosts        []string `json:"hosts,omitempty"`
	HostPatterns []string `json:"hostPatterns,omitempty"`
	AnyHost      bool     `json:"anyHost,omitempty"`
}

type middlewareResponse struct {
	Name         string   `json:"name"`
	Type         string   `json:"type"`
	Status       string   `json:"status,omitempty"`
	SourceRanges []string `json:"sourceRanges,omitempty"`
	Chain        []string `json:"chain,omitempty"`
	Role         string   `json:"role,omitempty"`
}

type routerOrderResponse struct {
	EntryPoint string        `json:"entryPoint"`
	TLS        bool          `json:"tls,omitempty"`
	Routers    []string      `json:"routers"`
	Ties       []tieResponse `json:"ties,omitempty"`
	// PrecedenceTies are decided by the assumed default providers.precedence.
	PrecedenceTies []tieResponse `json:"precedenceTies,omitempty"`
}

type childOrderResponse struct {
	Parent         string        `json:"parent"`
	Routers        []string      `json:"routers"`
	Ties           []tieResponse `json:"ties,omitempty"`
	PrecedenceTies []tieResponse `json:"precedenceTies,omitempty"`
}

type tieResponse struct {
	First  string `json:"first"`
	Second string `json:"second"`
}

type findingResponse struct {
	Check  string `json:"check,omitempty"`
	Level  string `json:"level"`
	Node   string `json:"node"`
	Router string `json:"router,omitempty"`
	hostsResponse
	Title  string `json:"title"`
	Detail string `json:"detail,omitempty"`
}

type edgeResponse struct {
	From string `json:"from"`
	To   string `json:"to"`
}

func toResponse(routingGraph graph.Graph) graphResponse {
	return graphResponse{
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
		Kind:                  string(n.ID.Kind),
		Name:                  n.ID.Name,
		Middlewares:           n.Middlewares,
		EntryPointMiddlewares: n.EntryPointMiddlewares,
		Address:               n.Address,
		RedirectTo:            entryPointID(n.RedirectTo),
		Zone:                  string(n.Zone),
		ZoneSource:            string(n.ZoneSource),
		Servers:               n.Servers,
		Status:                string(n.Status),
		Errors:                n.Errors,
		Rule:                  n.Rule,
		RuleError:             n.RuleError,
		Priority:              priorityText(n.Priority),
		TLS:                   n.TLS,
		hostsResponse:         toHostsResponse(n.Hosts),
		EffectiveHosts:        toEffectiveHostsResponse(n.EffectiveHosts),
		Paths:                 n.Paths.Values,
		PathPatterns:          n.Paths.Patterns,
		AnyPath:               n.Paths.Any,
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
	return wayResponse{EntryPoint: entryPointID(way.EntryPoint), Guard: cmp.Or(string(way.Guard), "none")}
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
		Name: m.Name, Type: m.Type, Status: string(m.Status), SourceRanges: m.SourceRanges, Chain: m.Chain,
		Role: string(m.Role),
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
		Check:         string(f.Check),
		Level:         string(f.Level),
		Node:          f.Node.String(),
		Router:        f.Router,
		hostsResponse: toHostsResponse(f.Hosts),
		Title:         f.Title,
		Detail:        f.Detail,
	}
}

func writeJSON(w http.ResponseWriter, r *http.Request, logger *slog.Logger, response any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(response); err != nil {
		// Headers are sent already; all we can do is record it.
		logger.WarnContext(r.Context(), "write response", "error", err)
	}
}

// priorityText is a router's priority as decimal text; none (0) stays empty.
func priorityText(priority int64) string {
	if priority == 0 {
		return ""
	}
	return strconv.FormatInt(priority, 10)
}
