// Pure: where the layout puts each box, shared by the layout, its cost and the drawing.
import type { Row } from "../model/rows.ts";
import type { Box } from "./viewport.ts";

// A row's id is its rowKey; an entrypoint's or service's, its node id.
export type Placed = { readonly id: string; readonly box: Box };
export type PlacedRow = Placed & { readonly row: Row };
export type Columns = {
  readonly entryPoints: readonly Placed[];
  readonly rows: readonly PlacedRow[];
  readonly services: readonly Placed[];
};
