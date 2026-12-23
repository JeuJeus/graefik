// What the shell keeps between events.
import type { Filter, Kept } from "../graph/filter.ts";
import { type Scene, scene } from "../graph/scene.ts";
import type { SceneEdge } from "../graph/scene-types.ts";
import { noSelection, type Selection } from "../graph/selection.ts";
import type { Point, Viewport } from "../graph/viewport.ts";
import { type Model, modelOf } from "../model/model.ts";
import type { TraceRequest } from "../trace/trace.ts";
import { httpSource, type Source } from "./source.ts";

/** What the shell keeps between events: replaced as a whole, never changed in place. */
export type State = {
  // Where the graph and the traces come from.
  readonly source: Source;
  // The snapshot text the Wasm source answers from, as loaded; never parsed here.
  readonly snapshot: string;
  readonly model: Model;
  readonly drawn: Scene;
  // Drawn node → its key, drawn edge or label → the keys of its ends, host
  // card → its host: Traefik's names, so they never go into the DOM.
  readonly nodeKeys: ReadonlyMap<Element, string>;
  readonly edgeEnds: ReadonlyMap<Element, SceneEdge["ends"]>;
  readonly hostCards: ReadonlyMap<Element, string>;
  // A panel button → what it selects in the graph, worked out when clicked.
  readonly picks: ReadonlyMap<Element, Choice>;
  // The trace form's entrypoints by option index: names never become option values.
  readonly entryPoints: readonly string[];
  // A host card's trace button → the request it traces.
  readonly traceRequests: ReadonlyMap<Element, TraceRequest>;
  // Counts traces asked for and graphs shown: only the latest trace's answer is shown.
  readonly traceRun: number;
  // What the search and the at-risk switch keep; kept across refreshes.
  readonly filter: Filter;
  // The hosts and rows that filter keeps in the model shown.
  readonly shown: Kept;
  // What is lit and marked, for the keys that step from it.
  readonly selection: Selection;
  readonly view: Viewport;
  // The view the last fit set: while the view is still it, the user hasn't moved it.
  readonly fitted: Viewport | undefined;
  readonly pointers: ReadonlyMap<number, Point>;
  readonly pressedAt: Point | undefined;
  readonly dragged: boolean;
};

// The one mutable holder (see eslint.config.js); it only ever gets new values.
export type Ref = { current: State };

export const noGraph: Model = modelOf({ nodes: [], edges: [] });

export const initialState: State = {
  source: httpSource,
  snapshot: "",
  model: noGraph,
  drawn: scene(noGraph),
  nodeKeys: new Map(),
  edgeEnds: new Map(),
  hostCards: new Map(),
  picks: new Map(),
  entryPoints: [],
  traceRequests: new Map(),
  traceRun: 0,
  filter: { term: "", atRiskOnly: false },
  shown: { hosts: new Set(), rows: new Set() },
  selection: noSelection,
  view: { x: 0, y: 0, scale: 1 },
  fitted: undefined,
  pointers: new Map(),
  pressedAt: undefined,
  dragged: false,
};

// A panel button and what it selects in the graph shown.
export type PanelPick = readonly [Element, Choice];
export type Choice = (shown: Model) => Selection;

export type PanelElements = Pick<State, "hostCards" | "picks" | "traceRequests">;
