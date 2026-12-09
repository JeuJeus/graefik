package graph

import (
	"strings"

	"github.com/samber/lo"
)

// unusedServiceFinding notes a service no router hands requests to: it
// serves nothing. Traefik's own services can't be removed, so they're left out.
func unusedServiceFinding(n Node, edges []Edge) (Finding, bool) {
	if n.ID.Kind != KindService || strings.HasSuffix(n.ID.Name, "@internal") {
		return Finding{}, false
	}
	if lo.SomeBy(edges, func(e Edge) bool { return e.To == n.ID && e.From.Kind == KindRouter }) {
		return Finding{}, false
	}
	return Finding{Check: CheckUnusedService, Level: LevelNote, Node: n.ID, Title: "Service used by no router"}, true
}
