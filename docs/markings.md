# Markings

Why a router is marked red, amber or not at all, and what each finding means:
what triggers it, how it shows, why it matters and how to resolve it.

Graefik marks the routing in three places:

- **The row's border** in the graph: its risk, below.
- **Chips** on the row: a dashed **no login** chip where a way in has no login
  (red on a red row), and a thick amber border on a middleware chip when the
  router itself lists a middleware its entrypoint already runs.
- **Findings** in the Exposure tab. A group of findings takes the most severe
  of its levels and of the risks of the rows it concerns, so notes about a red
  router are red too.

<img src="../res/img/screenshots/markings/findings.png" width="400" alt="The Exposure tab's findings: an error, a warning and notes, a note about a red router in red">

## Risk border

| Border | When | Why | Example |
|---|---|---|---|
| **Red** | The row serves without a login on an Internet-facing entrypoint, or it opens a way around a login ([login elsewhere](#login-on-other-entrypoints-only-login-elsewhere), [before login](#tried-before-a-router-with-login-before-login)). | Anyone on the internet gets in. | <img src="../res/img/screenshots/markings/risk-red.png" width="240" alt="A row with a red border and a red, dashed no login chip"> |
| **Amber** | The row serves without a login on an entrypoint of unknown reach, or it has a finding of level warning or error. | It may be exposed, or it doesn't route as configured. | <img src="../res/img/screenshots/markings/risk-amber.png" width="240" alt="A row with an amber border and a dashed no login chip, on an entrypoint of unknown reach"> |
| **Plain** | Everything else: LAN-only without a login, behind a login, redirecting. | Nothing to look at. | <img src="../res/img/screenshots/markings/risk-plain.png" width="240" alt="A row with a plain border behind a login chain"> |

## Not marked on purpose

- **LAN-only without a login.** That is a common, deliberate setup; a finding
  for every such router would drown the ones that matter.
- **Traefik's own `@internal` services** are never reported as unused: they
  can't be removed.
- **A child router whose rule names no host** is never reported as unreached:
  it narrows nothing.

## Findings

Levels: an **error** means the router serves nothing, a **warning** that it
routes differently than configured, a **note** something that may be meant as
it is. Each heading ends with the finding's check, the name the API uses.

### Router disabled, has warnings or status unknown (`status`)

- **Trigger:** Traefik reports the router as disabled or with warnings, or
  with a status Graefik doesn't know. A child router with warnings or an
  unknown status counts as disabled: its parents leave it out ("Child router
  left out by its parent").
- **Level:** error when disabled or left out, warning otherwise.
- **Shows as:** an amber border at least; a disabled router's row is greyed and
  dashed, and the Lanes tab lists it under *Disabled*; an unknown status is
  drawn dotted. The finding names Traefik's
  reasons.

  <img src="../res/img/screenshots/markings/disabled.png" width="240" alt="A disabled router's row: greyed, dashed and amber">

- **Why:** a disabled router serves nothing; one with warnings may serve less
  than configured.
- **Resolve:** fix what Traefik's error says, typically a missing middleware or
  service, or an invalid rule.

### Child router no request reaches (`unreachable-child`)

- **Trigger:** a child router's rule names hosts that none of its parents
  pass.
- **Level:** warning.
- **Shows as:** an amber border at least; the finding lists the child's hosts
  and those its parents pass.
- **Why:** no request ever reaches it, though nothing in Traefik says so.
- **Resolve:** align the child's `Host` with its parents', or attach it to a
  parent that passes its hosts.

### Middleware runs twice (`runs-twice`)

- **Trigger:** a middleware, chains expanded, runs both on the router's
  entrypoint and in the router's own list.
- **Level:** warning.
- **Shows as:** an amber border at least, and a thick amber border on the
  middleware's chip when the router lists it itself, not through a chain.
- **Why:** Traefik prepends entrypoint middlewares to the router's; one run
  twice does its work twice, and a path rewrite run twice changes the request.
- **Resolve:** remove it from the router or from the entrypoint.

### Public router without login (`public-without-login`)

- **Trigger:** the router serves on an Internet-facing entrypoint with no
  login in front of it.
- **Level:** note.
- **Shows as:** a red border and a red **no login** chip; the finding lists the
  public entrypoints.
- **Why:** anyone on the internet reaches the service. It may be meant to be
  open, a public website for instance, hence only a note.
- **Resolve:** if it should be open, nothing. Otherwise add a login middleware
  to the router or its entrypoint, or move it to a LAN-only entrypoint.

### Login on other entrypoints only (`login-elsewhere`)

- **Trigger:** routers with the same rule ask for a login on some entrypoints
  but not on others, where this router serves openly.
- **Level:** note.
- **Shows as:** a red border; the finding lists the entrypoints with and
  without a login.
- **Why:** the login can be bypassed through the entrypoints without one, for
  example `web` when only the router on `websecure` has the login.
- **Resolve:** add the login on those entrypoints too, take the router off
  them, or redirect them to an entrypoint with the login.

### Tried before a router with login (`before-login`)

- **Trigger:** an entrypoint tries this router, which has no login, before a
  router with a login for a host name they share.
- **Level:** note.
- **Shows as:** a red border; the finding names each router whose login is
  skipped, and says when only the assumed provider precedence or an undefined
  order puts this router first.
- **Why:** the first matching router wins, so the requests this one matches
  skip the other's login. With ``Host(`app.example`)`` behind a login and
  ``Host(`app.example`) && PathPrefix(`/api`)`` without one, the longer rule
  has the higher default priority: `/api` is served without a login.
- **Resolve:** add the login to this router too, or give the protected router
  a higher priority: it then takes these requests, and this router serves
  nothing for that host.

### Unknown zone, serves without login (`unknown-zone`)

- **Trigger:** an entrypoint whose reach Graefik can't tell serves at least one
  router without a login.
- **Level:** note.
- **Shows as:** on the entrypoint, which is dotted like every one of unknown
  reach; its rows without a login get an amber border.

  <img src="../res/img/screenshots/markings/unknown-zone.png" width="200" alt="An entrypoint of unknown reach, drawn dotted">

- **Why:** if the entrypoint faces the internet, these routers are open to it.
- **Resolve:** declare its zone: list it in `GRAEFIK_PUBLIC_ENTRYPOINTS` if it
  faces the internet; for LAN-only, give it an IP allow-list of private ranges
  (see the README's configuration).

### Service used by no router (`unused-service`)

- **Trigger:** no router hands requests to the service.
- **Level:** note.
- **Shows as:** on the service, dashed and labelled *unused*; an unused
  `@docker` service has a help bubble.

  <img src="../res/img/screenshots/markings/unused-service.png" width="200" alt="A service drawn dashed, labelled unused">

- **Why:** it serves nothing. Traefik's Docker provider creates a default
  service for a labelled container that defines none, named
  `<service>-<project>` under Compose; it goes unused when the container's
  routers name another service. That one is harmless.
- **Resolve:** remove it, or route to it. Services used only through another
  service are a [known limit](architecture.md#known-limits-accepted).
