package graph

import (
	"errors"
	"net/url"
	"slices"

	"github.com/samber/lo"
)

// Outcome is what happens to a traced request.
type Outcome string

// Outcomes of TraceRequest.
const (
	OutcomeRouted   Outcome = "routed"    // a router hands the request to its service
	OutcomeNotFound Outcome = "not found" // no router, or no child of the parent passed last, matches: 404
	// OutcomeRedirected: a redirect middleware in the router's chain answers,
	// unless its condition (not read) lets the request pass. The next hop
	// follows an entrypoint redirect; other redirects aren't followed.
	OutcomeRedirected Outcome = "redirected"
	// OutcomeAmbiguous: routers whose order Traefik leaves undefined both match.
	OutcomeAmbiguous Outcome = "ambiguous"
	// OutcomeRedirectLoop: an entrypoint redirect sends the request back to a
	// handler it already passed.
	OutcomeRedirectLoop Outcome = "redirect loop"
	// OutcomeRejected: a middleware answers with an error status instead of
	// passing the request on, e.g. 400 for a path it can't rewrite cleanly.
	OutcomeRejected Outcome = "rejected"
)

// RouterStep is a router a traced request passes, with its own middlewares.
type RouterStep struct {
	Name        string
	Middlewares []string
}

// ErrUnknownEntryPoint reports a traced entrypoint Traefik doesn't list.
var ErrUnknownEntryPoint = errors.New("unknown entrypoint")

// Trace is the path a request takes through Traefik's routing.
type Trace struct {
	EntryPoint string
	TLS        bool // the client connected with TLS (https), so only TLS routers are tried
	Outcome    Outcome
	// Candidates are routers tried before one of Routers whose rules a URL
	// can't decide (headers, method, client address): any may take the
	// request instead.
	Candidates []string
	Tied       []string // OutcomeAmbiguous: the matching routers Traefik tries in undefined order
	// PrecedenceOver are routers of equal priority that may match too, but
	// one of Routers comes first only by the assumed default providers.precedence.
	PrecedenceOver []string
	// EntryPointMiddlewares run first: the entrypoint prepends them to the
	// chain of the router it hands the request to.
	EntryPointMiddlewares []string
	Routers               []RouterStep // the routers the request passes, outermost parent first
	RedirectedBy          string       // OutcomeRedirected: the first redirect middleware of the last router's chain
	RejectedBy            string       // OutcomeRejected: the middleware that answers
	// DeniedEncodedCharacter is OutcomeRejected by the entrypoint instead:
	// the escape in the path it denies, e.g. %2F.
	DeniedEncodedCharacter string
	Service                string
	Servers                []string
}

// TraceRequest is the path a request for rawURL takes when it arrives on the
// given entrypoint, one Trace per entrypoint it passes. It only parses rawURL,
// never requests it.
func TraceRequest(routing Routing, entryPoint, rawURL string) ([]Trace, error) {
	if !isListed(entryPoint, routing.EntryPoints) {
		return nil, ErrUnknownEntryPoint
	}
	requestURL, err := parseHTTPURL(rawURL)
	if err != nil {
		return nil, err
	}
	return traceHops(routing, handlerKey{entryPoint: entryPoint, tls: isTLSScheme(requestURL.Scheme)}, *requestURL), nil
}

// traceHops is the trace of a request for requestURL through each entrypoint
// it passes, starting with handler: an entrypoint redirect sends the client
// on to its target entrypoint with the URL as it sent it (v3.8.1 redirect
// rawURL: the request URI), where that entrypoint's request options apply.
func traceHops(routing Routing, handler handlerKey, requestURL url.URL) []Trace {
	entryPoints := lo.KeyBy(routing.EntryPoints, func(ep EntryPoint) string { return ep.Name })
	var hops []Trace
	for {
		hops = append(hops, traceOn(routing, handler, arrivedOn(handler, requestURL, entryPoints)))
		next, redirected := entryPointRedirect(hops[len(hops)-1], entryPoints)
		if !redirected {
			return hops
		}
		if hasPassed(hops, next) {
			hops[len(hops)-1].Outcome = OutcomeRedirectLoop
			return hops
		}
		handler = next
	}
}

// arrivedOn is the request for requestURL as the routers of handler see it.
func arrivedOn(handler handlerKey, requestURL url.URL, entryPoints map[string]EntryPoint) routedRequest {
	request := arrivedAs(requestURL, entryPoints[handler.entryPoint].Request)
	request.TLS = handler.tls
	return request
}

// hasPassed reports whether one of hops went through handler.
func hasPassed(hops []Trace, handler handlerKey) bool {
	return slices.ContainsFunc(hops, func(hop Trace) bool {
		return hop.EntryPoint == handler.entryPoint && hop.TLS == handler.tls
	})
}

// entryPointRedirect is the handler hop sends the request on to, if the
// router that took it is its entrypoint's redirect to a listed entrypoint
// and redirected it.
func entryPointRedirect(hop Trace, entryPoints map[string]EntryPoint) (handlerKey, bool) {
	from := entryPoints[hop.EntryPoint]
	_, isTargetListed := entryPoints[from.RedirectTo]
	isRedirect := isTargetListed && hop.Outcome == OutcomeRedirected &&
		slices.Equal(routerNames(hop.Routers), []string{redirectRouterName(from)})
	return handlerKey{entryPoint: from.RedirectTo, tls: isTLSScheme(from.RedirectScheme)}, isRedirect
}

// redirectRouterName is the name of the internal router Traefik creates for
// the entrypoint's redirect (v3.8.1 pkg/provider/traefik/internal.go).
func redirectRouterName(entryPoint EntryPoint) string {
	return traefikNormalized(entryPoint.Name+"-to-"+entryPoint.RedirectTo) + "@internal"
}

// isListed reports whether Traefik lists an entrypoint with that name.
func isListed(entryPoint string, listed []EntryPoint) bool {
	return slices.ContainsFunc(listed, func(ep EntryPoint) bool { return ep.Name == entryPoint })
}

// triedRouter is a router the handler tries, with its verdict on the request.
type triedRouter struct {
	Router
	verdict Verdict
}

// traceOn is the path request takes through the handler. In each router order,
// starting with the handler's, the first router that matches takes it, unless
// its order with another matching one is undefined; a parent router hands it
// on to the order of its children.
func traceOn(routing Routing, handler handlerKey, request routedRequest) Trace {
	trace := Trace{EntryPoint: handler.entryPoint, TLS: handler.tls, Outcome: OutcomeNotFound}
	order := handlerOrder(routing.Routers, handler)
	for {
		won, found := contestIn(order, routing.Routers, request.Request)
		trace.Candidates = lo.Uniq(slices.Concat(trace.Candidates, won.candidates))
		if !found {
			return trace
		}
		if len(won.tied) > 0 {
			return ambiguous(trace, won)
		}
		var ends bool
		if trace, request, ends = throughWinner(trace, request, won, routing); ends {
			return trace
		}
		order = routerOrder(handler, childrenOf(won.winner, routing.Routers, trace.Routers))
	}
}

// throughWinner is trace and request after the router that won and its
// chain, and whether the trace ends there: a middleware answers, or the
// router isn't a parent that hands the request on to its children.
func throughWinner(trace Trace, request routedRequest, won contest, routing Routing) (Trace, routedRequest, bool) {
	trace = passedThrough(trace, won, routing)
	if escape, denied := deniedOnArrival(trace, request, routing.EntryPoints); denied {
		return deniedBy(trace, escape), request, true
	}
	request, trace.RejectedBy = request.rewrittenBy(runBefore(flattened(won.winner.Middlewares, routing.Middlewares), trace.RedirectedBy), routing.Middlewares)
	switch {
	case trace.RejectedBy != "":
		return rejected(trace), request, true
	case trace.RedirectedBy != "" || !isParent(won.winner, routing.Routers):
		return endingAt(trace, won.winner, routing.Services), request, true
	default:
		return trace, request, false
	}
}

// runBefore are the middlewares of chain that run before the one named, or
// all of them if none is.
func runBefore(chain []string, name string) []string {
	if at := slices.Index(chain, name); at >= 0 {
		return chain[:at]
	}
	return chain
}

// rejected is trace ending in a middleware that answers with an error status.
func rejected(trace Trace) Trace {
	trace.Outcome = OutcomeRejected
	return trace
}

// contestIn is the contest the first router of order that matches req wins;
// without one, only its candidates.
func contestIn(order RouterOrder, routers []Router, req Request) (contest, bool) {
	tried := triedRouters(routers, order, req)
	winner := slices.IndexFunc(tried, func(r triedRouter) bool { return r.verdict == VerdictMatch })
	if winner < 0 {
		return contest{candidates: undecided(tried)}, false
	}
	return contestOf(order, tried, winner), true
}

// contest is how the first matching router won against the others.
type contest struct {
	winner         Router
	candidates     []string // undecidable routers that may be tried before the winner
	tied           []string // matching routers tried in undefined order with the winner
	precedenceOver []string // possibly matching routers the winner beats only by assumed precedence
}

// contestOf is the contest won by tried[winner], the first router that matches.
func contestOf(order RouterOrder, tried []triedRouter, winner int) contest {
	name := tried[winner].Name
	tied := tiedWith(name, order.Ties, tried)
	byPrecedence := tiedWith(name, order.PrecedenceTies, tried[winner+1:])
	return contest{
		winner:         tried[winner].Router,
		candidates:     lo.Uniq(slices.Concat(undecided(tried[:winner]), undecided(tied))),
		tied:           namesWith(tied, VerdictMatch),
		precedenceOver: namesWith(byPrecedence, VerdictMatch, VerdictUndecidable),
	}
}

// handlerOrder is the order in which handler tries its routers.
func handlerOrder(routers []Router, handler handlerKey) RouterOrder {
	order, _ := lo.Find(routerOrders(routers), func(o RouterOrder) bool {
		return o.EntryPoint == handler.entryPoint && o.TLS == handler.tls
	})
	return order
}

// triedRouters are the routers of order, in order, each with its verdict on req.
func triedRouters(routers []Router, order RouterOrder, req Request) []triedRouter {
	byName := lo.KeyBy(routers, func(r Router) string { return r.Name })
	return lo.Map(order.Routers, func(name string, _ int) triedRouter {
		return triedRouter{Router: byName[name], verdict: routerVerdict(byName[name], req)}
	})
}

// routerVerdict is whether r's rule matches req; rules we can't read are undecidable.
func routerVerdict(r Router, req Request) Verdict {
	if r.RuleSyntax == "v2" {
		return VerdictUndecidable
	}
	expr, err := ParseRule(r.Rule)
	if err != nil {
		return VerdictUndecidable
	}
	return Evaluate(expr, req)
}

// undecided are the names of the routers among tried whose verdict is undecidable.
func undecided(tried []triedRouter) []string {
	return namesWith(tried, VerdictUndecidable)
}

// namesWith are the names of the routers among tried with one of the verdicts.
func namesWith(tried []triedRouter, verdicts ...Verdict) []string {
	withVerdict := lo.Filter(tried, func(r triedRouter, _ int) bool { return slices.Contains(verdicts, r.verdict) })
	return lo.Map(withVerdict, func(r triedRouter, _ int) string { return r.Name })
}

// tiedWith are the routers among tried whose order with winner is undefined.
func tiedWith(winner string, ties []Tie, tried []triedRouter) []triedRouter {
	return lo.Filter(tried, func(r triedRouter, _ int) bool {
		return slices.Contains(ties, Tie{First: winner, Second: r.Name}) ||
			slices.Contains(ties, Tie{First: r.Name, Second: winner})
	})
}

// ambiguous is trace ending in routers that match in undefined order.
func ambiguous(trace Trace, won contest) Trace {
	trace.Outcome = OutcomeAmbiguous
	trace.Tied = slices.Concat([]string{won.winner.Name}, won.tied)
	return trace
}

// passedThrough is trace continued through the router that won: its chain,
// as far as its entrypoint prepends it, runs before the router's own.
func passedThrough(trace Trace, won contest, routing Routing) Trace {
	entryPoints := lo.KeyBy(routing.EntryPoints, func(ep EntryPoint) string { return ep.Name })
	prepended := entryPointMiddlewareCount(won.winner, entryPoints)
	step := RouterStep{Name: won.winner.Name, Middlewares: slices.Clone(won.winner.Middlewares[prepended:])}
	trace.EntryPointMiddlewares = slices.Concat(trace.EntryPointMiddlewares, won.winner.Middlewares[:prepended])
	trace.Routers = slices.Concat(trace.Routers, []RouterStep{step})
	trace.PrecedenceOver = slices.Concat(trace.PrecedenceOver, won.precedenceOver)
	trace.RedirectedBy, _ = firstRedirect(flattened(won.winner.Middlewares, routing.Middlewares), routing.Middlewares)
	return trace
}

// endingAt is trace ending in the router that answers: a redirect in its
// chain, or else its service.
func endingAt(trace Trace, last Router, services []Service) Trace {
	service, _ := lo.Find(services, func(s Service) bool { return s.Name == last.Service })
	trace.Outcome = lo.Ternary(trace.RedirectedBy != "", OutcomeRedirected, OutcomeRouted)
	trace.Service = last.Service
	trace.Servers = slices.Clone(service.Servers)
	return trace
}

// childrenOf are the routers in parent's muxer that the request hasn't passed
// yet: Traefik leaves out children with errors, even warnings
// (buildChildRoutersMuxer), and breaks cycles of parentRefs.
func childrenOf(parent Router, routers []Router, passed []RouterStep) []Router {
	return lo.Filter(routers, func(r Router, _ int) bool {
		return r.Status == StatusEnabled && slices.Contains(r.Parents, parent.Name) &&
			!slices.Contains(routerNames(passed), r.Name)
	})
}

// isParent reports whether a router among routers names r as its parent.
func isParent(r Router, routers []Router) bool {
	return slices.ContainsFunc(routers, func(child Router) bool { return slices.Contains(child.Parents, r.Name) })
}

// firstRedirect is the first middleware of chain whose role is redirect.
func firstRedirect(chain []string, listed []Middleware) (string, bool) {
	roles := lo.SliceToMap(listed, func(m Middleware) (string, Role) { return m.Name, roleOf(m.Type) })
	return lo.Find(chain, func(name string) bool { return roles[name] == RoleRedirect })
}

func routerNames(steps []RouterStep) []string {
	return lo.Map(steps, func(step RouterStep, _ int) string { return step.Name })
}
