package graph

import (
	"cmp"
	"maps"
	"slices"
	"strings"

	"github.com/samber/lo"
)

// RouterOrder is the order in which one entrypoint tries its routers on a
// request: Traefik keeps one list per entrypoint for TLS routers and one for
// the others, and the first router whose rule matches wins.
type RouterOrder struct {
	EntryPoint string
	TLS        bool
	Routers    []string // highest effective priority first
	Ties       []Tie    // pairs whose relative order Traefik leaves undefined
	// PrecedenceTies are pairs of equal priority from different providers,
	// ordered by the assumed default providers.precedence.
	PrecedenceTies []Tie
}

// ChildOrder is the order in which a parent router tries its children,
// once the parent's rule matched; ties as in RouterOrder.
type ChildOrder struct {
	Parent         string
	Routers        []string
	Ties           []Tie
	PrecedenceTies []Tie
}

// Tie is two routers of equal priority that may match the same request.
type Tie struct {
	First, Second string
}

// Handler identifies one of the handlers Traefik builds per entrypoint: one
// for its TLS routers, one for the others.
type Handler struct {
	EntryPoint string
	TLS        bool
}

// routerOrders are the router orders of every handler the routers use.
func routerOrders(routers []Router) []RouterOrder {
	byHandler := lo.GroupBy(handlerRouters(routers), handlerOf)
	handlers := slices.SortedFunc(maps.Keys(byHandler), byEntryPointThenPlainFirst)
	return lo.Map(handlers, func(handler Handler, _ int) RouterOrder {
		return RouterOrderOf(handler, byHandler[handler])
	})
}

// handlerRouters are the routers in entrypoint handlers, each once per
// entrypoint, on just that entrypoint.
func handlerRouters(routers []Router) []Router {
	rootRouters := lo.Filter(routers, func(r Router, _ int) bool { return isInEntryPointHandler(r) })
	return lo.FlatMap(rootRouters, entryPointCopies)
}

// isInEntryPointHandler reports whether Traefik adds r to its entrypoints'
// handlers: disabled routers are left out, child routers go into their
// parent's handler instead.
func isInEntryPointHandler(r Router) bool {
	return !IsLeftOutAsRoot(r.Status) && len(r.Parents) == 0
}

// entryPointCopies is r once per entrypoint, each on just that entrypoint.
func entryPointCopies(r Router, _ int) []Router {
	return lo.Map(r.EntryPoints, func(entryPoint string, _ int) Router {
		copied := r
		copied.EntryPoints = []string{entryPoint}
		return copied
	})
}

func handlerOf(r Router) Handler {
	return Handler{EntryPoint: r.EntryPoints[0], TLS: r.TLS}
}

func byEntryPointThenPlainFirst(a, b Handler) int {
	return cmp.Or(cmp.Compare(a.EntryPoint, b.EntryPoint), compareBool(a.TLS, b.TLS))
}

func compareBool(a, b bool) int {
	return cmp.Compare(lo.Ternary(a, 1, 0), lo.Ternary(b, 1, 0))
}

// RouterOrderOf is the order in which handler tries routers, e.g. the
// children of a parent it passed.
func RouterOrderOf(handler Handler, routers []Router) RouterOrder {
	tried := triedInOrder(routers)
	return RouterOrder{
		EntryPoint: handler.EntryPoint, TLS: handler.TLS,
		Routers: tried.names, Ties: tried.ties, PrecedenceTies: tried.precedenceTies,
	}
}

// childOrders are, per parent, the children Traefik adds to the parent's
// muxer: only those without errors (router.go, buildChildRoutersMuxer).
func childOrders(routers []Router) []ChildOrder {
	byParent := lo.GroupBy(lo.FlatMap(routers, parentCopies), func(r Router) string { return r.Parents[0] })
	return lo.Map(slices.Sorted(maps.Keys(byParent)), func(parent string, _ int) ChildOrder {
		tried := triedInOrder(byParent[parent])
		return ChildOrder{Parent: parent, Routers: tried.names, Ties: tried.ties, PrecedenceTies: tried.precedenceTies}
	})
}

// parentCopies is child r once per parent, each with just that parent; none
// if Traefik leaves r out of its parents' muxers.
func parentCopies(r Router, _ int) []Router {
	if IsLeftOutAsChild(r.Status) {
		return nil
	}
	return lo.Map(r.Parents, func(parent string, _ int) Router {
		copied := r
		copied.Parents = []string{parent}
		return copied
	})
}

// order is routers as one handler tries them, with the pairs whose order
// Traefik leaves undefined and those only provider precedence decides.
type order struct {
	names                []string
	ties, precedenceTies []Tie
}

func triedInOrder(routers []Router) order {
	sorted := slices.SortedFunc(slices.Values(routers), byPriorityThenName)
	undefined, byPrecedence := lo.FilterReject(competingPairs(sorted), func(p routerPair, _ int) bool {
		return providerRank(p.first.Provider) == providerRank(p.second.Provider)
	})
	return order{
		names:          lo.Map(sorted, func(r Router, _ int) string { return r.Name }),
		ties:           lo.Map(undefined, toTie),
		precedenceTies: lo.Map(byPrecedence, toTie),
	}
}

// byPriorityThenName is Traefik's order, made deterministic by name where
// Traefik's is undefined.
func byPriorityThenName(a, b Router) int {
	return cmp.Or(byPriority(a, b), cmp.Compare(a.Name, b.Name))
}

// byPriority is Traefik's order: highest priority first, equal priorities by
// provider precedence.
func byPriority(a, b Router) int {
	return cmp.Or(cmp.Compare(b.Priority, a.Priority), cmp.Compare(providerRank(b.Provider), providerRank(a.Provider)))
}

type routerPair struct {
	first, second Router
}

// competingPairs are the pairs among routers, sorted byPriority, that have
// equal priority and whose rules may match the same host: only the provider
// precedence, if anything, decides which one Traefik tries first.
func competingPairs(sorted []Router) []routerPair {
	hosts := lo.Map(sorted, func(r Router, _ int) Hosts { return hostsOf(r) })
	var found []routerPair
	for i, first := range sorted {
		for j := i + 1; j < len(sorted) && first.Priority == sorted[j].Priority; j++ {
			if canOverlap(hosts[i], hosts[j]) {
				found = append(found, routerPair{first: first, second: sorted[j]})
			}
		}
	}
	return found
}

func toTie(p routerPair, _ int) Tie {
	return Tie{First: p.first.Name, Second: p.second.Name}
}

// canOverlap reports whether some request host may match both a and b.
func canOverlap(a, b Hosts) bool {
	return isVague(a) || isVague(b) ||
		slices.ContainsFunc(a.Names, func(name string) bool { return slices.Contains(b.Names, name) })
}

// isVague reports whether h names no exact set of hosts to compare: it
// matches any host, uses patterns or wildcards, or is empty because the rule
// wasn't read.
func isVague(h Hosts) bool {
	isUnread := len(h.Names) == 0 && len(h.Patterns) == 0 && !h.Any
	hasWildcard := slices.ContainsFunc(h.Names, func(name string) bool { return strings.Contains(name, "*") })
	return h.Any || len(h.Patterns) > 0 || hasWildcard || isUnread
}

// HandlerOrder is the order in which handler tries its routers.
func HandlerOrder(routers []Router, handler Handler) RouterOrder {
	return RouterOrderOf(handler, lo.Filter(handlerRouters(routers), func(r Router, _ int) bool { return handlerOf(r) == handler }))
}
