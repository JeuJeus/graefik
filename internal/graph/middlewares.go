package graph

import (
	"slices"

	"github.com/samber/lo"
)

// Middleware is what the graph knows about a Traefik middleware: only fields
// that never hold credentials (docs/threat-model.md, "Secrets leakage").
type Middleware struct {
	Name         string
	Type         string // Traefik's lower-case type, e.g. "ipallowlist"; plugins report their plugin name
	Status       Status
	SourceRanges []string // ipallowlist only: the client ranges it lets through
}

func cloneMiddlewares(middlewares []Middleware) []Middleware {
	return lo.Map(middlewares, func(m Middleware, _ int) Middleware {
		m.SourceRanges = slices.Clone(m.SourceRanges)
		return m
	})
}
