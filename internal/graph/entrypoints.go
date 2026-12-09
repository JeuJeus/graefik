package graph

import "slices"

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
