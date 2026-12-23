package graph

import (
	"slices"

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

// newExposureView sees the routing as exposure needs it: the edges tell
// which routers are children, the middlewares what protects them, the
// orders which router an entrypoint tries first.
func newExposureView(nodes []Node, edges []Edge, listed []Middleware, orders []RouterOrder) exposureView {
	view := exposureView{
		byID: lo.KeyBy(nodes, func(n Node) NodeID { return n.ID }), edges: edges,
		parents: parentsOf(edges), served: servedRouters(edges), listed: listed, orders: orders,
	}
	routers := lo.Filter(nodes, func(n Node, _ int) bool { return n.ID.Kind == KindRouter })
	view.guards = lo.SliceToMap(routers, func(n Node) (NodeID, Guard) { return n.ID, guardOf(n.Middlewares, listed) })
	view.ways = lo.SliceToMap(routers, func(n Node) (NodeID, []wayIn) { return n.ID, waysInto(n, view) })
	view.byRule = lo.GroupBy(routers, func(n Node) string { return n.Rule })
	view.openOn = routersOpenOn(routers, view.ways)
	return view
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

// waysInto are the ways a request reaches the service of router n; none if n
// isn't a router with a service.
func waysInto(n Node, view exposureView) []wayIn {
	if n.ID.Kind != KindRouter || !view.served[n.ID] {
		return nil
	}
	starts := wayStarts{view: view, known: map[NodeID][]wayStart{}}.into(n.ID)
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

// into are the ways into id. Parents come from labels and chain as long as
// they like, so the walk keeps its own stack of the routers it is inside (a
// WebAssembly build's stack does not grow); a router's ways are complete
// once all its parents' are known.
//
// A parent already on that stack closes a cycle and is skipped. Traefik
// breaks a cycle of parents by leaving out the router closing it (v3.8.1
// pkg/server/router/router.go handleCycle), so outside of made-up graphs a
// cycle never serves and the ways known first hold for every path.
func (w wayStarts) into(id NodeID) []wayStart {
	if starts, isKnown := w.known[id]; isKnown {
		return starts
	}
	walk := parentWalk{ways: w, onPath: map[NodeID]bool{id: true}, inside: []*openRouter{w.open(id)}}
	for len(walk.inside) > 0 {
		walk.step()
	}
	return w.known[id]
}

// parentWalk is into's own stack: the routers it is inside, innermost last.
type parentWalk struct {
	ways   wayStarts
	onPath map[NodeID]bool
	inside []*openRouter
}

// step finishes the innermost router, takes in its next parent's ways when
// they are known (or the parent closes a cycle), or goes into that parent.
func (walk *parentWalk) step() {
	innermost := walk.inside[len(walk.inside)-1]
	if len(innermost.parents) == 0 {
		walk.ways.known[innermost.id] = lo.Uniq(innermost.starts)
		delete(walk.onPath, innermost.id)
		walk.inside = walk.inside[:len(walk.inside)-1]
		return
	}
	parent := innermost.parents[0]
	if starts, isKnown := walk.ways.known[parent]; isKnown || walk.onPath[parent] {
		innermost.takeFrom(starts)
		return
	}
	walk.onPath[parent] = true
	walk.inside = append(walk.inside, walk.ways.open(parent))
}

// openRouter is a router whose ways are being found: its parents still to
// come and the ways through those done.
type openRouter struct {
	id      NodeID
	own     Guard
	parents []NodeID
	starts  []wayStart
}

// open starts finding the ways into id: a router Traefik leaves out has
// none, one without parents is the root of its only way.
func (w wayStarts) open(id NodeID) *openRouter {
	own := w.view.guards[id]
	switch {
	case isLeftOut(w.view.byID[id], w.view.parents):
		return &openRouter{id: id}
	case len(w.view.parents[id]) == 0:
		return &openRouter{id: id, starts: []wayStart{{root: id, guard: own}}}
	default:
		return &openRouter{id: id, own: own, parents: w.view.parents[id]}
	}
}

// takeFrom adds the ways through the next parent, known by now, and moves
// past it.
func (r *openRouter) takeFrom(parentStarts []wayStart) {
	r.starts = append(r.starts, lo.Map(parentStarts, func(start wayStart, _ int) wayStart { return start.then(r.own) })...)
	r.parents = r.parents[1:]
}

// guardOf is the first middleware of chain, chains expanded, that logs in or
// redirects.
func guardOf(chain []string, listed []Middleware) Guard {
	first, _ := firstWithRole(Flattened(chain, listed), listed, RoleLogin, RoleRedirect)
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
