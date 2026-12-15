// Load JSON opens graefik's snapshot dialog; the button works once the UI has
// started the module and shown its own (hidden) Snapshot button.
const open = document.getElementById("snapshot-open");
const load = document.getElementById("demo-load");
const sync = () => { load.disabled = open.hidden; };
load.addEventListener("click", () => open.click());
new MutationObserver(sync).observe(open, { attributes: true, attributeFilter: ["hidden"] });
sync();
// The sample is what the page starts with, so starting again restores it.
document.getElementById("demo-restore").addEventListener("click", () => location.reload());

// The indicator covers the page until the status line says what the graph
// holds, or that it cannot be had; the line starts empty and reads "Loading…"
// while a snapshot is fetched.
const status = document.getElementById("status");
const loading = document.getElementById("demo-loading");
const failed = document.getElementById("demo-failed");
const stateOf = (text) => (text === "" || text === "Loading…" ? "loading" : text === "Routing data unavailable" ? "failed" : "ready");
const showState = () => {
  const state = stateOf(status.textContent);
  loading.hidden = state === "ready";
  document.getElementById("demo-loading-text").hidden = state === "failed";
  failed.hidden = state !== "failed";
  tellStartPage(state);
};
// In the start page's frame: it swaps the screenshot for this page once it is ready.
const tellStartPage = (state) => {
  if (state !== "loading" && parent !== window) parent.postMessage(`graefik-demo-${state}`, location.origin);
};
new MutationObserver(showState).observe(status, { childList: true, characterData: true, subtree: true });
showState();

document.getElementById("demo-retry").addEventListener("click", () => location.reload());
