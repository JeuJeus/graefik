#!/usr/bin/env bash
# A throwaway QEMU/KVM virtual machine with Docker, for the Kubernetes e2e on
# hosts whose Docker stores its data on zfs: kind's kubelet does not start on
# zfs (cAdvisor before v0.60.6, so Kubernetes before v1.38), while the VM's own
# disk is ext4. e2e/k8s starts and stops it on its own; CI does not need it.
#
#   k8s-vm.sh start SSH_PORT API_PORT OWNER_PID   boots the VM; prints RUN_DIR=… and DOCKER_HOST=…
#   k8s-vm.sh stop RUN_DIR                        stops it and deletes RUN_DIR
#
# The VM also stops once OWNER_PID (the test) is gone, so an interrupted or
# timed-out test leaves no VM running.
#
# The Docker socket is forwarded to RUN_DIR/docker.sock and the host's
# 127.0.0.1:API_PORT to the VM's, where kind publishes its API server.
# Exit code 2: a prerequisite is missing (the e2e skips then).
set -Eeuo pipefail # -E: the ERR trap in start also fires inside functions

# Pinned by date and checksum; bump both together.
IMAGE_URL=https://cloud-images.ubuntu.com/releases/26.04/release-20261212/ubuntu-26.04-server-cloudimg-amd64.img
IMAGE_SHA256=3deac6366b7ab3a2f0c60e96292362ec707ea245c8a5d3cbdff02f5afaa6f1c0
VM_CPUS=4
VM_MEMORY_MB=6144
VM_DISK=30G

cache_dir="${XDG_CACHE_HOME:-$HOME/.cache}/graefik-e2e"
base_image="$cache_dir/$(basename "$IMAGE_URL")"

log() { echo "k8s-vm: $*" >&2; }

require_prerequisites() {
  local tool missing=()
  for tool in qemu-system-x86_64 qemu-img genisoimage ssh ssh-keygen curl sha256sum; do
    command -v "$tool" >/dev/null || missing+=("$tool")
  done
  if ((${#missing[@]})); then
    log "missing: ${missing[*]}"
    exit 2
  fi
  if [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then
    log "/dev/kvm is not usable by $(id -un)"
    exit 2
  fi
}

# Downloads once into the cache; checks the checksum on every start, so a
# changed cache file is never booted.
fetch_base_image() {
  mkdir -p "$cache_dir"
  if [[ ! -f "$base_image" ]]; then
    log "downloading $(basename "$IMAGE_URL")"
    curl -fsSL --proto '=https' -o "$base_image.part" "$IMAGE_URL"
    mv "$base_image.part" "$base_image"
  fi
  echo "$IMAGE_SHA256  $base_image" | sha256sum --check --quiet >&2 ||
    { log "$base_image does not match the pinned checksum; delete it to download it again"; return 1; }
}

# The VM's host key is made here and handed to cloud-init, so ssh checks it
# from the first connection instead of trusting whatever answers.
write_keys() {
  local run_dir=$1 ssh_port=$2
  ssh-keygen -q -t ed25519 -N '' -C graefik-e2e -f "$run_dir/client_key"
  ssh-keygen -q -t ed25519 -N '' -C graefik-e2e-vm -f "$run_dir/host_key"
  echo "[127.0.0.1]:$ssh_port $(cat "$run_dir/host_key.pub")" >"$run_dir/known_hosts"
}

write_seed_image() {
  local run_dir=$1
  cat >"$run_dir/user-data" <<EOF
#cloud-config
users:
  - name: e2e
    shell: /bin/bash
    lock_passwd: true
    ssh_authorized_keys:
      - $(cat "$run_dir/client_key.pub")
ssh_deletekeys: true
ssh_genkeytypes: [ed25519] # exists already, from ssh_keys: nothing else is made
ssh_keys:
  ed25519_private: |
$(sed 's/^/    /' "$run_dir/host_key")
  ed25519_public: $(cat "$run_dir/host_key.pub")
package_update: true
packages: [docker.io]
runcmd:
  - [usermod, -aG, docker, e2e]
EOF
  printf 'instance-id: graefik-e2e\nlocal-hostname: graefik-e2e\n' >"$run_dir/meta-data"
  genisoimage -quiet -output "$run_dir/seed.iso" -volid cidata -joliet -rock "$run_dir/user-data" "$run_dir/meta-data"
}

boot_vm() {
  local run_dir=$1 ssh_port=$2
  qemu-img create -q -f qcow2 -F qcow2 -b "$base_image" "$run_dir/disk.qcow2" "$VM_DISK"
  qemu-system-x86_64 -machine q35,accel=kvm -cpu host -smp "$VM_CPUS" -m "$VM_MEMORY_MB" \
    -drive "file=$run_dir/disk.qcow2,if=virtio" \
    -drive "file=$run_dir/seed.iso,if=virtio,format=raw,readonly=on" \
    -nic "user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:$ssh_port-:22" \
    -display none -serial "file:$run_dir/console.log" \
    -daemonize -pidfile "$run_dir/qemu.pid"
}

vm_ssh() {
  local run_dir=$1 ssh_port=$2
  shift 2
  ssh -F /dev/null -i "$run_dir/client_key" -o IdentitiesOnly=yes -o BatchMode=yes \
    -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$run_dir/known_hosts" \
    -o ConnectTimeout=5 -p "$ssh_port" e2e@127.0.0.1 "$@"
}

wait_for_docker() {
  local run_dir=$1 ssh_port=$2 attempt
  for attempt in $(seq 60); do
    vm_ssh "$run_dir" "$ssh_port" true 2>/dev/null && break
    ((attempt < 60)) || { log "no ssh after 5 minutes; see $run_dir/console.log"; return 1; }
    [[ -d "$run_dir" ]] || return 1 # stopped meanwhile, its test gone
    sleep 5
  done
  vm_ssh "$run_dir" "$ssh_port" cloud-init status --wait >/dev/null ||
    { vm_ssh "$run_dir" "$ssh_port" cloud-init status --long >&2; return 1; }
}

# A new connection after cloud-init, so the docker group applies.
forward_ports() {
  local run_dir=$1 ssh_port=$2 api_port=$3
  vm_ssh "$run_dir" "$ssh_port" -M -S "$run_dir/ssh.ctl" -f -N -o ExitOnForwardFailure=yes \
    -L "$run_dir/docker.sock:/var/run/docker.sock" \
    -L "127.0.0.1:$api_port:127.0.0.1:$api_port" >&2 # a background ssh holding stdout would keep the caller waiting
}

start() {
  local ssh_port=$1 api_port=$2 owner_pid=$3 run_dir
  require_prerequisites
  fetch_base_image
  run_dir=$(mktemp -d "$cache_dir/run.XXXXXX")
  # shellcheck disable=SC2064 # run_dir is meant to expand now
  trap "stop '$run_dir'" ERR
  # Right away, so a test killed while the VM boots leaves nothing behind; in its
  # own session, so the Ctrl-C that stops the test does not stop it too.
  setsid "$0" stop-when-gone "$owner_pid" "$run_dir" </dev/null >/dev/null 2>&1 &
  write_keys "$run_dir" "$ssh_port"
  write_seed_image "$run_dir"
  log "booting the VM"
  boot_vm "$run_dir" "$ssh_port"
  log "waiting for Docker in the VM"
  wait_for_docker "$run_dir" "$ssh_port"
  forward_ports "$run_dir" "$ssh_port" "$api_port"
  echo "RUN_DIR=$run_dir"
  echo "DOCKER_HOST=unix://$run_dir/docker.sock"
}

# Refuses any directory that start did not make, since it deletes it.
stop() {
  local run_dir=$1
  [[ "$run_dir" == "$cache_dir"/run.* && -d "$run_dir" ]] || { log "not a VM run directory: $run_dir"; return 1; }
  [[ -S "$run_dir/ssh.ctl" ]] && ssh -S "$run_dir/ssh.ctl" -O exit e2e@127.0.0.1 2>/dev/null || true
  if [[ -f "$run_dir/qemu.pid" ]]; then
    # QEMU deletes its pidfile on exit.
    local qemu_pid
    qemu_pid=$(cat "$run_dir/qemu.pid")
    kill "$qemu_pid" 2>/dev/null || true
    while kill -0 "$qemu_pid" 2>/dev/null; do sleep 0.2; done
  fi
  rm -rf "$run_dir"
}

stop_when_gone() {
  local owner_pid=$1 run_dir=$2
  while kill -0 "$owner_pid" 2>/dev/null && [[ -d "$run_dir" ]]; do sleep 2; done
  [[ ! -d "$run_dir" ]] || stop "$run_dir"
}

usage() { echo "usage: $0 start SSH_PORT API_PORT OWNER_PID | stop RUN_DIR" >&2; exit 64; }

case "${1:-} $#" in
  "start 4") start "$2" "$3" "$4" ;;
  "stop 2") stop "$2" ;;
  "stop-when-gone 3") stop_when_gone "$2" "$3" ;;
  *) usage ;;
esac
