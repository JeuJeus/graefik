# syntax=docker/dockerfile:1
# Release image: one static binary with the embedded UI on distroless, non-root.
# Base images are pinned by digest; Dependabot keeps them current.

# UI: hardened npm (.npmrc disables install scripts, so it comes first), then
# TypeScript. The output is platform-independent: built natively.
FROM --platform=$BUILDPLATFORM node:26-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818 AS ui
WORKDIR /src
COPY .npmrc package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY internal/web/ui/ internal/web/ui/
RUN npm run ui

# Binary: cross-compiled for the target platform, so no emulation is needed.
# GOTOOLCHAIN=local fails the build instead of downloading another toolchain.
# Modules stay in a layer (CI's build cache keeps layers, not cache mounts);
# the compile cache is a mount, for fast local rebuilds after code changes.
FROM --platform=$BUILDPLATFORM golang:1.27.5-trixie@sha256:0927a69e8e51ee2a7c8a9eebd81faf0dc9b363f3192a7e84f8c9b41635565f3c AS build
ARG TARGETOS TARGETARCH
ENV GOTOOLCHAIN=local CGO_ENABLED=0
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ cmd/
COPY internal/ internal/
COPY --from=ui /src/internal/web/ui/dist/ internal/web/ui/dist/
# The release workflow passes its tag; checked first, since a space in it
# would smuggle more flags into -ldflags. The form is the one the UI links
# (src/model/version.ts), so a tag that builds also links its release notes.
# grep -z reads the value as one record: a newline in it can't hide the rest.
ARG VERSION=dev
RUN printf '%s' "$VERSION" | grep -Eqzx 'dev|v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?' \
    || { echo "VERSION must be dev or vX.Y.Z[-pre], got: $VERSION" >&2; exit 1; }
RUN --mount=type=cache,target=/root/.cache/go-build \
    GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w -X main.version=$VERSION" \
      -o /out/graefik ./cmd/graefik

FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5
COPY --from=build /out/graefik /graefik
# Reached through a published port, so not loopback-only: the allowlist names
# the hosts a browser on the Docker host uses (DNS rebinding, threat model).
ENV GRAEFIK_LISTEN_ADDR=:9000 \
    GRAEFIK_ALLOWED_HOSTS=localhost,127.0.0.1,::1
EXPOSE 9000
USER nonroot:nonroot
ENTRYPOINT ["/graefik"]
