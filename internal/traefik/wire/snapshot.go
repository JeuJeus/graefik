package wire

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// MaxSnapshotBytes bounds a snapshot, as the live client bounds a page.
const MaxSnapshotBytes = 16 << 20

// Snapshot is the four lists the Traefik API serves, each as the raw JSON
// array of one endpoint (pages concatenated into one array).
type Snapshot struct {
	Routers     []Router     `json:"routers"`
	EntryPoints []EntryPoint `json:"entrypoints"`
	Middlewares []Middleware `json:"middlewares"`
	Services    []Service    `json:"services"`
	// PublicEntryPoints are the internet-facing ones; Traefik can't know it.
	PublicEntryPoints []string `json:"publicEntrypoints"`
}

// DecodeSnapshot reads a routing snapshot saved from the Traefik API and
// converts it with ToRouting, as the server converts the lists it fetches.
func DecodeSnapshot(body io.Reader) (graph.Routing, error) {
	lists, err := DecodeJSON[Snapshot](body, MaxSnapshotBytes)
	if err != nil {
		return graph.Routing{}, snapshotError(err)
	}
	return ToRouting(lists), nil
}

// ToRouting is the routing data of the four lists, one item per name: the
// one conversion for the lists the server fetches and a snapshot file's.
func ToRouting(lists Snapshot) graph.Routing {
	return graph.Routing{
		Routers:     toGraph(lists.Routers),
		EntryPoints: toGraph(lists.EntryPoints),
		Middlewares: toGraph(lists.Middlewares),
		Services:    toGraph(lists.Services),

		PublicEntryPoints: lists.PublicEntryPoints,
	}
}

func toGraph[T Item[U], U any](items []T) []U {
	return lo.Map(NewestPerName(items), func(item T, _ int) U { return item.ToGraph() })
}

// ErrSnapshotTooLarge reports a snapshot above MaxSnapshotBytes.
var ErrSnapshotTooLarge = errors.New("snapshot too large")

// snapshotError names a failure by its kind, for users of a pasted file.
func snapshotError(err error) error {
	if errors.Is(err, ErrTooLarge) {
		return ErrSnapshotTooLarge
	}
	return fmt.Errorf("%w: %w", ErrInvalidSnapshot, err)
}

// ErrInvalidSnapshot reports input that is not a snapshot.
var ErrInvalidSnapshot = errors.New("invalid snapshot")

// WriteSnapshot writes the lists as a snapshot file. The field allowlists of
// the types keep middleware secrets out; server URLs lose their credentials.
func WriteSnapshot(out io.Writer, lists Snapshot) error {
	lists.Services = lo.Map(lists.Services, func(service Service, _ int) Service { return service.withoutCredentials() })
	return json.NewEncoder(out).Encode(lists)
}
