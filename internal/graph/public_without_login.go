package graph

import (
	"strings"

	"github.com/samber/lo"
)

// publicWithoutLoginFinding notes a router that serves requests from the
// internet without a login. It may be meant to be open, so it is only a note.
func publicWithoutLoginFinding(n Node, view exposureView) (Finding, bool) {
	public := lo.Filter(entryPointsGuardedBy(view.ways[n.ID], GuardNone), func(name string, _ int) bool {
		return view.byID[entryPointID(name)].Zone == ZonePublic
	})
	if len(public) == 0 {
		return Finding{}, false
	}
	return routerFinding(n, CheckPublicWithoutLogin, LevelNote, "Public router without login", "public entrypoints: "+strings.Join(public, ", ")), true
}
