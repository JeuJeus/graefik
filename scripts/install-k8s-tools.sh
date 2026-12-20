#!/usr/bin/env bash
# Installs the pinned kind, kubectl and Traefik CRD definitions into bin/ for the Kubernetes e2e
# (go test -tags e2e_k8s ./e2e/k8s/...). Versions and checksums are pinned here;
# bump both together.
set -euo pipefail

KIND_VERSION=v0.33.0
KIND_SHA256=aee6151561422756b764a4ae28e7f44cda5af5a9eead3cc9985112b1de8d8e0d
KUBECTL_VERSION=v1.38.0
KUBECTL_SHA256=1926169e7cc6b4db41157ea544fb523ef2bf610602d2685839e5628fea9c6cdd
# The CRDs of the Traefik that e2e/compose.yaml runs; scripts/k8s_pins_test.go
# fails when the two differ, e.g. after a Dependabot bump of the image.
TRAEFIK_CRD_VERSION=v3.8.1
TRAEFIK_CRD_SHA256=bd5d1fe7fd51d2c16c03fb102b13c83f6e0286d76ab5d0d6d097445c4133a483

[[ "$(uname -sm)" == "Linux x86_64" ]] || { echo "only Linux x86_64 binaries are pinned here" >&2; exit 1; }

bin_dir="$(cd "$(dirname "$0")/.." && pwd)/bin"
mkdir -p "$bin_dir"

# Only a verified download takes the tool's name: the e2e uses whatever is in
# bin/, so a broken or tampered file must never land there.
install_verified() {
  local name=$1 url=$2 sha256=$3 mode=${4:-0755}
  local download="$bin_dir/$name.download"
  rm -f "$download"
  curl -fsSL --proto '=https' -o "$download" "$url"
  if ! echo "$sha256  $download" | sha256sum --check --quiet; then
    rm -f "$download"
    return 1
  fi
  chmod "$mode" "$download"
  mv "$download" "$bin_dir/$name"
}

install_verified kind "https://github.com/kubernetes-sigs/kind/releases/download/${KIND_VERSION}/kind-linux-amd64" "$KIND_SHA256"
install_verified kubectl "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/amd64/kubectl" "$KUBECTL_SHA256"
install_verified traefik-crd-definition.yml "https://raw.githubusercontent.com/traefik/traefik/${TRAEFIK_CRD_VERSION}/docs/content/reference/dynamic-configuration/kubernetes-crd-definition-v1.yml" "$TRAEFIK_CRD_SHA256" 0644
