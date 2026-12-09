package graph

import (
	"slices"

	"github.com/samber/lo"
)

// unconnectedEntryPointNodes are the listed entrypoints no edge connects: open
// ports without routers.
func unconnectedEntryPointNodes(connected []NodeID, entryPoints []EntryPoint) []Node {
	isConnected := lo.Keyify(connected)
	unconnected := lo.Filter(entryPoints, func(ep EntryPoint, _ int) bool {
		_, found := isConnected[entryPointID(ep.Name)]
		return !found
	})
	return lo.Map(unconnected, func(ep EntryPoint, _ int) Node { return entryPointNode(ep) })
}

func entryPointNode(ep EntryPoint) Node {
	return Node{
		ID:          entryPointID(ep.Name),
		Middlewares: slices.Clone(ep.Middlewares),
		Address:     ep.Address,
		RedirectTo:  ep.RedirectTo,
	}
}

func entryPointID(name string) NodeID {
	return NodeID{Kind: KindEntryPoint, Name: name}
}
