package graph

import (
	"slices"
	"strings"

	"github.com/samber/lo"
)

// exposureView is what deciding a router's exposure needs of the graph.
type exposureView struct {
	byID    map[NodeID]Node
	edges   []Edge
	parents map[NodeID][]NodeID // per router, the routers that hand requests to it
	served  map[NodeID]bool     // the routers that hand requests to a service
	listed  []Middleware
	orders  []RouterOrder
	guards  map[NodeID]Guard   // what first stops a request in each router's own chain
	ways    map[NodeID][]wayIn // into each router's service
	byRule  map[string][]Node  // routers by rule
	openOn  map[string][]Node  // per entrypoint, the routers serving through it without a login
}

// Guard is what first stops a request on its way to a router's service.
type Guard string

// Guards, from none to the ones that stop a request.
const (
	GuardNone     Guard = ""         // nothing: the router serves it
	GuardLogin    Guard = "login"    // the user must log in
	GuardRedirect Guard = "redirect" // the client is sent elsewhere
)

// Way is an entrypoint through which a request reaches a router's service,
// and what first stops it there.
type Way struct {
	EntryPoint string
	Guard      Guard
}

// wayIn is one way a request reaches a router through serving routers: the
// entrypoints it arrives on and what guards it.
type wayIn struct {
	entryPoints []string
	guard       Guard
}

// exposureFinding notes a router that serves requests from the internet
// without a login. It may be meant to be open, so it is only a note.
func exposureFinding(n Node, view exposureView) (Finding, bool) {
	public := lo.Filter(entryPointsGuardedBy(view.ways[n.ID], GuardNone), func(name string, _ int) bool {
		return view.byID[entryPointID(name)].Zone == ZonePublic
	})
	if len(public) == 0 {
		return Finding{}, false
	}
	return routerFinding(n, CheckPublicWithoutLogin, LevelNote, "Public router without login", "public entrypoints: "+strings.Join(public, ", ")), true
}

// bypassFinding notes a router that serves without a login on entrypoints
// where a router of the same rule asks for one on others: the login can be
// bypassed through them.
func bypassFinding(n Node, view exposureView) (Finding, bool) {
	if n.ID.Kind != KindRouter {
		return Finding{}, false
	}
	login := entryPointsGuardedBy(lo.FlatMap(view.byRule[n.Rule], func(twin Node, _ int) []wayIn { return view.ways[twin.ID] }), GuardLogin)
	open := lo.Without(entryPointsGuardedBy(view.ways[n.ID], GuardNone), login...)
	if len(login) == 0 || len(open) == 0 {
		return Finding{}, false
	}
	return routerFinding(n, CheckLoginElsewhere, LevelNote, "Login on other entrypoints only", "login on: "+strings.Join(login, ", ")+"; none on: "+strings.Join(open, ", ")), true
}

// unknownZoneFinding notes an entrypoint of unknown zone through which some
// router serves without a login: graefik can't tell whether it faces the
// internet, so the operator should declare it.
func unknownZoneFinding(n Node, view exposureView) (Finding, bool) {
	open := view.openOn[n.ID.Name]
	if n.ID.Kind != KindEntryPoint || n.Zone != ZoneUnknown || len(open) == 0 {
		return Finding{}, false
	}
	names := lo.Map(open, func(r Node, _ int) string { return r.ID.Name })
	return Finding{
		Check: CheckUnknownZone, Level: LevelNote, Node: n.ID,
		Title: "Unknown zone, serves without login", Detail: "routers without login: " + strings.Join(names, ", "),
	}, true
}

// waysInto are the ways a request reaches the service of router n; none if n
// isn't a router with a service.
func waysInto(n Node, view exposureView) []wayIn {
	if n.ID.Kind != KindRouter || !view.served[n.ID] {
		return nil
	}
	starts := wayStarts{view: view, known: map[NodeID][]wayStart{}}.into(n.ID, nil)
	return lo.FlatMap(starts, func(start wayStart, _ int) []wayIn { return waysFrom(start, view) })
}

// waysFrom are the ways in through the root router of start, one per
// entrypoint: on one whose redirect is tried before that root, the redirect
// stops the request first.
func waysFrom(start wayStart, view exposureView) []wayIn {
	return lo.Map(entryPointsOf(start.root, view.edges), func(entryPoint string, _ int) wayIn {
		if isRedirectedBefore(start.root, entryPoint, view.orders, view.byID) {
			return wayIn{entryPoints: []string{entryPoint}, guard: GuardRedirect}
		}
		return wayIn{entryPoints: []string{entryPoint}, guard: start.guard}
	})
}

// isRedirectedBefore reports whether entryPoint tries its redirect's router
// before the router id. That router matches every host, so no request on
// entryPoint reaches id.
func isRedirectedBefore(id NodeID, entryPoint string, orders []RouterOrder, byID map[NodeID]Node) bool {
	return lo.SomeBy(orders, func(order RouterOrder) bool {
		at := slices.Index(order.Routers, id.Name)
		return order.EntryPoint == entryPoint && at > 0 && lo.SomeBy(order.Routers[:at], func(name string) bool {
			return byID[NodeID{Kind: KindRouter, Name: name}].EntryPointRedirect
		})
	})
}

// withWays are nodes, each router with its ways in (see Node.Ways).
func withWays(nodes []Node, ways map[NodeID][]wayIn) []Node {
	return lo.Map(nodes, func(n Node, _ int) Node {
		n.Ways = perEntryPoint(ways[n.ID])
		return n
	})
}

// perEntryPoint are the ways, one per entrypoint and guard.
func perEntryPoint(ways []wayIn) []Way {
	return lo.Uniq(lo.FlatMap(ways, func(way wayIn, _ int) []Way {
		return lo.Map(way.entryPoints, func(entryPoint string, _ int) Way { return Way{EntryPoint: entryPoint, Guard: way.guard} })
	}))
}

// routersOpenOn are, per entrypoint, the routers serving through it without
// a login.
func routersOpenOn(routers []Node, ways map[NodeID][]wayIn) map[string][]Node {
	pairs := lo.FlatMap(routers, func(r Node, _ int) []lo.Tuple2[string, Node] {
		return lo.Map(entryPointsGuardedBy(ways[r.ID], GuardNone), func(entryPoint string, _ int) lo.Tuple2[string, Node] { return lo.T2(entryPoint, r) })
	})
	return lo.GroupByMap(pairs, func(pair lo.Tuple2[string, Node]) (string, Node) { return pair.Unpack() })
}

func entryPointsGuardedBy(ways []wayIn, g Guard) []string {
	guarded := lo.Filter(ways, func(way wayIn, _ int) bool { return way.guard == g })
	return lo.Uniq(lo.FlatMap(guarded, func(way wayIn, _ int) []string { return way.entryPoints }))
}

// wayStart is the root router a way in starts at and what guards it down to
// a router: two ways alike in both judge alike, so ways are kept only by
// these and never as paths, whose number doubles with each diamond of parents.
type wayStart struct {
	root  NodeID
	guard Guard
}

// then is the way going on through a router whose own guard is g: what
// already guards the way stops the request first.
func (start wayStart) then(g Guard) wayStart {
	return wayStart{root: start.root, guard: lo.Ternary(start.guard == GuardNone, g, start.guard)}
}

// wayStarts finds the ways into routers through serving routers, each
// router's ways found once.
type wayStarts struct {
	view  exposureView
	known map[NodeID][]wayStart
}

func (w wayStarts) into(id NodeID, onPath []NodeID) []wayStart {
	if starts, isKnown := w.known[id]; isKnown {
		return starts
	}
	starts := w.find(id, onPath)
	w.known[id] = starts
	return starts
}

// find are the ways into id that don't pass a router of onPath again.
// Traefik breaks a cycle of parents by leaving out the router closing it
// (v3.8.1 pkg/server/router/router.go handleCycle), so outside of made-up
// graphs a cycle never serves and the ways known first hold for every path.
func (w wayStarts) find(id NodeID, onPath []NodeID) []wayStart {
	router := w.view.byID[id]
	if isLeftOut(router, w.view.parents) {
		return nil
	}
	own := w.view.guards[id]
	if len(w.view.parents[id]) == 0 {
		return []wayStart{{root: id, guard: own}}
	}
	path := slices.Concat(onPath, []NodeID{id})
	return lo.Uniq(lo.FlatMap(w.view.parents[id], func(parent NodeID, _ int) []wayStart {
		// A plain if: lo.Ternary would evaluate the recursion even on a cycle.
		if slices.Contains(path, parent) {
			return nil
		}
		return lo.Map(w.into(parent, path), func(start wayStart, _ int) wayStart { return start.then(own) })
	}))
}

// guardOf is the first middleware of chain, chains expanded, that logs in or
// redirects.
func guardOf(chain []string, listed []Middleware) Guard {
	first, _ := firstWithRole(flattened(chain, listed), listed, RoleLogin, RoleRedirect)
	return map[Role]Guard{RoleLogin: GuardLogin, RoleRedirect: GuardRedirect}[roleOf(first.Type)]
}

// parentsOf are, per router, the routers that hand requests to it.
func parentsOf(edges []Edge) map[NodeID][]NodeID {
	betweenRouters := lo.Filter(edges, func(e Edge, _ int) bool { return e.From.Kind == KindRouter && e.To.Kind == KindRouter })
	return lo.GroupByMap(betweenRouters, func(e Edge) (NodeID, NodeID) { return e.To, e.From })
}

// servedRouters are the routers that hand requests to a service.
func servedRouters(edges []Edge) map[NodeID]bool {
	toServices := lo.Filter(edges, func(e Edge, _ int) bool { return e.From.Kind == KindRouter && e.To.Kind == KindService })
	return lo.SliceToMap(toServices, func(e Edge) (NodeID, bool) { return e.From, true })
}

// entryPointsOf are the names of the entrypoints that hand requests to the
// router id.
func entryPointsOf(id NodeID, edges []Edge) []string {
	return lo.FilterMap(edges, func(e Edge, _ int) (string, bool) {
		return e.From.Name, e.To == id && e.From.Kind == KindEntryPoint
	})
}
