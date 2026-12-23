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
