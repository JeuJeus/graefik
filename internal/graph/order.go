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
}

// Tie is two routers that may match the same request but have no defined
// order between them.
type Tie struct {
	First, Second string
}

// handlerKey identifies one of the handlers Traefik builds per entrypoint.
type handlerKey struct {
	entryPoint string
	tls        bool
}

// routerOrders are the router orders of every handler the routers use.
func routerOrders(routers []Router) []RouterOrder {
	rootRouters := lo.Filter(routers, func(r Router, _ int) bool { return isInEntryPointHandler(r) })
	byHandler := lo.GroupBy(lo.FlatMap(rootRouters, entryPointCopies), handlerOf)
	handlers := slices.SortedFunc(maps.Keys(byHandler), byEntryPointThenPlainFirst)
	return lo.Map(handlers, func(handler handlerKey, _ int) RouterOrder {
		return routerOrder(handler, byHandler[handler])
	})
}

// isInEntryPointHandler reports whether Traefik adds r to its entrypoints'
// handlers: disabled routers are left out, child routers go into their
// parent's handler instead.
func isInEntryPointHandler(r Router) bool {
	return r.Status != StatusDisabled && len(r.Parents) == 0
}

// entryPointCopies is r once per entrypoint, each on just that entrypoint.
func entryPointCopies(r Router, _ int) []Router {
	return lo.Map(r.EntryPoints, func(entryPoint string, _ int) Router {
		copied := r
		copied.EntryPoints = []string{entryPoint}
		return copied
	})
}

func handlerOf(r Router) handlerKey {
	return handlerKey{entryPoint: r.EntryPoints[0], tls: r.TLS}
}

func byEntryPointThenPlainFirst(a, b handlerKey) int {
	return cmp.Or(cmp.Compare(a.entryPoint, b.entryPoint), compareBool(a.tls, b.tls))
}

func compareBool(a, b bool) int {
	return cmp.Compare(lo.Ternary(a, 1, 0), lo.Ternary(b, 1, 0))
}

func routerOrder(handler handlerKey, routers []Router) RouterOrder {
	sorted := slices.SortedFunc(slices.Values(routers), byPriorityThenName)
	return RouterOrder{
		EntryPoint: handler.entryPoint,
		TLS:        handler.tls,
		Routers:    lo.Map(sorted, func(r Router, _ int) string { return r.Name }),
		Ties:       ties(sorted),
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

// ties are the pairs among routers, sorted byPriority, that Traefik orders
// arbitrarily and whose rules may match the same host.
func ties(sorted []Router) []Tie {
	hosts := lo.Map(sorted, func(r Router, _ int) Hosts { return hostsOf(r) })
	var found []Tie
	for i, first := range sorted {
		for j := i + 1; j < len(sorted) && byPriority(first, sorted[j]) == 0; j++ {
			if canOverlap(hosts[i], hosts[j]) {
				found = append(found, Tie{First: first.Name, Second: sorted[j].Name})
			}
		}
	}
	return found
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
