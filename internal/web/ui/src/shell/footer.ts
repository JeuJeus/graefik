// The version beside the name in the footer and the sheet: asked of the
// server once. The demo page answers from WebAssembly and has no server, so
// it never asks.
import { parseVersionJSON, type VersionLabel, versionLabel } from "../model/version.ts";

export const showVersion = async (document: Document): Promise<void> => {
  const version = await fetchVersion().catch(reportFailure);
  if (version === undefined) return;
  document.querySelectorAll<HTMLElement>(".version").forEach((slot) => {
    slot.replaceChildren(document.createTextNode(" "), versionNode(document, versionLabel(version)));
  });
};

const fetchVersion = (): Promise<string> =>
  fetch("/api/version")
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${String(response.status)}`))))
    .then((json: unknown) => parseVersionJSON(json) ?? Promise.reject(new Error("unexpected shape of the version JSON")));

// Text always; a link only to a release's notes, which versionLabel checked.
const versionNode = (document: Document, label: VersionLabel): Node =>
  label.releaseNotes === undefined ? document.createTextNode(label.text) : releaseLink(document, label.text, label.releaseNotes);

const releaseLink = (document: Document, text: string, href: string): HTMLAnchorElement => {
  const link = document.createElement("a");
  link.textContent = text;
  link.setAttribute("href", href);
  link.setAttribute("target", "_blank");
  link.setAttribute("rel", "noopener noreferrer");
  return link;
};

// The footer just leaves the version out; the console says why.
const reportFailure = (reason: unknown): undefined => {
  console.warn(`Version unavailable: ${String(reason)}`);
  return undefined;
};
