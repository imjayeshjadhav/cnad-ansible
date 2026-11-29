#!/usr/bin/env bash
# Start three EC2-like containers (web01, db01, worker01) for rehearsing the
# Ansible deployment without AWS. Run inside WSL:  bash cloud/scripts/lab-up.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KEY="$HOME/.ssh/learnhub-lab"
NET=learnhub-lab
IMAGE=learnhub-lab-node:24.04

# 1. SSH key pair for the `ubuntu` user (same role as the EC2 key pair)
if [[ ! -f "$KEY" ]]; then
  mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"
  ssh-keygen -t ed25519 -N "" -C "learnhub-lab" -f "$KEY" >/dev/null
  echo "created SSH key $KEY"
fi

# 2. Image (build context in a temp dir so the public key is the only extra file)
BUILD="$(mktemp -d)"
trap 'rm -rf "$BUILD"' EXIT
cp "$HERE/lab/Dockerfile" "$BUILD/"
cp "$KEY.pub" "$BUILD/authorized_keys"
docker build -q -t "$IMAGE" "$BUILD" >/dev/null
echo "built image $IMAGE"

# 3. Private network with fixed addresses, like a VPC subnet
docker network inspect "$NET" >/dev/null 2>&1 || \
  docker network create --subnet 172.30.0.0/24 "$NET" >/dev/null

start() {
  local name=$1 ip=$2
  docker rm -f "$name" >/dev/null 2>&1 || true
  # Private cgroup namespace: the container's systemd manages only its own
  # processes and is not affected when the WSL session that started it ends.
  docker run -d --name "$name" --hostname "$name" --restart unless-stopped \
    --network "$NET" --ip "$ip" \
    --privileged --cgroupns=private \
    --tmpfs /run --tmpfs /run/lock --tmpfs /tmp \
    "$IMAGE" >/dev/null
  echo "started $name at $ip"
}

start web01 172.30.0.10
start db01 172.30.0.20
start worker01 172.30.0.30

# 4. Forget old host keys for these addresses (containers get new ones each start)
for ip in 172.30.0.10 172.30.0.20 172.30.0.30; do
  ssh-keygen -R "$ip" >/dev/null 2>&1 || true
done

# 5. Wait for SSH
for ip in 172.30.0.10 172.30.0.20 172.30.0.30; do
  for _ in $(seq 1 30); do
    if ssh -i "$KEY" -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=2 \
         "ubuntu@$ip" true 2>/dev/null; then
      echo "ssh ready on $ip"; break
    fi
    sleep 1
  done
done
echo "Lab is up. Next: bash cloud/scripts/ansible.sh lab playbooks/site.yml"
