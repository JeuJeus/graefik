package wire

import "github.com/JeuJeus/graefik/internal/graph"

// Router is the subset of Traefik's router representation we use.
type Router struct {
	Name        string    `json:"name"`
	Provider    string    `json:"provider"`
	Using       []string  `json:"using"` // effective entrypoints, defaults applied
	Middlewares []string  `json:"middlewares"`
	Service     string    `json:"service"`
	ParentRefs  []string  `json:"parentRefs"` // already qualified by Traefik
	Status      string    `json:"status"`
	Errors      []string  `json:"error"`
	Rule        string    `json:"rule"`
	RuleSyntax  string    `json:"ruleSyntax"` // set when a router or the core default asks for one
	Priority    int64     `json:"priority"`
	TLS         *struct{} `json:"tls"` // only whether it is set; its options aren't needed
}

// Key is the name, unique in its list.
func (r Router) Key() string { return r.Name }

// ToGraph is the router as the graph model has it.
func (r Router) ToGraph() graph.Router {
	return graph.Router{
		Name:        r.Name,
		Provider:    r.Provider,
		EntryPoints: r.Using,
		Middlewares: graph.QualifiedNames(r.Middlewares, r.Provider),
		Service:     graph.QualifiedName(r.Service, r.Provider),
		Parents:     r.ParentRefs,
		Status:      toStatus(r.Status),
		Errors:      r.Errors,
		Rule:        r.Rule,
		RuleSyntax:  r.RuleSyntax,
		Priority:    r.Priority,
		TLS:         r.TLS != nil,
	}
}

// toStatus maps Traefik's status text onto the graph's fixed set of values.
func toStatus(status string) graph.Status {
	switch s := graph.Status(status); s {
	case graph.StatusEnabled, graph.StatusWarning, graph.StatusDisabled:
		return s
	default:
		return graph.StatusUnknown
	}
}
