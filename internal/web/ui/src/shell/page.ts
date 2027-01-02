// The page elements the shell works with, found once.

/** The page elements the UI works with. */
export type Page = {
  readonly status: HTMLElement;
  readonly refresh: HTMLButtonElement;
  readonly search: HTMLInputElement;
  readonly atRiskOnly: HTMLButtonElement;
  readonly theme: HTMLButtonElement;
  readonly themeName: HTMLElement;
  readonly helpButton: HTMLButtonElement;
  readonly help: HTMLDialogElement;
  readonly helpKeys: HTMLElement;
  readonly helpClose: HTMLButtonElement;
  readonly legendButtons: readonly HTMLButtonElement[];
  readonly legend: HTMLDialogElement;
  readonly legendClose: HTMLButtonElement;
  readonly snapshotOpen: HTMLButtonElement;
  readonly snapshot: HTMLDialogElement;
  readonly snapshotText: HTMLTextAreaElement;
  readonly snapshotFile: HTMLInputElement;
  readonly snapshotLoad: HTMLButtonElement;
  readonly snapshotClose: HTMLButtonElement;
  readonly snapshotError: HTMLDialogElement;
  readonly snapshotErrorClose: HTMLButtonElement;
  readonly aboutButtons: readonly HTMLButtonElement[];
  readonly about: HTMLDialogElement;
  readonly aboutVersion: HTMLElement;
  readonly aboutYears: HTMLElement;
  readonly versionSlots: readonly HTMLElement[];
  readonly aboutClose: HTMLButtonElement;
  readonly tinyGoNotice: HTMLElement;
  readonly panel: HTMLElement;
  readonly exposureTab: HTMLElement;
  readonly lanesTab: HTMLElement;
  readonly drawing: SVGSVGElement;
  readonly viewport: SVGGElement;
  readonly bands: SVGGElement;
  readonly edges: SVGGElement;
  readonly nodes: SVGGElement;
  readonly tabs: HTMLElement;
  readonly sheetHandle: HTMLButtonElement;
  readonly findings: HTMLElement;
  readonly noFindings: HTMLElement;
  readonly hosts: HTMLElement;
  readonly hiddenNote: HTMLElement;
  readonly nodeHelp: HTMLElement;
  readonly placeholderHelp: HTMLElement;
  readonly defaultServiceHelp: HTMLElement;
  readonly defaultServiceText: HTMLElement;
  readonly sectionBar: HTMLElement;
  readonly hostCount: HTMLElement;
  readonly findingCount: HTMLElement;
  readonly lanes: HTMLElement;
  readonly traceTab: HTMLElement;
  readonly traceForm: HTMLFormElement;
  readonly traceEntryPoint: HTMLSelectElement;
  readonly traceURL: HTMLInputElement;
  readonly traceSuggestionsBox: HTMLElement;
  readonly traceSuggestionsHeading: HTMLElement;
  readonly traceSuggestions: HTMLUListElement;
  readonly traceButton: HTMLButtonElement;
  readonly traceStatus: HTMLElement;
  readonly traceResult: HTMLElement;
};

export const findPage = (document: Document): Page | undefined => {
  const candidates = {
    ...findHeader(document),
    ...findHelp(document),
    ...findLegend(document),
    ...findSnapshot(document),
    ...findAbout(document),
    panel: document.querySelector<HTMLElement>("#panel"),
    exposureTab: document.querySelector<HTMLElement>("#tab-exposure"),
    lanesTab: document.querySelector<HTMLElement>("#tab-lanes"),
    ...findDrawing(document),
    tabs: document.querySelector<HTMLElement>("#panel [role=tablist]"),
    sheetHandle: document.querySelector<HTMLButtonElement>("#panel .sheet-handle"),
    ...findExposurePane(document),
    lanes: document.querySelector<HTMLElement>("#pane-lanes"),
    ...findTracePane(document),
  };
  return isComplete(candidates) ? candidates : undefined;
};

const findDrawing = (document: Document) => ({
  drawing: document.querySelector<SVGSVGElement>("#graph svg"),
  viewport: document.querySelector<SVGGElement>("#viewport"),
  bands: document.querySelector<SVGGElement>("#bands"),
  edges: document.querySelector<SVGGElement>("#edges"),
  nodes: document.querySelector<SVGGElement>("#nodes"),
});

const findHeader = (document: Document) => ({
  status: document.querySelector<HTMLElement>("#status"),
  refresh: document.querySelector<HTMLButtonElement>("#refresh"),
  search: document.querySelector<HTMLInputElement>("#search"),
  atRiskOnly: document.querySelector<HTMLButtonElement>("#at-risk-only"),
  theme: document.querySelector<HTMLButtonElement>("#theme"),
  themeName: document.querySelector<HTMLElement>("#theme-name"),
});

const findHelp = (document: Document) => ({
  helpButton: document.querySelector<HTMLButtonElement>("#help"),
  help: document.querySelector<HTMLDialogElement>("#help-dialog"),
  helpKeys: document.querySelector<HTMLElement>("#help-keys"),
  helpClose: document.querySelector<HTMLButtonElement>("#help-close"),
});

const findLegend = (document: Document) => ({
  legendButtons: [...document.querySelectorAll<HTMLButtonElement>(".legend-open")],
  legend: document.querySelector<HTMLDialogElement>("#legend-dialog"),
  legendClose: document.querySelector<HTMLButtonElement>("#legend-close"),
});

const findSnapshot = (document: Document) => ({
  snapshotOpen: document.querySelector<HTMLButtonElement>("#snapshot-open"),
  snapshot: document.querySelector<HTMLDialogElement>("#snapshot-dialog"),
  snapshotText: document.querySelector<HTMLTextAreaElement>("#snapshot-text"),
  snapshotFile: document.querySelector<HTMLInputElement>("#snapshot-file"),
  snapshotLoad: document.querySelector<HTMLButtonElement>("#snapshot-load"),
  snapshotClose: document.querySelector<HTMLButtonElement>("#snapshot-close"),
  snapshotError: document.querySelector<HTMLDialogElement>("#snapshot-error"),
  snapshotErrorClose: document.querySelector<HTMLButtonElement>("#snapshot-error-close"),
});

const findAbout = (document: Document) => ({
  aboutButtons: [...document.querySelectorAll<HTMLButtonElement>(".about-open")],
  about: document.querySelector<HTMLDialogElement>("#about-dialog"),
  aboutVersion: document.querySelector<HTMLElement>("#about-version"),
  aboutYears: document.querySelector<HTMLElement>("#about-years"),
  versionSlots: [...document.querySelectorAll<HTMLElement>(".version")],
  aboutClose: document.querySelector<HTMLButtonElement>("#about-close"),
  tinyGoNotice: document.querySelector<HTMLElement>("#notice-tinygo"),
});

const findExposurePane = (document: Document) => ({
  findings: document.querySelector<HTMLElement>("#findings"),
  noFindings: document.querySelector<HTMLElement>("#no-findings"),
  hosts: document.querySelector<HTMLElement>("#hosts"),
  hiddenNote: document.querySelector<HTMLElement>("#hidden-note"),
  nodeHelp: document.querySelector<HTMLElement>("#node-help"),
  placeholderHelp: document.querySelector<HTMLElement>("#placeholder-help"),
  defaultServiceHelp: document.querySelector<HTMLElement>("#default-service-help"),
  defaultServiceText: document.querySelector<HTMLElement>("#default-service-text"),
  sectionBar: document.querySelector<HTMLElement>("#section-bar"),
  hostCount: document.querySelector<HTMLElement>("#host-count"),
  findingCount: document.querySelector<HTMLElement>("#finding-count"),
});

const findTracePane = (document: Document) => ({
  traceTab: document.querySelector<HTMLElement>("#tab-trace"),
  traceForm: document.querySelector<HTMLFormElement>("#trace-form"),
  traceEntryPoint: document.querySelector<HTMLSelectElement>("#trace-entrypoint"),
  traceURL: document.querySelector<HTMLInputElement>("#trace-url"),
  traceSuggestionsBox: document.querySelector<HTMLElement>("#trace-suggestions-box"),
  traceSuggestionsHeading: document.querySelector<HTMLElement>("#trace-suggestions-heading"),
  traceSuggestions: document.querySelector<HTMLUListElement>("#trace-suggestions"),
  traceButton: document.querySelector<HTMLButtonElement>("#trace-form button"),
  traceStatus: document.querySelector<HTMLElement>("#trace-status"),
  traceResult: document.querySelector<HTMLElement>("#trace-result"),
});

const isComplete = (candidates: { readonly [K in keyof Page]: Page[K] | null }): candidates is Page =>
  Object.values(candidates).every((element) => element !== null);
