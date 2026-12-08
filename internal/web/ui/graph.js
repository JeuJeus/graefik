// Pure transformation of the /api/graph JSON into Cytoscape elements.
// Strings from Traefik only ever go into `data` (drawn on a canvas, never HTML).

const knownClasses = new Set(["entrypoint", "router", "service", "enabled", "warning", "disabled", "unknown"]);

export function toElements(graph) {
  return [...graph.nodes.map(toNode), ...graph.edges.map(toEdge)];
}

function toEdge(edge) {
  return {
    group: "edges",
    data: { id: `${edge.from}->${edge.to}`, source: edge.from, target: edge.to },
  };
}

function toNode(node) {
  return {
    group: "nodes",
    data: {
      id: node.id,
      label: node.name,
      kind: node.kind,
      status: node.status,
      middlewares: node.middlewares ?? [],
      errors: node.errors ?? [],
    },
    classes: [node.kind, node.status].filter((c) => knownClasses.has(c)),
  };
}
