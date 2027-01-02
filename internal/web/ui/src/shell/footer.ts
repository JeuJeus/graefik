// The version beside the name in the footer and the sheet, and in the About
// dialog: asked of the server once. The demo page answers from WebAssembly and has no server, so
// it never asks.
import { parseVersionJSON, type VersionLabel, versionLabel } from "../model/version.ts";
import { textElement } from "./dom.ts";
import type { Page } from "./page.ts";
import { fetchText } from "./source.ts";

export const showVersion = async (page: Page): Promise<void> => {
  const version = await fetchVersion().catch(reportFailure);
  if (version === undefined) return;
  const document = page.about.ownerDocument;
  const label = versionLabel(version);
  document.querySelectorAll<HTMLElement>(".version").forEach((slot) => {
    slot.replaceChildren(document.createTextNode(" "), versionNode(document, label));
  });
  page.aboutVersion.replaceChildren(versionNode(document, label));
};

const fetchVersion = (): Promise<string> =>
  fetchText("/api/version")
    .then((body): unknown => JSON.parse(body))
    .then((json) => parseVersionJSON(json) ?? Promise.reject(new Error("unexpected shape of the version JSON")));

// Text always; a link only to a release's notes, which versionLabel checked.
const versionNode = (document: Document, label: VersionLabel): Node =>
  label.releaseNotes === undefined ? document.createTextNode(label.text) : releaseLink(document, label.text, label.releaseNotes);

const releaseLink = (document: Document, text: string, href: string): HTMLElement => {
  const link = textElement(document, "a", text);
  link.setAttribute("href", href);
  link.setAttribute("target", "_blank");
  link.setAttribute("rel", "noopener noreferrer");
  return link;
};

// The footer just leaves the version out and the About dialog keeps saying it
// is unavailable; the console says why.
const reportFailure = (reason: unknown): undefined => {
  console.warn(`Version unavailable: ${String(reason)}`);
  return undefined;
};
