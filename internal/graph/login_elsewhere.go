package graph

import (
	"strings"

	"github.com/samber/lo"
)

// loginElsewhereFinding notes a router that serves without a login on
// entrypoints where a router of the same rule asks for one on others: the
// login can be bypassed through them.
func loginElsewhereFinding(n Node, view exposureView) (Finding, bool) {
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
