package graph

import "slices"

func entryPointNode(ep EntryPoint, routing Routing) Node {
	zone, zoneSource := zoneOf(ep, routing)
	return Node{
		Zone:        zone,
		ZoneSource:  zoneSource,
		ID:          entryPointID(ep.Name),
		Middlewares: slices.Clone(ep.Middlewares),
		Address:     ep.Address,
		RedirectTo:  ep.RedirectTo,
	}
}

func entryPointID(name string) NodeID {
	return NodeID{Kind: KindEntryPoint, Name: name}
}
