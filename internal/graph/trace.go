package graph

import (
	"errors"
	"slices"

	"github.com/samber/lo"
)

// Outcome is what happens to a traced request.
type Outcome string

// Outcomes of TraceRequest.
const (
	OutcomeRouted   Outcome = "routed"    // a router hands the request to its service
	OutcomeNotFound Outcome = "not found" // no router matches: Traefik answers 404
	// OutcomeRedirected: a redirect middleware in the router's chain answers,
	// unless its condition (not read) lets the request pass. The next hop
	// follows an entrypoint redirect; other redirects aren't followed.
	OutcomeRedirected Outcome = "redirected"
	// OutcomeAmbiguous: routers whose order Traefik leaves undefined both match.
	OutcomeAmbiguous Outcome = "ambiguous"
	// OutcomeChildrenNotTraced: a parent router takes the request and hands
	// it to its child routers, which the trace doesn't follow yet.
	OutcomeChildrenNotTraced Outcome = "children not traced"
	// OutcomeRedirectLoop: an entrypoint redirect sends the request back to a
	// handler it already passed.
	OutcomeRedirectLoop Outcome = "redirect loop"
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
	// Candidates are routers tried before Router whose rules a URL can't
	// decide (headers, method, client address): any may take the request instead.
	Candidates []string
	Tied       []string // OutcomeAmbiguous: the matching routers Traefik tries in undefined order
	// PrecedenceOver are routers of equal priority that may match too, but
	// Router comes first only by the assumed default providers.precedence.
	PrecedenceOver []string
	// EntryPointMiddlewares run first: the entrypoint prepends them to the
	// chain of the router it hands the request to.
	EntryPointMiddlewares []string
	Routers               []RouterStep // the routers the request passes, the one that takes it last
	RedirectedBy          string       // OutcomeRedirected: the first redirect middleware of the chain
	Service               string
	Servers               []string
}

// TraceRequest is the path a request for rawURL takes when it arrives on the
// given entrypoint, one Trace per entrypoint it passes. It only parses rawURL,
// never requests it.
func TraceRequest(routing Routing, entryPoint, rawURL string) ([]Trace, error) {
	if !isListed(entryPoint, routing.EntryPoints) {
		return nil, ErrUnknownEntryPoint
	}
	req, err := RequestOf(rawURL, RequestOptions{SanitizePath: true})
	if err != nil {
		return nil, err
	}
	return traceHops(routing, handlerKey{entryPoint: entryPoint, tls: req.TLS}, req), nil
}

// traceHops is the trace of req through each entrypoint it passes, starting
// with handler: an entrypoint redirect sends it on to its target entrypoint.
func traceHops(routing Routing, handler handlerKey, req Request) []Trace {
	entryPoints := lo.KeyBy(routing.EntryPoints, func(ep EntryPoint) string { return ep.Name })
	var hops []Trace
	for {
		hops = append(hops, traceOn(routing, handler, req))
		next, redirected := entryPointRedirect(hops[len(hops)-1], entryPoints)
		if !redirected {
			return hops
		}
		if hasPassed(hops, next) {
			hops[len(hops)-1].Outcome = OutcomeRedirectLoop
			return hops
		}
		handler, req.TLS = next, next.tls
	}
}

// hasPassed reports whether one of hops went through handler.
func hasPassed(hops []Trace, handler handlerKey) bool {
	return slices.ContainsFunc(hops, func(hop Trace) bool {
		return hop.EntryPoint == handler.entryPoint && hop.TLS == handler.tls
	})
}

// entryPointRedirect is the handler hop sends the request on to, if the
// router that took it is its entrypoint's redirect to a listed entrypoint.
func entryPointRedirect(hop Trace, entryPoints map[string]EntryPoint) (handlerKey, bool) {
	from := entryPoints[hop.EntryPoint]
	_, isTargetListed := entryPoints[from.RedirectTo]
	isRedirect := isTargetListed && slices.Equal(routerNames(hop.Routers), []string{redirectRouterName(from)})
	return handlerKey{entryPoint: from.RedirectTo, tls: isTLSScheme(from.RedirectScheme)}, isRedirect
}

// redirectRouterName is the name of the internal router Traefik creates for
// the entrypoint's redirect.
func redirectRouterName(entryPoint EntryPoint) string {
	return entryPoint.Name + "-to-" + entryPoint.RedirectTo + "@internal"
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

// traceOn is the path req takes through the handler: the first router that
// matches takes it, unless its order with another matching one is undefined.
func traceOn(routing Routing, handler handlerKey, req Request) Trace {
	order := handlerOrder(routing.Routers, handler)
	tried := triedRouters(routing.Routers, order, req)
	notFound := Trace{EntryPoint: handler.entryPoint, TLS: handler.tls, Outcome: OutcomeNotFound}
	winner := slices.IndexFunc(tried, func(r triedRouter) bool { return r.verdict == VerdictMatch })
	if winner < 0 {
		notFound.Candidates = undecided(tried)
		return notFound
	}
	won := contestOf(order, tried, winner)
	decided := notFound
	decided.Candidates = won.candidates
	if len(won.tied) > 0 {
		return ambiguous(decided, won)
	}
	decided.PrecedenceOver = won.precedenceOver
	return routedTo(decided, won.winner, routing)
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

// routedTo is trace continued through the router that takes the request.
func routedTo(trace Trace, winner Router, routing Routing) Trace {
	service, _ := lo.Find(routing.Services, func(s Service) bool { return s.Name == winner.Service })
	entryPoints := lo.KeyBy(routing.EntryPoints, func(ep EntryPoint) string { return ep.Name })
	prepended := entryPointMiddlewareCount(winner, entryPoints)
	trace.EntryPointMiddlewares = slices.Clone(winner.Middlewares[:prepended])
	trace.Routers = []RouterStep{{Name: winner.Name, Middlewares: slices.Clone(winner.Middlewares[prepended:])}}
	trace.Service = winner.Service
	trace.Servers = slices.Clone(service.Servers)
	trace.RedirectedBy, _ = firstRedirect(winner.Middlewares, routing.Middlewares)
	trace.Outcome = routedOutcome(winner, trace.RedirectedBy, routing.Routers)
	return trace
}

// routedOutcome is what happens to a request winner takes: a redirect in its
// chain answers before the request reaches a service or child router.
func routedOutcome(winner Router, redirectedBy string, routers []Router) Outcome {
	switch {
	case redirectedBy != "":
		return OutcomeRedirected
	case isParent(winner, routers):
		return OutcomeChildrenNotTraced
	default:
		return OutcomeRouted
	}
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
