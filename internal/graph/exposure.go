package graph

import (
	"strings"

	"github.com/samber/lo"
)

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
