// Builders of the elements the panes are made of.
import { entryPointGates, type Gate, gates } from "../model/gates.ts";
import type { Lookups } from "../model/lookups.ts";
import type { Row } from "../model/rows.ts";

export const pickButton = (document: Document, children: readonly Node[]): HTMLButtonElement => {
  const button = classed(parentElement(document, "button", children), ["pick"]);
  button.setAttribute("type", "button");
  return button;
};

export const chipsElement = (document: Document, lookups: Lookups, row: Row): HTMLElement =>
  chipList(document, [...entryPointGates(lookups, row), ...gates(lookups, row)]);

export const chipList = (document: Document, all: readonly Gate[]): HTMLElement =>
  classed(parentElement(document, "span", all.map((gate) => chipElement(document, gate))), ["chips"]);

const chipElement = (document: Document, gate: Gate): HTMLElement =>
  classed(
    parentElement(document, "span", [
      document.createTextNode(gate.label),
      ...(gate.classes.includes("ep") ? [textElement(document, "small", "ep")] : []),
    ]),
    ["chip", ...gate.classes],
  );

export const parentElement = <K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tag: K,
  children: readonly Node[],
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  element.replaceChildren(...children);
  return element;
};

// Classes only from known values (gates, risks, levels), never Traefik's strings.
export const classed = <E extends Element>(element: E, classes: readonly string[]): E => {
  element.setAttribute("class", classes.join(" "));
  return element;
};

export const textElement = <K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tag: K,
  text: string,
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
};

const isOutside = (dialog: HTMLDialogElement, event: MouseEvent): boolean => {
  const box = dialog.getBoundingClientRect();
  return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
};

/** The backdrop belongs to the dialog, so a click on it targets the dialog itself, outside its box. */
const closeOnOutsideClick = (dialog: HTMLDialogElement): void => {
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog || !isOutside(dialog, event)) return;
    dialog.close();
  });
};

/** The openers show the dialog as a modal; its Close button and a click outside close it. */
export const modalOnClick = (dialog: HTMLDialogElement, openers: readonly HTMLButtonElement[], close: HTMLButtonElement): void => {
  openers.forEach((opener) => {
    opener.addEventListener("click", () => {
      dialog.showModal();
    });
  });
  close.addEventListener("click", () => {
    dialog.close();
  });
  closeOnOutsideClick(dialog);
};
