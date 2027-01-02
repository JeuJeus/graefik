# UI design

What the web UI shows, why, and the rules a change to it must keep. The goal:
see at a glance which hosts are exposed and how they are protected, with the
path of a single request as the drill-down.

How the routing is analysed is in [architecture](architecture.md); what each
marking means, in [markings](markings.md).

## Layout

- The graph is the main view. A panel beside it has three tabs, **Exposure**,
  **Lanes** and **Trace**; on a narrow screen it is a bottom sheet that never
  covers the header. It starts as just its handle, leaving the screen to the
  graph. Dragging the handle resizes the sheet, up to cover the graph or back
  down; let go, it settles at the nearest of handle only, its default height
  or full. A tap steps through the three and fits the graph to the room left;
  a drag leaves the graph as it is.
- The page itself never scrolls, only the panel's lists do.
- The header reads identity and status, then search and **At-risk hosts only**,
  then the actions. The keyboard order is the visual one. A long status or a
  wider font never moves the controls or adds a row.
- The header shortens its labels by its own width, not the window's or the kind
  of device: full labels, then short ones, then icons alone, all in one row from
  a tablet up. Narrower, the three zones stack and the short labels return.
- The status sums up the exposure: hosts reachable from the internet, those
  without a login in red, and hosts of unknown reach. Without the last, a setup
  that configures no public entrypoints would read as all clear. A way that
  redirects first serves nothing and doesn't count.
- The header doesn't name the Traefik host: the page would have to be told the
  API's address, which it doesn't need otherwise.
- One palette, light or dark as the system is unless the theme button says
  otherwise. Text keeps WCAG AA contrast (4.5:1) in both, lines and box borders
  3:1. The chosen theme applies before the first paint, so a reload never
  flashes the other one.

## The graph

Requests flow left to right: entrypoints, router rows, services.

- **One row per router and entrypoint**, because a router's exposure can differ
  per entrypoint. Rows come in the order Traefik tries them, as the server
  computes it; the UI never sorts by priority itself.
- **Row labels** show what the rule matches, host and path, not the router's
  name; that is the row's accessible name.
- **Zones** (Internet, LAN, unknown reach) show on the entrypoints and as bands
  behind the rows, so they stay readable when the placement mixes them.
- **Child routers** sit below their parent, indented.
- **Dashes** mean absent, disabled or unused; **dots** mean unknown reach or a
  placeholder.
- **Placeholder:** `noop@internal`, while redirect routers alone use it, because
  no request ever arrives there.
- **Entrypoint redirects** are a line between the two entrypoints, because
  Traefik generates their routers. Your own redirect middleware stays a chip on
  its row.
- **Help bubbles** explain boxes the user's configuration never mentions: the
  placeholder and an unused `@docker` service.
- **The legend** explains the main boxes and the chips.

### Placement

The rows of an entrypoint keep Traefik's order. Everything else is placed so that
lines cross as little as possible first, and run as level as possible second. The
same routing always gives the same graph, whatever order the API lists it in, so
a reload never reshuffles it.

### Risk border

A row's border says how exposed it is, red, amber or plain, so the riskiest
rows stand out. When each applies: [markings](markings.md#risk-border).

### Middleware chips

- Each row shows its router's own middlewares, coloured by role. The
  entrypoint's stay on the entrypoint box, so rows stay short; elsewhere they
  carry an `ep` badge.
- A dashed "no login" chip marks a way in without one. A "redirected" chip marks
  a row its entrypoint redirects first: it serves nothing there.
- When chips don't fit, a "+N" pill counts the hidden ones. The last ones stay
  visible, because the login, or the lack of one, comes last. The accessible name
  lists them all.

## Exposure tab

- **Host cards** come worst first. A card's level is the worst risk among its
  rows, so the panel agrees with the graph.
- A card lists the host's **ways in** with the middlewares that run, in order. A
  way is listed only where the router really has one, never for a disabled
  router. A child router is listed under the hosts a request can have when it
  reaches it.
- **Findings** follow, errors before warnings before notes, those of one kind
  grouped, coloured as [markings](markings.md) says.
- With no findings the list says so, so it doesn't look broken.

## Lanes tab

One list per entrypoint, in the order Traefik tries the routers: the first match
from the top wins. Notes say where the order is undefined, or rests only on the
assumed provider precedence.

- A line at the top says how to read the lanes; each lane labels its priority
  column once.
- A priority equal to its rule's length, Traefik's default, is muted; any other
  is bold in the text colour, as that line says, so rows stay one number high;
  screen readers hear "rule length". Traefik's API reports only the priority in use,
  not whether it was set, so a priority set to exactly that length looks the same.
- A priority too long for its column is shortened (`2⁶³−2` for Traefik's own
  redirect routers); screen readers get the exact number.

## Trace tab

- The tab shows the verdict, the path taken and the routers that might take the
  request instead, not every router tried.
- The verdict has the risk of the last router's row, so it agrees with the graph.
  A request that reaches no service is a note when Traefik stops it on purpose
  (rejected, redirected) and a warning when the routing is at fault.
- The URL field opens its own list of the URLs the routing names on the chosen
  entrypoint, not the browser's form history: each host a rule names as it is,
  with each path it names (the root if none), over https for a TLS router.
  Hosts and paths given only as patterns are left out, and so are child
  routers, whose scheme and paths depend on their parents. Any other URL can
  still be typed.
- The list says it is built from the rules and that a URL may match another
  router, or none: a router tried earlier may take it, and a rule's hosts and
  paths from different `||` branches combine into URLs the rule doesn't match.
- Typing, Down or a click opens the list; "/" only focuses the field. Typing
  narrows it, the part typed in bold. Up and Down move through it,
  Enter or a click fills the URL in without tracing it; Escape closes the list
  before it leaves the field. The Trace button sits beside the field, so the
  list never covers it.
- A way's **Trace** button runs the trace at once when host and path are exact;
  otherwise it fills in what is known and leaves the rest to the user.
- Only the latest trace is shown, never one of data since refreshed.

## Selection

Selecting something lights its part of the graph and dims the rest, so the graph
and the panel always show the same thing.

- A router row selects its hosts, with every way into them and their cards; a row
  that matches any host selects only its own path.
- Selections made in the panel move the view to the lit boxes. Selecting in the
  graph doesn't: the box is where the user is already looking. The exception,
  accepted: a click focuses the box first, which pans a partly hidden one into
  view.
- Selecting never changes a box's own look: its border is its risk.
- Only edges a lit way runs along light up.

## Search and at-risk hosts only

Both filter hosts, not findings.

- The search matches host names, router names and paths, ignoring case.
- At-risk hosts only keeps the hosts with a red or amber row; a note alone flags
  nothing.
- The Exposure tab hides the other cards. The graph only fades their rows and
  keeps its layout, so nothing jumps while typing.

## Keyboard

- The `?` dialog lists the shortcuts. One table drives both, so the dialog never
  lists a key that does something else.
- A shortcut does what its button or a click would.
- Shortcuts are single keys that work outside form fields, with no switch to turn
  them off. That misses WCAG 2.1.4 (speech input can set one off by accident), a
  trade-off accepted for a tool used mostly with a keyboard and mouse.
- Keys pressed with Ctrl, Alt or Meta stay the browser's. In a form field only
  `Esc` is a shortcut, and any open dialog pauses them all.

## About

- An **About** button ends the footer's links, and on a phone the sheet's
  copy of them. It opens a dialog, not a page, so it is a button that reads as
  a link.
- The dialog shows the running version, what Graefik does, the copyright and
  license, the third-party software in it, and links to the source, the
  documentation and the issue tracker. A version that can't be read is
  "unavailable", nothing more.
- The third-party software is listed by hand: a test fails when the list and
  the modules compiled into the server and the WebAssembly module differ.
- The browser demo has no server to ask: the dialog says it is the demo, and
  adds TinyGo, whose runtime the demo's module carries.

## Implementation constraints

- Traefik's names and texts only ever become text or accessible names, never
  markup; why and how: [threat model](threat-model.md), "Stored XSS".
- Every box is a keyboard-reachable button with an accessible name; the tabs
  follow the ARIA tab pattern.
- Media queries on width and touch choose the phone layout, except the header's.
  The graph still opens fitted as a whole there; pinch zooms in.
