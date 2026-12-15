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
// while a snapshot is fetched. Only the first answer counts: later "Routing
// data unavailable" is a snapshot that did not load, and the demo still works.
const LOAD_TIMEOUT_MS = 45_000; // a stalled download fires no event
const status = document.getElementById("status");
const cover = document.getElementById("demo-loading");
const message = document.getElementById("demo-message");
const retry = document.getElementById("demo-retry");
const stateOf = (text) => (text === "" || text === "Loading…" ? "loading" : text === "Routing data unavailable" ? "failed" : "ready");
// In the start page's frame: it swaps the screenshot for this page once it is ready.
const tellStartPage = (state) => {
  if (parent !== window) parent.postMessage(`graefik-demo-${state}`, location.origin);
};
const settle = (state) => {
  observer.disconnect();
  clearTimeout(timer);
  if (state === "ready") cover.hidden = true;
  else showFailure();
  tellStartPage(state);
};
const showFailure = () => {
  message.textContent = "The demo didn't load.";
  cover.querySelector(".demo-spinner").hidden = true;
  retry.hidden = false;
  retry.focus({ preventScroll: true });
};
const settleIfAnswered = () => {
  const state = stateOf(status.textContent);
  if (state !== "loading") settle(state);
};
const observer = new MutationObserver(settleIfAnswered);
const timer = setTimeout(() => settle("failed"), LOAD_TIMEOUT_MS);
observer.observe(status, { childList: true, characterData: true, subtree: true });
settleIfAnswered(); // the module may have answered before this deferred script ran
retry.addEventListener("click", () => location.reload());
