package graph

import (
	"strings"

	"github.com/samber/lo"
)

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

// routersOpenOn are, per entrypoint, the routers serving through it without
// a login.
func routersOpenOn(routers []Node, ways map[NodeID][]wayIn) map[string][]Node {
	pairs := lo.FlatMap(routers, func(r Node, _ int) []lo.Tuple2[string, Node] {
		return lo.Map(entryPointsGuardedBy(ways[r.ID], GuardNone), func(entryPoint string, _ int) lo.Tuple2[string, Node] { return lo.T2(entryPoint, r) })
	})
	return lo.GroupByMap(pairs, func(pair lo.Tuple2[string, Node]) (string, Node) { return pair.Unpack() })
}
