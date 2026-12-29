# The toolchain of the website's WebAssembly module (scripts/tinygo.sh). Both
# images are pinned by digest; Dependabot proposes new versions.
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS node

FROM tinygo/tinygo:0.45.0@sha256:55310a4043437608fe15e75b8dfbd4df2681664e9d563b38d3e9d60f138a1353
# tinygo test runs WebAssembly tests in Node.
COPY --from=node /usr/local/bin/node /usr/local/bin/node
