package graph

import (
	"slices"
	"strings"

	"github.com/samber/lo"
)

// exposureView is what deciding a router's exposure needs of the graph.
type exposureView struct {
	byID     map[NodeID]Node
	nodes    []Node
	edges    []Edge
	children map[NodeID]bool
	listed   []Middleware
	orders   []RouterOrder
}

// guard is what first stops a request on its way to a router's service.
type guard string

const (
	guardNone     guard = ""         // nothing: the router serves it
	guardLogin    guard = "login"    // the user must log in
	guardRedirect guard = "redirect" // the client is sent elsewhere
)

// wayIn is one way a request reaches a router through serving routers: the
// entrypoints it arrives on and what guards it.
type wayIn struct {
	entryPoints []string
	guard       guard
}

// exposureFinding notes a router that serves requests from the internet
// without a login. It may be meant to be open, so it is only a note.
func exposureFinding(n Node, view exposureView) (Finding, bool) {
	public := lo.Filter(entryPointsGuardedBy(waysInto(n, view), guardNone), func(name string, _ int) bool {
		return view.byID[entryPointID(name)].Zone == ZonePublic
	})
	if len(public) == 0 {
		return Finding{}, false
	}
	return routerFinding(n, LevelNote, "Public router without login", "public entrypoints: "+strings.Join(public, ", ")), true
}

// bypassFinding notes a router that serves without a login on entrypoints
// where a router of the same rule asks for one on others: the login can be
// bypassed through them.
func bypassFinding(n Node, view exposureView) (Finding, bool) {
	twins := lo.Filter(view.nodes, func(other Node, _ int) bool { return other.Rule == n.Rule })
	login := entryPointsGuardedBy(lo.FlatMap(twins, func(twin Node, _ int) []wayIn { return waysInto(twin, view) }), guardLogin)
	open := lo.Without(entryPointsGuardedBy(waysInto(n, view), guardNone), login...)
	if len(login) == 0 || len(open) == 0 {
		return Finding{}, false
	}
	return routerFinding(n, LevelNote, "Login on other entrypoints only", "login on: "+strings.Join(login, ", ")+"; none on: "+strings.Join(open, ", ")), true
}

// unknownZoneFinding notes an entrypoint of unknown zone through which some
// router serves without a login: graefik can't tell whether it faces the
// internet, so the operator should declare it.
func unknownZoneFinding(n Node, view exposureView) (Finding, bool) {
	open := lo.Filter(view.nodes, func(r Node, _ int) bool {
		return slices.Contains(entryPointsGuardedBy(waysInto(r, view), guardNone), n.ID.Name)
	})
	if n.ID.Kind != KindEntryPoint || n.Zone != ZoneUnknown || len(open) == 0 {
		return Finding{}, false
	}
	names := lo.Map(open, func(r Node, _ int) string { return r.ID.Name })
	return Finding{
		Level: LevelNote, Node: n.ID,
		Title: "Unknown zone, serves without login", Detail: "routers without login: " + strings.Join(names, ", "),
	}, true
}

// waysInto are the ways a request reaches the service of router n; none if n
// isn't a router with a service.
func waysInto(n Node, view exposureView) []wayIn {
	if n.ID.Kind != KindRouter || !hasService(n.ID, view.edges) {
		return nil
	}
	serving := lo.Filter(waysIn(n.ID, parentsOf(view.edges), nil), func(way []NodeID, _ int) bool { return isServing(way, view) })
	return lo.Map(serving, func(way []NodeID, _ int) wayIn {
		return wayIn{entryPoints: entryPointsOf(way[0], view.edges), guard: guardOf(chainOf(way, view), view.listed)}
	})
}

func entryPointsGuardedBy(ways []wayIn, g guard) []string {
	guarded := lo.Filter(ways, func(way wayIn, _ int) bool { return way.guard == g })
	return lo.Uniq(lo.FlatMap(guarded, func(way wayIn, _ int) []string { return way.entryPoints }))
}

// waysIn are the router paths a request takes to id, each from a root router
// down to id. Traefik breaks cycles of parents, so a path never repeats one.
func waysIn(id NodeID, parents map[NodeID][]NodeID, below []NodeID) [][]NodeID {
	way := slices.Concat([]NodeID{id}, below)
	if len(parents[id]) == 0 {
		return [][]NodeID{way}
	}
	return lo.FlatMap(parents[id], func(parent NodeID, _ int) [][]NodeID {
		// A plain if: lo.Ternary would evaluate the recursion even on a cycle.
		if slices.Contains(way, parent) {
			return nil
		}
		return waysIn(parent, parents, way)
	})
}

// isServing reports whether Traefik serves through every router of way.
func isServing(way []NodeID, view exposureView) bool {
	return !lo.SomeBy(way, func(id NodeID) bool { return isLeftOut(view.byID[id].Status, view.children[id]) })
}

// chainOf are the middlewares of way's routers in the order they run.
func chainOf(way []NodeID, view exposureView) []string {
	return lo.FlatMap(way, func(id NodeID, _ int) []string { return view.byID[id].Middlewares })
}

// guardOf is the first middleware of chain, chains expanded, that logs in or
// redirects.
func guardOf(chain []string, listed []Middleware) guard {
	roles := lo.SliceToMap(listed, func(m Middleware) (string, Role) { return m.Name, m.Role })
	first, _ := lo.Find(flattened(chain, listed), func(name string) bool {
		return roles[name] == RoleLogin || roles[name] == RoleRedirect
	})
	return map[Role]guard{RoleLogin: guardLogin, RoleRedirect: guardRedirect}[roles[first]]
}

// parentsOf are, per router, the routers that hand requests to it.
func parentsOf(edges []Edge) map[NodeID][]NodeID {
	betweenRouters := lo.Filter(edges, func(e Edge, _ int) bool { return e.From.Kind == KindRouter && e.To.Kind == KindRouter })
	return lo.GroupByMap(betweenRouters, func(e Edge) (NodeID, NodeID) { return e.To, e.From })
}

func hasService(id NodeID, edges []Edge) bool {
	return lo.SomeBy(edges, func(e Edge) bool { return e.From == id && e.To.Kind == KindService })
}

// entryPointsOf are the names of the entrypoints that hand requests to the
// router id.
func entryPointsOf(id NodeID, edges []Edge) []string {
	return lo.FilterMap(edges, func(e Edge, _ int) (string, bool) {
		return e.From.Name, e.To == id && e.From.Kind == KindEntryPoint
	})
}
