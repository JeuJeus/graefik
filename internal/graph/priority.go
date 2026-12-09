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
	if n.ID.Kind != KindRouter || !hasService(n.ID, view.edges) || guardOf(n.Middlewares, view.listed) != guardNone {
		return Finding{}, false
	}
	skipped := lo.Uniq(lo.FlatMap(view.orders, func(order RouterOrder, _ int) []string { return skippedLogins(n, order, view) }))
	if len(skipped) == 0 {
		return Finding{}, false
	}
	return Finding{
		Level:  LevelNote,
		Router: n.ID.Name,
		Hosts:  n.Hosts,
		Title:  "Tried before a router with login",
		Detail: "skips the login of: " + strings.Join(skipped, ", "),
	}, true
}

// skippedLogins name, as "router on entrypoint", each router with a login
// that order tries after n for a host name they share.
func skippedLogins(n Node, order RouterOrder, view exposureView) []string {
	at := slices.Index(order.Routers, n.ID.Name)
	if at < 0 {
		return nil
	}
	later := lo.Map(order.Routers[at+1:], func(name string, _ int) Node { return view.byID[NodeID{Kind: KindRouter, Name: name}] })
	protected := lo.Filter(later, func(other Node, _ int) bool {
		return sharesHostName(n, other) && guardOf(other.Middlewares, view.listed) == guardLogin
	})
	return lo.Map(protected, func(other Node, _ int) string { return other.ID.Name + " on " + order.EntryPoint })
}

func sharesHostName(a, b Node) bool {
	return len(lo.Intersect(a.Hosts.Names, b.Hosts.Names)) > 0
}
