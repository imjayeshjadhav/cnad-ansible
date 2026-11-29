#!/bin/bash
# One-off job: copy the primary onto the replica and start replication. Safe to run again:
# if the replica is already replicating it does nothing.
set -euo pipefail

ROOT="${MARIADB_ROOT_PASSWORD}"
primary() { mariadb -h mariadb -uroot -p"$ROOT" "$@"; }
replica() { mariadb -h mariadb-replica -uroot -p"$ROOT" "$@"; }

echo "waiting for both servers"
until primary -e 'SELECT 1' >/dev/null 2>&1 && replica -e 'SELECT 1' >/dev/null 2>&1; do sleep 2; done

if replica -e 'SHOW REPLICA STATUS\G' | grep -q 'Master_Host'; then
  echo "replication is already configured: nothing to do"
  exit 0
fi

echo "copying learnhub_db from the primary (consistent snapshot, with its replication position)"
# --master-data=1 --gtid writes the GTID position the snapshot corresponds to, so the replica
# continues exactly where the copy ends: no event is missed and none is applied twice.
mariadb-dump -h mariadb -uroot -p"$ROOT" --single-transaction --master-data=1 --gtid \
  --databases learnhub_db --routines --events > /tmp/seed.sql
replica < /tmp/seed.sql

echo "starting replication over TLS"
replica <<SQL
STOP REPLICA;
CHANGE MASTER TO
  MASTER_HOST='mariadb', MASTER_PORT=3306,
  MASTER_USER='repl', MASTER_PASSWORD='${MARIADB_REPL_PASSWORD}',
  MASTER_USE_GTID=slave_pos,
  MASTER_SSL=1, MASTER_SSL_CA='/certs/ca.pem', MASTER_SSL_VERIFY_SERVER_CERT=1;
START REPLICA;
SQL

for _ in $(seq 1 30); do
  status="$(replica -e 'SHOW REPLICA STATUS\G')"
  if grep -q 'Slave_IO_Running: Yes' <<<"$status" && grep -q 'Slave_SQL_Running: Yes' <<<"$status"; then
    echo "replication is running"
    exit 0
  fi
  sleep 1
done
echo "replication did not start:" >&2
grep -E 'Last_(IO|SQL)_Error|Slave_(IO|SQL)_Running' <<<"$status" >&2
exit 1
