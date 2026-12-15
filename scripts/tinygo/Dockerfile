# The toolchain of the website's WebAssembly module (scripts/tinygo.sh). Both
# images are pinned by digest; Dependabot proposes new versions.
FROM node:26-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818 AS node

FROM tinygo/tinygo:0.45.0@sha256:55310a4043437608fe15e75b8dfbd4df2681664e9d563b38d3e9d60f138a1353
# tinygo test runs WebAssembly tests in Node.
COPY --from=node /usr/local/bin/node /usr/local/bin/node
