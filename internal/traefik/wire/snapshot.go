package wire

import (
	"io"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// MaxSnapshotBytes bounds a snapshot, as the live client bounds a page.
const MaxSnapshotBytes = 16 << 20

// snapshot is the four lists the Traefik API serves, each as the raw JSON
// array of one endpoint (pages concatenated into one array).
type snapshot struct {
	Routers     []Router     `json:"routers"`
	EntryPoints []EntryPoint `json:"entrypoints"`
	Middlewares []Middleware `json:"middlewares"`
	Services    []Service    `json:"services"`
}

// DecodeSnapshot reads a routing snapshot saved from the Traefik API, with
// the same conversions the live client applies.
func DecodeSnapshot(body io.Reader) (graph.Routing, error) {
	lists, err := DecodeJSON[snapshot](body, MaxSnapshotBytes)
	if err != nil {
		return graph.Routing{}, err
	}
	return graph.Routing{
		Routers:     toGraph(lists.Routers),
		EntryPoints: toGraph(lists.EntryPoints),
		Middlewares: toGraph(lists.Middlewares),
		Services:    toGraph(lists.Services),
	}, nil
}

func toGraph[T Item[U], U any](items []T) []U {
	return lo.Map(NewestPerName(items), func(item T, _ int) U { return item.ToGraph() })
}
