#!/usr/bin/env bash
# One-time: create the vault password (in WSL home) and group_vars/all/vault.yml
# with random, individually encrypted secrets. Refuses to overwrite an existing password.
set -euo pipefail
source ~/.venvs/learnhub-cloud/bin/activate
cd "$(dirname "$0")/../ansible"
export ANSIBLE_CONFIG="$PWD/ansible.cfg"
VP="$HOME/.learnhub/vault_pass"
if [[ -f "$VP" ]]; then echo "$VP exists, not overwriting"; exit 1; fi
mkdir -p "$HOME/.learnhub" && chmod 700 "$HOME/.learnhub"
( umask 077; python3 -c "import secrets; print(secrets.token_urlsafe(32))" > "$VP" )
rand() { python3 -c "import secrets; print(secrets.token_urlsafe($1))"; }
{
  echo "---"
  echo "# Secrets for every environment, each value encrypted with ansible-vault."
  echo "# Show a value:  bash cloud/scripts/ansible.sh lab ansible web01 -m debug -a var=vault_admin_password"
  echo "# Replace one:   ansible-vault encrypt_string --vault-password-file ~/.learnhub/vault_pass 'new-value' --name vault_admin_password"
  echo "# The vault password itself is in ~/.learnhub/vault_pass inside WSL (never in the repo)."
  for name in vault_mariadb_app_password vault_mariadb_report_password vault_api_secret_key vault_admin_password; do
    case $name in
      vault_api_secret_key) value=$(rand 48) ;;
      vault_admin_password) value=$(rand 12) ;;
      *) value=$(rand 24) ;;
    esac
    ansible-vault encrypt_string --vault-password-file "$VP" "$value" --name "$name" 2>/dev/null
  done
} > group_vars/all/vault.yml
echo "vault.yml written with $(grep -c '!vault' group_vars/all/vault.yml) encrypted values"
