#!/usr/bin/env bash
# Create or remove a personal database account for shared access to the LearnHub database.
#
#   bash cloud/scripts/db-user.sh alice                       read and write learnhub_db, from local Docker networks
#   bash cloud/scripts/db-user.sh bob --readonly              read-only
#   bash cloud/scripts/db-user.sh carol --from '192.168.1.%'  only from that address range
#   bash cloud/scripts/db-user.sh --drop alice                remove the account
#
# Every personal account:
#   * REQUIRES TLS: a connection without it is refused by the server
#   * is tied to the address pattern given with --from (default 172.% = this machine through
#     Docker's published port); that pattern is the allow-list
#   * has only the rights it needs on learnhub_db, nothing global, and no access to other databases
#   * gets a long random password, shown once
# Accounts are created on the primary and copied to the replica by replication.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
COMPOSE=(docker compose -f "$ROOT/cloud/docker/docker-compose.yml")
ROOT_PASSWORD="${DB_ROOT_PASSWORD:-local-root-password}"
PORT="${DB_PUBLIC_PORT:-3307}"

sql() { "${COMPOSE[@]}" exec -T mariadb mariadb -uroot -p"$ROOT_PASSWORD" -e "$1"; }

valid_name() { [[ "$1" =~ ^[a-z][a-z0-9_]{1,30}$ ]] && [[ ! "$1" =~ ^(learnhub|learnhub_report|repl|monitor|root)$ ]]; }

if [[ "${1:-}" == "--drop" ]]; then
  name="${2:?usage: db-user.sh --drop NAME}"
  valid_name "$name" || { echo "refusing to touch '$name'" >&2; exit 2; }
  sql "DROP USER IF EXISTS '$name'@'%'; $(sql "SELECT CONCAT('DROP USER IF EXISTS ''',User,'''@''',Host,''';') FROM mysql.user WHERE User='$name'" | tail -n +2 | tr '\n' ' ') FLUSH PRIVILEGES;" 2>/dev/null || true
  echo "removed $name"
  exit 0
fi

name="${1:?usage: db-user.sh NAME [--readonly] [--from PATTERN]}"
shift
rights="SELECT, INSERT, UPDATE, DELETE"
from="172.%"
while (($#)); do
  case "$1" in
    --readonly) rights="SELECT" ;;
    --from) from="${2:?--from needs an address pattern}"; shift ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
  shift
done
valid_name "$name" || { echo "name must be 2-31 lowercase letters, digits or _ and not a system account" >&2; exit 2; }
[[ "$from" == "%" ]] && { echo "refusing '%' (any address): give the network this person connects from, e.g. --from '192.168.1.%'" >&2; exit 2; }

password="$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)"
sql "CREATE USER '$name'@'$from' IDENTIFIED BY '$password' REQUIRE SSL;
     GRANT $rights ON learnhub_db.* TO '$name'@'$from';
     FLUSH PRIVILEGES;"

cat <<EOF

Account created (shown once):
  user      $name
  password  $password
  allowed   from $from, TLS required
  rights    $rights on learnhub_db

Connect (use the CA file: $ROOT/cloud/docker/certs/ca.pem):
  mariadb -h 127.0.0.1 -P $PORT -u $name -p --ssl-ca=cloud/docker/certs/ca.pem --ssl-verify-server-cert learnhub_db
  Python: mysql+pymysql://$name:<password>@127.0.0.1:$PORT/learnhub_db?ssl_ca=cloud/docker/certs/ca.pem
EOF
