package graph

import (
	"strings"

	"github.com/samber/lo"
)

// unusedServiceFinding notes a service no router hands requests to: it
// serves nothing. Traefik's own services can't be removed, so they're left out.
func unusedServiceFinding(n Node, edges []Edge) (Finding, bool) {
	used := lo.SomeBy(edges, func(e Edge) bool { return e.To == n.ID && e.From.Kind == KindRouter })
	if n.ID.Kind != KindService || used || strings.HasSuffix(n.ID.Name, "@internal") {
		return Finding{}, false
	}
	return Finding{Level: LevelNote, Node: n.ID, Title: "Service used by no router"}, true
}
