package graph

import "slices"

// entryPointMiddlewareCount is how many of r's middlewares, at the front of
// its chain, come from its entrypoint. Traefik prepends an entrypoint's
// middlewares only to routers it split off for that one entrypoint
// (docs/architecture.md, "Traefik API facts").
func entryPointMiddlewareCount(r Router, entryPoints map[string]EntryPoint) int {
	if len(r.EntryPoints) != 1 {
		return 0
	}
	prepended := QualifiedNames(entryPoints[r.EntryPoints[0]].Middlewares, r.Provider)
	if !hasPrefix(r.Middlewares, prepended) {
		return 0
	}
	return len(prepended)
}

func hasPrefix(chain, prefix []string) bool {
	return len(prefix) <= len(chain) && slices.Equal(chain[:len(prefix)], prefix)
}
