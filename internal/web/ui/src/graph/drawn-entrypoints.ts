// Pure: the entrypoints in the order a drawn scene shows them.
import type { NodeJSON } from "../model/graph.ts";
import type { Lookups } from "../model/lookups.ts";
import type { Scene } from "./scene.ts";

/** The entrypoints in the order the graph draws them, top to bottom. */
export const drawnEntryPoints = ({ nodes }: Lookups, drawn: Scene): readonly NodeJSON[] =>
  drawn.nodes.toSorted((a, b) => a.box.y - b.box.y).flatMap((drawnNode) => entryPointsWithId(nodes, drawnNode.id));

const entryPointsWithId = (nodes: ReadonlyMap<string, NodeJSON>, id: string): readonly NodeJSON[] => {
  const node = nodes.get(id);
  return node?.kind === "entrypoint" ? [node] : [];
};
