#!/usr/bin/env bash
# Run Ansible with the project's config from WSL.
#
#   bash cloud/scripts/ansible.sh <lab|aws|logical> <command or playbook> [extra args]
#
# Examples:
#   bash cloud/scripts/ansible.sh lab playbooks/site.yml
#   bash cloud/scripts/ansible.sh aws playbooks/site.yml --check --diff
#   bash cloud/scripts/ansible.sh logical ansible-inventory --graph
#   bash cloud/scripts/ansible.sh aws ansible all -m ping
#
# Why a wrapper: Ansible ignores ansible.cfg in a world-writable directory, and
# every /mnt/c path in WSL is world-writable. ANSIBLE_CONFIG is always honoured.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../ansible" && pwd)"
TARGET="${1:?usage: ansible.sh <lab|aws|logical> <playbook|command> [args]}"
shift

export ANSIBLE_CONFIG="$ROOT/ansible.cfg"
VENV="$HOME/.venvs/learnhub-cloud/bin/activate"
# shellcheck disable=SC1090
[[ -f "$VENV" ]] && source "$VENV"

INVENTORY="$ROOT/inventory.$TARGET.ini"
[[ -f "$INVENTORY" ]] || { echo "no inventory $INVENTORY" >&2; exit 2; }

ARGS=(-i "$INVENTORY")
# Vault password lives in the WSL home (not on /mnt/c, where every file looks
# executable and Ansible would try to run it). Override with LEARNHUB_VAULT_PASS.
VAULT_PASS="${LEARNHUB_VAULT_PASS:-$HOME/.learnhub/vault_pass}"
if [[ -f "$VAULT_PASS" ]]; then
  ARGS+=(--vault-password-file "$VAULT_PASS")
fi

cd "$ROOT"
mkdir -p logs retry
case "${1:-}" in
  *.yml) exec ansible-playbook "${ARGS[@]}" "$@" ;;
  ansible-inventory) shift; exec ansible-inventory -i "$INVENTORY" "$@" ;;
  ansible) shift; exec ansible "${ARGS[@]}" "$@" ;;
  *) echo "expected a playbook (*.yml), 'ansible' or 'ansible-inventory'" >&2; exit 2 ;;
esac
