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
	prepended := flattened(n.Middlewares[:n.EntryPointMiddlewares], listed)
	own := flattened(n.Middlewares[n.EntryPointMiddlewares:], listed)
	twice := lo.Filter(lo.Uniq(own), func(name string, _ int) bool { return slices.Contains(prepended, name) })
	if n.ID.Kind != KindRouter || len(twice) == 0 {
		return Finding{}, false
	}
	return Finding{
		Level:  LevelWarning,
		Router: n.ID.Name,
		Hosts:  n.Hosts,
		Title:  "Middleware runs twice",
		Detail: "on the entrypoint and the router: " + strings.Join(twice, ", "),
	}, true
}
