package graph

import (
	"slices"
	"strings"

	"github.com/samber/lo"
)

// priorityBypassFinding notes a router that serves without a login and that
// an entrypoint tries before a router with a login for a host they share:
// the first matching router wins, so the requests it matches skip that login.
func priorityBypassFinding(n Node, view exposureView) (Finding, bool) {
	if n.ID.Kind != KindRouter || !view.served[n.ID] || view.guards[n.ID] != GuardNone {
		return Finding{}, false
	}
	skipped := lo.Uniq(lo.FlatMap(view.orders, func(order RouterOrder, _ int) []string { return skippedLogins(n, order, view) }))
	if len(skipped) == 0 {
		return Finding{}, false
	}
	return routerFinding(n, CheckBeforeLogin, LevelNote, "Tried before a router with login", "skips the login of: "+strings.Join(skipped, ", ")), true
}

// skippedLogins name, as "router on entrypoint", each router with a login
// that order tries after n for a host name they share; none where the
// entrypoint's redirect is tried before n, since n serves nothing there.
func skippedLogins(n Node, order RouterOrder, view exposureView) []string {
	at := slices.Index(order.Routers, n.ID.Name)
	if at < 0 || isRedirectedBefore(n.ID, order.EntryPoint, []RouterOrder{order}, view.byID) {
		return nil
	}
	later := lo.Map(order.Routers[at+1:], func(name string, _ int) Node { return view.byID[NodeID{Kind: KindRouter, Name: name}] })
	protected := lo.Filter(later, func(other Node, _ int) bool {
		return view.guards[other.ID] == GuardLogin && sharesHostName(n, other)
	})
	return lo.Map(protected, func(other Node, _ int) string { return skippedLogin(n, other, order) })
}

// skippedLogin names other as "router on entrypoint", saying when only the
// assumed providers.precedence, or nothing Traefik defines, puts n before it.
func skippedLogin(n, other Node, order RouterOrder) string {
	pair := Tie{First: n.ID.Name, Second: other.ID.Name}
	name := other.ID.Name + " on " + order.EntryPoint
	switch {
	case slices.Contains(order.PrecedenceTies, pair):
		return name + " (by the assumed default providers.precedence)"
	case slices.Contains(order.Ties, pair):
		return name + " (order undefined: equal priority)"
	default:
		return name
	}
}

func sharesHostName(a, b Node) bool {
	return len(lo.Intersect(a.Hosts.Names, b.Hosts.Names)) > 0
}
