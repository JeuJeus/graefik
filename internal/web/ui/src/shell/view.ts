// Pan and zoom of the graph: wheel, pointers and the view they set.
import { fit, follow, type Point, transformOf, type Viewport, wheelFactor, zoomAt } from "../graph/viewport.ts";
import type { Page } from "./page.ts";
import type { Ref, State } from "./state.ts";

// Measured like the pointers (pointOf), so fit and gestures share one box.
export const sizeOf = (element: Element): { readonly width: number; readonly height: number } => {
  const area = element.getBoundingClientRect();
  return { width: area.width, height: area.height };
};

export const setView = (page: Page, state: Ref, view: Viewport): void => {
  state.current = { ...state.current, view };
  page.viewport.setAttribute("transform", transformOf(view));
  page.nodeHelp.hidePopover(); // its bubble has moved away
};

// The whole graph in the window; remembered, so a resize can tell whether the user has moved it since.
export const fitToWindow = (page: Page, state: Ref): void => {
  const fitted = fit(state.current.drawn.bounds, sizeOf(page.drawing));
  setView(page, state, fitted);
  state.current = { ...state.current, fitted };
};

export const refitOnResize = (page: Page, state: Ref): void => {
  page.drawing.ownerDocument.defaultView?.addEventListener("resize", () => {
    page.nodeHelp.hidePopover(); // its bubble may move
    refitIfUntouched(page, state);
  });
};

/** Fits the graph to its room again, unless the user has panned or zoomed it since the last fit. */
export const refitIfUntouched = (page: Page, state: Ref): void => {
  if (!isUntouched(state.current)) return;
  fitToWindow(page, state);
};

const isUntouched = ({ view, fitted }: State): boolean =>
  view.x === fitted?.x && view.y === fitted.y && view.scale === fitted.scale;

// One press zooms about as much as a few wheel notches.
export const keyZoomFactor = 1.25;

export const zoomAtMiddle = (page: Page, state: Ref, factor: number): void => {
  const size = sizeOf(page.drawing);
  setView(page, state, zoomAt(state.current.view, { x: size.width / 2, y: size.height / 2 }, factor));
};

export const zoomOnWheel = (page: Page, state: Ref): void => {
  page.drawing.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault(); // the wheel zooms the graph, not the page
      setView(page, state, zoomAt(state.current.view, pointOf(page, event), wheelFactor(event)));
    },
    { passive: false },
  );
};

export const panAndPinchOnPointers = (page: Page, state: Ref): void => {
  page.drawing.addEventListener("pointerdown", (event) => {
    press(state, event.pointerId, pointOf(page, event));
  });
  page.drawing.addEventListener("pointermove", (event) => {
    move(page, state, event);
  });
  ["pointerup", "pointercancel"].forEach((type) => {
    page.drawing.addEventListener(type, (event) => {
      if (!(event instanceof PointerEvent)) return;
      release(state, event.pointerId);
    });
  });
};

const press = (state: Ref, pointerId: number, point: Point): void => {
  const pointers = new Map([...state.current.pointers, [pointerId, point]]);
  state.current = { ...state.current, pointers, pressedAt: point, dragged: false };
};

// Captured only once it is a drag, so a plain click still reaches the node.
// No button held means its release went elsewhere (a context menu took it).
const move = (page: Page, state: Ref, event: PointerEvent): void => {
  if (isReleased(event)) {
    release(state, event.pointerId);
    return;
  }
  const before = state.current.pointers;
  if (!before.has(event.pointerId)) return;
  const point = pointOf(page, event);
  const after = new Map([...before, [event.pointerId, point]]);
  const dragged = state.current.dragged || isDrag(state.current.pressedAt, point);
  state.current = { ...state.current, pointers: after, dragged };
  if (!dragged) return;
  page.drawing.setPointerCapture(event.pointerId);
  setView(page, state, follow(state.current.view, [...before.values()], [...after.values()]));
};

const isReleased = (event: PointerEvent): boolean => event.buttons === 0;

// A hand on a mouse or a finger on glass wobbles a little during a click.
const dragThreshold = 4;

const isDrag = (pressedAt: Point | undefined, point: Point): boolean =>
  pressedAt !== undefined && Math.hypot(point.x - pressedAt.x, point.y - pressedAt.y) > dragThreshold;

const release = (state: Ref, pointerId: number): void => {
  const pointers = new Map([...state.current.pointers].filter(([id]) => id !== pointerId));
  state.current = { ...state.current, pointers };
};

const pointOf = (page: Page, event: MouseEvent): Point => {
  const area = page.drawing.getBoundingClientRect();
  return { x: event.clientX - area.left, y: event.clientY - area.top };
};
