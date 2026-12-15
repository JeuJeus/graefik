// Load JSON opens graefik's snapshot dialog; the button works once the UI has
// started the module and shown its own (hidden) Snapshot button.
const open = document.getElementById("snapshot-open");
const load = document.getElementById("demo-load");
const sync = () => { load.disabled = open.hidden; };
load.addEventListener("click", () => open.click());
new MutationObserver(sync).observe(open, { attributes: true, attributeFilter: ["hidden"] });
sync();
