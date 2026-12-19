# UI design

What the web UI shows and why it shows it that way. The goal: see at a
glance which hosts are exposed and how they are protected, with the path of
a single request as the drill-down. The graph stays the main view.

How the routing is analysed (orders, findings, zones, the trace) is in
[architecture](architecture.md); this page covers how the UI presents it.

## Layout

- The graph takes about two thirds of the width; a panel on its right has
  three tabs: **Exposure**, **Lanes** and **Trace**. The graph and the panel
  stay in step (see [Selection](#selection)).
- On a narrow screen the panel becomes a bottom sheet below the graph that
  a handle expands up to the header, never over it. The graph keeps its whole-graph fit on a phone (pinch to zoom).
- The page itself never scrolls: it is as tall as the visible window (a
  phone's address bar included), and only the panel's lists scroll.
- A header bar: the logo and the title, then the status, the search (with its `/` key
  shown where there is a keyboard), the **At-risk hosts only** switch, **Reload**, the
  theme and the help, each button with an icon of its own (own SVG files in `ui/icons/`, served from the same origin and drawn through a CSS mask in the button's ink so they follow
  both themes; the theme button shows the icon of the theme in use: monitor, sun or moon). The status sums up the exposure: "3 hosts reachable from the
  internet, 1 without a login; 9 of unknown reach. 12 findings.", the
  hosts without a login in red (in plain text when there are none). The unknown reach (hosts not reachable
  from the Internet with a way on an entrypoint of unknown zone) is named
  only when there are any; without it, a setup that configures no public
  entrypoints would read as all clear. A way that redirects before reaching
  the router (an entrypoint redirect, or a redirect middleware) serves
  nothing, so it counts toward neither.
- The header doesn't name the Traefik host: the page would have to be told
  the API's address, which it doesn't need otherwise.
- From a tablet up (about 768px wide) the header is one row: its
  controls are set at 14px beside the 13px status, the status wraps within
  the room left, in as many lines as its text needs (the text is dynamic: it
  grows with the hosts and findings, and never pushes the controls onto
  another row), and the search keeps at least a few characters. Below about 1100px the buttons shorten to what they do, so
  they fit: **At-risk** (accessible name still "At-risk hosts only") and the theme
  button, which shows only the theme ("Dark", name still "Theme: dark"). From 768px to
  about 900px the room is too small for icon and label together: Snapshot, Reload, the theme, Keys and Legend show
  only their icon, the label staying the accessible name. No button breaks its label. On a
  phone, below about 768px wide (touch or mouse), the header is two rows: the
  title with the status, then the search with the at-risk switch beside it, and the buttons. Below about 500px
  (a phone held upright) it is three: the search with its switch takes a row of its own, and
  the buttons the third. The red part of the status moves to the next line
  whole instead of breaking inside, as "1 without a login".
- A Legend button floating over the graph's upper left opens the
  legend, a native dialog like Keys: the kinds of boxes, a separator, then
  every middleware chip with its meaning. `l` opens it too; while it is
  open the shortcuts wait, and `Esc`, Close or a click outside closes it. On a touch screen
  the button moves into the header, beside the theme button, where Keys
  would be. It is read by screen readers.
- A quiet footer below the graph and the panel: on the left the name with
  the running version, "not affiliated with Traefik Labs"; on the right
  **Source (AGPL-3.0-or-later)** and **Report an issue**. A release version links
  to its release notes, `dev` (any build but a release) is plain text, and
  the demo page, which has no server, shows no version. Every link opens
  in a new tab, without an opener or referrer. The two sides share a line
  where they fit and stack otherwise. Where the panel is a bottom sheet the
  footer would take the graph's height, so its lines end the sheet instead:
  the sheet then scrolls as one, the open tab's content followed by them,
  and its handle and tabs stay in place. So on a phone the tabs share one
  scroll position, where beside the graph each tab keeps its own.
- Colours come from one palette, light or dark as the system is; the
  page, its header and the native controls all follow it, so text keeps
  at least WCAG AA contrast (4.5:1) in both. The graph's edges, arrowheads
  and plain box borders reach 3:1 against its background (WCAG 1.4.11).
- The theme button in the header overrides the system: each click goes
  from "Theme: system" to "Theme: light", "Theme: dark" and back. The
  button names the theme chosen, not the one it switches to, and keeps the
  width of its longest label so the header does not move. The choice
  is kept in the browser, and applied before the page is first drawn, so
  a reload never flashes the system's theme first. A browser that refuses
  the page its storage still switches the theme, for that visit only.

## The graph

Requests flow left to right in three columns: entrypoints, router rows,
services.

- **Entrypoints** are grouped by zone (Internet, then LAN, then unknown
  reach) to start with, then in the order that keeps the graph's lines
  straightest, whatever their zone (see [Placement](#placement)). Each box shows its name and
  port, its zone, and its own middlewares or the entrypoint it redirects to.
  An entrypoint of unknown reach has a dotted border.
- **One row per router and entrypoint.** A router on two entrypoints is two
  rows, because its exposure can differ per entrypoint. Each entrypoint's
  rows come in the order Traefik tries them: its plain routers first, then
  its TLS routers. The UI does not sort by priority itself; it uses the order
  the server computes.
- **Zone bands** lie behind the rows: a run of rows whose entrypoints share a
  zone sits on one band, all alike in width, with the zone's short name
  (Internet, LAN, Unknown) in muted text in its top left corner (Internet
  darker than LAN, unknown reach dotted), so the zones stay readable although
  the order of the entrypoints no longer keeps them together. The entrypoint
  boxes end before the bands begin.
- **Child routers** sit right below their parent, indented, on each of the
  root's entrypoints. Disabled routers come last, drawn dashed.
- **Row labels** show what the rule matches: host and path (`any host` when
  the rule names no host). Several hosts or paths show as the first one plus
  a count (`a.example/api +2`). The router's name is the row's accessible
  name; a rule graefik cannot read is labelled with the router's name.
- **Services** sit beside the rows that use them. A service no router uses
  is dashed and labelled "unused".
- **Placeholder service.** `noop@internal`, while redirect routers alone use
  it, is muted, dotted and in italics, and the legend names the kind.
- **Help bubbles.** A box that needs explaining has a **?** inside its right end: the
  placeholder service, and an unused `@docker` service (where Traefik's
  default service comes from, the finding's own text). It opens a tooltip
  beside it with a link to Traefik's documentation and a **Close** button;
  Escape, a click elsewhere, panning, zooming or resizing close it too.
- **Entrypoint redirects.** Traefik's generated redirect routers are not
  drawn as rows; the redirect is a "redirects" line between the two
  entrypoints instead: straight when the boxes are adjacent, otherwise
  round the boxes between them, in a gutter left of the entrypoint column.
  A redirect middleware of your own stays an ordinary row with a redirect
  chip.

### Placement

The router rows are fixed: each entrypoint's in the order Traefik tries
them. Everything else is placed so
that the lines from entrypoints to rows and from rows to services cross as
few others as possible first, and run as little up or down as possible
second:

- **Order of the services:** by the average height of the rows that use
  them; then neighbours swap wherever that crosses fewer of their lines.
- **Order of the entrypoints,** each with its rows: by zone, then by name to
  start with; then neighbours swap wherever the whole graph crosses fewer
  lines, or as many but shorter ones. Each try lays the graph out again, so
  a large graph gets fewer tries (all rows laid out at most 50,000 times in
  all) and stays fast however many entrypoints it has.
- **Height of a box:** where the sum of its lines' heights up or down is
  least: level with its row, or anywhere between the middle two of its rows.
  Boxes that would overlap move together to where their lines are shortest
  in sum, rather than each pushing the next one down; an entrypoint that
  redirects everything keeps room for its "redirects" line. Entrypoints and
  services that are linked to no row go below everything else, by name.
- The same routing always gives the same graph, whatever order the API
  lists it in, so a reload never reshuffles it.

### Risk border

A row's border says how exposed it is, so the riskiest rows stand out:

- **Red:** it serves without a login on an Internet-facing entrypoint, or
  its login can be bypassed (the same rule without a login on another
  entrypoint, or a router tried before it that takes its requests).
- **Amber:** it serves without a login on an entrypoint of unknown reach,
  or it has any other warning or error.
- **Plain:** everything else: LAN-only without a login, behind a login, or
  redirecting.

Serving a LAN-only entrypoint without a login is not reported as a
finding: that is a common, deliberate setup.

### Middleware chips

Each row shows its router's own middlewares as chips at its right end,
coloured by role (allow-list, ban, login, redirect, other, missing) and
named without their `@provider` suffix. When the row's way in has no login,
a dashed "no login" chip marks the gap, red on an Internet-facing
entrypoint. A row whose entrypoint redirects every request before the
router is tried shows a "redirected" chip in the redirect colour (unless a
redirect middleware of its own already shows), on the graph and its host
card: it serves nothing there. A middleware the entrypoint already runs is
marked as running twice. A middleware of the role "other" is a solid chip; dashes are
kept for what is absent, disabled or unused. The entrypoint's own middlewares stay on the entrypoint box, so rows
stay short.

A row keeps at least 150px for its label. When its chips would take more, the
last ones stay (a row's login, or the lack of one, comes last) and a "+N"
pill in front counts the others; the host card on the Exposure tab and the
box's accessible name list them all. An entrypoint box likewise names as
many whole middlewares as fit, then ", +N"; its accessible name lists them all.

## Exposure tab

- A **section bar** stays at the top while the tab (on a phone, the sheet)
  scrolls: "Hosts 12" and "Findings 5", counting what the tab lists, so the
  host count follows the search and At-risk hosts only. A button jumps to its
  section and is marked (`aria-current`) while that section is in view: the
  findings once their heading reaches the bar or the end is scrolled to.
  What the graph selects or the keyboard focuses is scrolled clear of the bar.
- The two sections are divided by a line. Hosts and findings read alike: a
  bar in the item's colour down its left side, the same room between items,
  no boxes. A way's **Trace** button sits beside it.
- **Host cards**, one per host a router serves, worst first, then by name.
  A card's level is the worst risk among its rows, so the panel agrees with
  the graph.
- Each card lists its **ways in**: entrypoint, zone and paths, then the
  middlewares that run, the entrypoint's first (badged `ep`), then the
  router's. A way is listed only where the router really has a way in on
  that entrypoint, and never for a disabled router.
- A child router is listed under the hosts a request can actually have when
  it reaches it, as narrowed by its parents.
- **Findings** after the host cards, errors before warnings before notes.
  Findings of one level and title are one line with their count ("Note
  Public router without login · 7") that opens to the nodes they name,
  each name selecting its node in the graph; a kind found once is listed
  with its node, its title selecting it.
  Its bar and level word take the more severe of its level's colour and
  the risk the graph shows on that node's rows: a note about a router drawn
  red is red too, while an error stays red even on an amber row.
  With no findings the list gives way to one muted line, "No findings:
  nothing in the routing needs a look.", so the section does not look broken
  or still loading; the section bar still counts "Findings 0".

## Lanes tab

One list per entrypoint (by zone, then name), in the order Traefik tries
the routers (plain, then TLS, each route noting TLS), with priority, rule
and chips. A note above the lanes says that the first match
from the top wins, that the number is the router's priority and that it is
the rule's length when unset; a priority
over six characters is written as an expression (`2⁶³−2`, `≈1.4×10⁶`),
while screen readers get the exact number. Notes say where the order is undefined (same priority) or rests only on the assumed
provider precedence. An entrypoint that redirects everything has a lane too,
saying where first ("Redirects everything to web"); disabled routers come
last, under a "Disabled" heading.

## Trace tab

- Pick an entrypoint (listed top to bottom as the graph draws them, e.g.
  "websecure :443 · LAN, inferred"), enter a URL: the server works out where
  that request goes. The tab shows the verdict (reaches a service, 404, redirected,
  rejected, ambiguous), the path through entrypoint, routers and their
  middlewares to the service and its servers, and the routers that might
  take the request instead.
- The verdict is coloured with the risk of the last router's row on that
  entrypoint, so it agrees with the graph and the host cards. A request that
  reaches no service is a note when Traefik stops it on purpose (rejected,
  redirected) and a warning when the routing is at fault (no router matches,
  a tie, a redirect loop).
- Each way in on a host card has a **Trace** button. With an exact host and
  path it fills the form and runs the trace at once; with any host or a
  pattern it fills in what is known (entrypoint, scheme, exact parts) and
  leaves the URL field focused for the user to finish.
- Only the latest trace is shown: an answer to an earlier trace, or to a
  trace of data since refreshed, is dropped.
- The tab shows the path taken, not every router tried.

## Selection

Selecting something lights its part of the graph and dims the rest to 45% opacity (the same fade as the filter's, so faded text keeps its contrast), so the
graph and the panel always show the same thing.

- **Clicking a router row** selects its hosts: every way into them lights
  up (entrypoint, parent rows, the row, its service), their host cards are
  marked, the Exposure tab opens and scrolls to the first card. A row that
  matches any host lights only its own path.
- **Clicking an entrypoint** lights the paths of its rows; **clicking a
  service** lights the paths of the rows that use it, or only the service
  when none does. Clicking the background clears the selection, and so does
  a refresh.
- **Selecting in the panel** lights the graph too: a host card's name, a
  finding's title, a Lanes route's rule, and every trace result.
- **The view moves only for selections made in the panel**: it centres the
  lit boxes and zooms out if they don't fit, but never zooms in. Selecting
  in the graph never moves the view: the box is where the user is already
  looking.
- Selecting changes no box's own look (its border is its risk); only the
  edges a lit way runs along are highlighted. Two lit boxes don't light the
  edge between them on their own: a host served on both web and websecure
  leaves the "redirects" line between them dark, since neither way is
  redirected. A trace lights it when a hop was redirected to the next.

## Search and at-risk hosts only

A search field in the header filters hosts, and an **At-risk hosts only**
switch keeps just the hosts that need attention. It is drawn as a switch, not
as a button like the actions beside it: the knob's side says on or off without
colour, its state is announced (`aria-pressed`), and toggling it moves nothing
in the header. It filters hosts, not findings, and its name says so.

- A host stays when the search text is part of its name, of one of its
  ways' router names, or of one of their paths, ignoring case (host names
  are case-insensitive).
- At-risk hosts only keeps the hosts the graph flags: those with a red or amber
  row. A note alone flags nothing, except where it colours the row, such as
  a public router without a login.
- The Exposure tab hides the host cards that don't stay. The graph keeps
  its layout, so nothing jumps while typing: it fades the rows that are not
  a way into a remaining host, including rows that are a way into no host
  at all, such as a disabled router's, and the edges into and out of
  them. Entrypoints and services stay as they are. Fading is separate from
  selecting: both can apply at once.
- A faded row still selects when clicked. Its host card is hidden, so the
  Exposure tab says so instead ("Hidden by the search or At-risk hosts only:
  app.example"), scrolled into view, until the filter keeps the host again
  or the selection changes.
- The findings list itself is not filtered. A line under its heading says
  what a finding is and that errors come before warnings before notes.

## Keyboard

One table of keys drives both the shortcuts and the help, so the help never
lists a key that does something else.

The shortcuts are single keys that work anywhere outside a text field,
with no switch to turn them off. That misses WCAG 2.1.4 (speech input can
set one off by accident), a trade-off accepted for a tool used mostly with
a keyboard and mouse.

- `/` focuses the search; on the Trace tab, the URL field instead.
- `j` and `k` select the next and previous host card shown (hidden cards
  are skipped), as clicking its name would, and focus that name, so Enter
  selects it again and Tab moves on to its ways. With nothing selected,
  both start at the first card.
- `t` traces the selected host's first way in, as its Trace button would.
- `a` toggles at-risk hosts only and `r` reloads, through their buttons, so a
  reload already running is not started twice; `d` chooses the next
  theme, as the theme button does.
- `1`, `2` and `3` open Exposure, Lanes and Trace; `0` fits the graph to
  the window, `+` and `-` zoom about its middle. A window that changes size
  fits the graph again, unless the user has panned, zoomed or focused since
  the last fit.
- `Esc` clears the search and the selection and leaves the field typed in.
- `?` opens "Keys", a native dialog in the page's palette that lists the
  keyboard shortcuts only (the chips are explained by the legend); while it
  is open the shortcuts wait, and `Esc` or a click outside closes only the dialog. The keys are as far apart as the legend's items. Both dialogs are as wide as the legend needs and keep 1.5rem to the screen's sides. A header
  button, "Keys", opens it too; on a touch screen there is no keyboard, so
  the header shows no such button.
- `3` opens Trace without focusing its URL field (`/` does that there),
  and Enter is not a global key: `j` and `k` focus the card's name, where
  Enter works as on any button.
- Keys pressed with Ctrl, Alt or Meta stay the browser's (Shift is not
  counted: it types `?` and `+`), and in a field only `Esc` is a shortcut.

## Implementation constraints

- No UI libraries: the graph is SVG built by the page's own code, with
  wheel zoom, drag to pan and pinch to zoom; touch gestures are handled on
  the graph only, so the rest of the page scrolls normally.
- Layout and drawing are pure functions; only one small shell touches the
  DOM and the network. Its state is a single value replaced as a whole on
  each event.
- Traefik's names and texts are untrusted: they only ever become text or
  accessible names, never markup, ids, links, styles or CSS classes, and
  the strict Content Security Policy forbids inline styles and scripts.
- Every box is a keyboard-reachable button with an accessible name; the
  tabs follow the ARIA tab pattern (arrow keys, Home, End).
