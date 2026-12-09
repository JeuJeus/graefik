package graph

import (
	"slices"
	"strings"

	"github.com/samber/lo"
)

// exposureView is what deciding a router's exposure needs of the graph.
type exposureView struct {
	byID     map[NodeID]Node
	edges    []Edge
	children map[NodeID]bool
	listed   []Middleware
}

// exposureFinding notes a router that serves requests from the internet
// without a login. It may be meant to be open, so it is only a note.
func exposureFinding(n Node, view exposureView) (Finding, bool) {
	public := openPublicEntryPoints(n.ID, view)
	if n.ID.Kind != KindRouter || !hasService(n.ID, view.edges) || len(public) == 0 {
		return Finding{}, false
	}
	return Finding{
		Level:  LevelNote,
		Router: n.ID.Name,
		Hosts:  n.Hosts,
		Title:  "Public router without login",
		Detail: "public entrypoints: " + strings.Join(public, ", "),
	}, true
}

// openPublicEntryPoints are the public entrypoints from which a request
// reaches the router id without passing a login or a redirect.
func openPublicEntryPoints(id NodeID, view exposureView) []string {
	open := lo.Filter(waysIn(id, parentsOf(view.edges), nil), func(way []NodeID, _ int) bool { return isOpen(way, view) })
	return lo.Uniq(lo.FlatMap(open, func(way []NodeID, _ int) []string { return publicEntryPointsOf(way[0], view) }))
}

// waysIn are the router paths a request takes to id, each from a root router
// down to id. Traefik breaks cycles of parents, so a path never repeats one.
func waysIn(id NodeID, parents map[NodeID][]NodeID, below []NodeID) [][]NodeID {
	way := slices.Concat([]NodeID{id}, below)
	if len(parents[id]) == 0 {
		return [][]NodeID{way}
	}
	return lo.FlatMap(parents[id], func(parent NodeID, _ int) [][]NodeID {
		if slices.Contains(way, parent) {
			return nil
		}
		return waysIn(parent, parents, way)
	})
}

// isOpen reports whether every router on way serves, and none of their
// middlewares, run in way's order, logs in or redirects.
func isOpen(way []NodeID, view exposureView) bool {
	routers := lo.Map(way, func(id NodeID, _ int) Node { return view.byID[id] })
	serving := !lo.SomeBy(routers, func(r Node) bool { return isLeftOut(r.Status, view.children[r.ID]) })
	chain := lo.FlatMap(routers, func(r Node, _ int) []string { return r.Middlewares })
	return serving && !isGuarded(chain, view.listed)
}

// parentsOf are, per router, the routers that hand requests to it.
func parentsOf(edges []Edge) map[NodeID][]NodeID {
	betweenRouters := lo.Filter(edges, func(e Edge, _ int) bool { return e.From.Kind == KindRouter && e.To.Kind == KindRouter })
	return lo.GroupByMap(betweenRouters, func(e Edge) (NodeID, NodeID) { return e.To, e.From })
}

func hasService(id NodeID, edges []Edge) bool {
	return lo.SomeBy(edges, func(e Edge) bool { return e.From == id && e.To.Kind == KindService })
}

// publicEntryPointsOf are the names of the public entrypoints that hand
// requests to the router id.
func publicEntryPointsOf(id NodeID, view exposureView) []string {
	return lo.FilterMap(view.edges, func(e Edge, _ int) (string, bool) {
		return e.From.Name, e.To == id && e.From.Kind == KindEntryPoint && view.byID[e.From].Zone == ZonePublic
	})
}

// isGuarded reports whether a middleware of chain, chains expanded, logs the
// user in or redirects: a router that redirects first serves no content
// itself, and its target is judged on its own.
func isGuarded(chain []string, listed []Middleware) bool {
	roles := lo.SliceToMap(listed, func(m Middleware) (string, Role) { return m.Name, m.Role })
	return lo.SomeBy(flattened(chain, listed), func(name string) bool {
		return roles[name] == RoleLogin || roles[name] == RoleRedirect
	})
}
