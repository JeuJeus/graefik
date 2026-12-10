package graph

import (
	"slices"
	"strings"

	"github.com/samber/lo"
)

// duplicateFinding warns of middlewares that both a router's entrypoint
// prepends and the router's own part runs, chains expanded: they run twice,
// and a path rewrite run twice changes the request.
func duplicateFinding(n Node, listed []Middleware) (Finding, bool) {
	if n.ID.Kind != KindRouter {
		return Finding{}, false
	}
	prepended := Flattened(n.Middlewares[:n.EntryPointMiddlewares], listed)
	own := Flattened(n.Middlewares[n.EntryPointMiddlewares:], listed)
	twice := lo.Filter(lo.Uniq(own), func(name string, _ int) bool { return slices.Contains(prepended, name) })
	if len(twice) == 0 {
		return Finding{}, false
	}
	return routerFinding(n, CheckRunsTwice, LevelWarning, "Middleware runs twice", "on the entrypoint and the router: "+strings.Join(twice, ", ")), true
}
