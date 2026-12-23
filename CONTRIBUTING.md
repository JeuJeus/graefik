# Contributing to Graefik

Bug reports, ideas and pull requests are welcome. Report vulnerabilities
privately, never as an issue: see the [security policy](SECURITY.md).

## From an idea to a merged change

1. Start with an [issue](https://github.com/JeuJeus/graefik/issues/new/choose),
   using the feature or the bug template. Answer its open questions before
   building. To find a first task, look for
   [`good first issue`](https://github.com/JeuJeus/graefik/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22).
2. Branch from `main` as `feature/<n>-<slug>`, where `<n>` is the issue number.
3. Build it test-first (see below).
4. Open one pull request that closes the issue: fill in the template, starting
   with `Closes #<n>`. Its Docs section needs exactly one box ticked, or the
   docs check fails.

Labels plan the work (`next`, `later`) and name the area (`area:ui`,
`area:graph`, `area:api`, `area:ci`). Release notes are grouped by the pull
requests' labels.

## Set up

You need:

- Go: the version in [`go.mod`](go.mod)
- Node with npm: the version in [`.nvmrc`](.nvmrc); the tooling is pinned in
  [`package.json`](package.json)
- Docker, for the demo, the end-to-end tests and the WebAssembly build
- [golangci-lint](https://golangci-lint.run/): the version in the
  [CI workflow](.github/workflows/ci.yml)

```sh
git clone https://github.com/JeuJeus/graefik.git
cd graefik
make ui      # run again after UI changes: Go embeds the files it generates
make demo    # UI against a real Traefik (Docker): http://127.0.0.1:9000
```

`make ui` installs the npm packages with install scripts disabled.

The UI's types of the API's JSON are generated from the Go types in
`internal/response`: after changing those, run `go generate ./internal/response`
(`go test` fails until you do).

If you use [pre-commit](https://pre-commit.com/), `pre-commit install` scans
each commit for secrets.

## Checks

Run these before you open a pull request; CI runs them too.

```sh
gofmt -l .                                              # prints nothing when formatted
go vet ./...
go test -race ./...                                     # Go tests
golangci-lint run                                       # Go lint incl. gosec
npm test                                                # UI type check and tests
npm run lint                                            # UI lint
go run golang.org/x/vuln/cmd/govulncheck@latest ./...   # known vulnerabilities
```

End-to-end tests, against a real Traefik (needs Docker):

```sh
go test -tags e2e ./e2e/...
npx playwright install chromium firefox                 # once, for the browser tests
GRAEFIK_E2E_BROWSER=1 go test -tags e2e ./e2e/...       # with the UI in a browser
GRAEFIK_E2E_IMAGE=1 go test -tags e2e ./e2e/...         # with the Docker image
```

In a throwaway Kubernetes cluster (needs Docker):

```sh
scripts/install-k8s-tools.sh    # pinned kind, kubectl and Traefik CRDs into bin/
go test -timeout 20m -tags e2e_k8s ./e2e/k8s/...
```

If your Docker uses the zfs storage driver, the cluster runs in a throwaway VM.
That also needs `qemu-system-x86_64` with access to `/dev/kvm`, `qemu-img`,
`genisoimage` and `ssh`; without them these tests are skipped.

The website and the browser build have their own browser tests (need Docker and
the browsers above; the website tests also need Python 3):

```sh
npm run test:website
npm run test:wasm
```

CI compares screenshots of the UI with the images in `e2e/visual/baselines`, one
folder per browser, drawn in a pinned container so that fonts don't differ
(needs Docker):

```sh
npm run test:visual             # what differed: test-results/visual/run
npm run test:visual -- update   # redraw the images your change alters on purpose
```

Look at every redrawn image before you commit it.

If your change alters how the UI looks, also run `make screenshots` (needs Docker,
cwebp and ffmpeg) and commit the images last; CI checks this. If nothing looks
different, tick "no visual change" in the pull request instead.

## Test-driven development

Work in small slices, one behaviour at a time:

1. **Red:** write one failing test that describes the behaviour, and see it fail
   for the expected reason.
2. **Green:** write the least code that makes it pass.
3. **Refactor:** improve names and structure while all tests stay green.

Commit each step on its own. A bug fix starts with a test that reproduces the
bug. Tests describe behaviour, not implementation; never weaken or delete a
test to make it pass.

Keep the core ([`internal/graph`](internal/graph)) pure: I/O lives in the
adapters. The [architecture](docs/architecture.md) and
[UI design](docs/ui-design.md) explain the rest.

## Security expectations

- Everything from Traefik (names, rules, labels) is untrusted and may be
  attacker-controlled. Escape it on output; in the UI it goes into
  `textContent`, never `innerHTML`.
- Discuss a new dependency in the issue before adding it. Prefer the standard
  library, and pin versions.
- No secrets in code, tests, fixtures or logs.

See the [threat model](docs/threat-model.md) before changing what Graefik reads,
serves or renders.
