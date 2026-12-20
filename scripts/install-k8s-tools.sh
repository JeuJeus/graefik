#!/usr/bin/env bash
# Installs the pinned kind and kubectl into bin/ for the Kubernetes e2e
# (go test -tags e2e_k8s ./e2e/k8s/...). Versions and checksums are pinned here;
# bump both together.
set -euo pipefail

KIND_VERSION=v0.33.0
KIND_SHA256=aee6151561422756b764a4ae28e7f44cda5af5a9eead3cc9985112b1de8d8e0d
KUBECTL_VERSION=v1.38.0
KUBECTL_SHA256=1926169e7cc6b4db41157ea544fb523ef2bf610602d2685839e5628fea9c6cdd

bin_dir="$(cd "$(dirname "$0")/.." && pwd)/bin"
mkdir -p "$bin_dir"

install_verified() {
  local name=$1 url=$2 sha256=$3
  curl -fsSL --proto '=https' -o "$bin_dir/$name" "$url"
  echo "$sha256  $bin_dir/$name" | sha256sum --check --quiet
  chmod 0755 "$bin_dir/$name"
}

install_verified kind "https://github.com/kubernetes-sigs/kind/releases/download/${KIND_VERSION}/kind-linux-amd64" "$KIND_SHA256"
install_verified kubectl "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/amd64/kubectl" "$KUBECTL_SHA256"
