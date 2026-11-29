#!/usr/bin/env bash
# One-time setup of the Ansible control node (WSL Ubuntu).
# Installs Docker Engine + compose, and a Python venv with Ansible and the cloud test tooling.
# Usage (inside WSL):  bash /mnt/c/JJ/Sem-7/CND/cloud/scripts/setup-wsl.sh
set -euo pipefail

VENV="$HOME/.venvs/learnhub-cloud"

echo "==> Installing system packages (needs your sudo password)"
sudo apt-get update
sudo apt-get install -y \
  docker.io docker-compose-v2 \
  python3-venv python3-pip \
  git openssh-client sshpass rsync tree

echo "==> Enabling Docker and adding $USER to the docker group"
sudo systemctl enable --now docker || sudo service docker start
sudo usermod -aG docker "$USER"

echo "==> Creating Python venv at $VENV"
python3 -m venv "$VENV"
"$VENV/bin/pip" install --upgrade pip
"$VENV/bin/pip" install \
  ansible \
  ansible-lint \
  yamllint \
  molecule \
  "molecule-plugins[docker]" \
  docker \
  pytest \
  pytest-testinfra \
  requests \
  SQLAlchemy \
  PyMySQL

if ! grep -q "learnhub-cloud" "$HOME/.bashrc"; then
  echo "source $VENV/bin/activate" >> "$HOME/.bashrc"
fi

echo
echo "==> Versions"
docker --version
docker compose version
"$VENV/bin/ansible" --version | head -n 1
"$VENV/bin/ansible-lint" --version | head -n 1
"$VENV/bin/molecule" --version | head -n 1
echo
echo "Done. Close and reopen the WSL terminal so the docker group and venv take effect,"
echo "then check with:  docker run --rm hello-world  &&  ansible --version"
