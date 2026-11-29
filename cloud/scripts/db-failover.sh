#!/usr/bin/env bash
# Promote the replica when the primary is lost, and rehearse it.
#
#   bash cloud/scripts/db-failover.sh status     replication state of both servers
#   bash cloud/scripts/db-failover.sh promote    stop replicating; make the replica writable
#   bash cloud/scripts/db-failover.sh rejoin     make the old primary a replica of the new one
#   bash cloud/scripts/db-failover.sh drill      the whole rehearsal, with checks at every step
#
# The drill is one-way: afterwards the roles are swapped. To return to the normal layout run
#   bash cloud/scripts/stack.sh down && bash cloud/scripts/stack.sh up
# (this recreates both databases from scratch).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export COMPOSE_PROFILES="${COMPOSE_PROFILES:-}"
STATE="${TMPDIR:-/tmp}/learnhub-promoted-gtid"   # the replica's position at the moment it was promoted
C=(docker compose -f "$ROOT/cloud/docker/docker-compose.yml")
PW="${DB_ROOT_PASSWORD:-local-root-password}"
REPL_PW="${DB_REPL_PASSWORD:-local-repl-password}"

sql() { local host="$1"; shift; "${C[@]}" exec -T "$host" mariadb -uroot -p"$PW" -N -B -e "$1"; }
step() { printf '\n==> %s\n' "$*"; }
fail() { echo "FAILED: $*" >&2; exit 1; }
count() { sql "$1" "SELECT COUNT(*) FROM learnhub_db.enrollments"; }

status() {
  for host in mariadb mariadb-replica; do
    echo "--- $host"
    sql "$host" "SELECT CONCAT('read_only=', @@global.read_only, '  gtid=', @@global.gtid_current_pos)"
    "${C[@]}" exec -T "$host" mariadb -uroot -p"$PW" -e "SHOW REPLICA STATUS\G" 2>/dev/null \
      | grep -E "Master_Host|Slave_IO_Running|Slave_SQL_Running|Seconds_Behind_Master|Last_.*Error:" || echo "(not a replica)"
  done
}

wait_caught_up() {
  for _ in $(seq 1 30); do
    local behind
    behind="$(sql mariadb-replica "SELECT 0" >/dev/null 2>&1 && "${C[@]}" exec -T mariadb-replica mariadb -uroot -p"$PW" -e "SHOW REPLICA STATUS\G" | awk '/Seconds_Behind_Master/ {print $2}')"
    [[ "$behind" == "0" ]] && return 0
    sleep 1
  done
  return 1
}

promote() {
  step "promoting mariadb-replica"
  sql mariadb-replica "STOP REPLICA; RESET SLAVE ALL; SET GLOBAL read_only=0;"
  [[ "$(sql mariadb-replica 'SELECT @@global.read_only')" == "0" ]] || fail "replica is still read-only"
  sql mariadb-replica 'SELECT @@global.gtid_binlog_pos' > "$STATE"
  echo "mariadb-replica is now writable and no longer replicating (position $(cat "$STATE"))"
}

rejoin() {
  step "making the old primary (mariadb) a replica of the new primary (mariadb-replica)"
  local pos
  # Everything the new primary had when it was promoted is already on this server (or, for its own
  # set-up statements, must not be replayed), so replication resumes from that position.
  [[ -s "$STATE" ]] && pos="$(cat "$STATE")" || pos="$(sql mariadb 'SELECT @@global.gtid_binlog_pos')"
  sql mariadb "STOP REPLICA; SET GLOBAL read_only=1; SET GLOBAL gtid_slave_pos='${pos}';
    CHANGE MASTER TO MASTER_HOST='mariadb-replica', MASTER_PORT=3306, MASTER_USER='repl', MASTER_PASSWORD='${REPL_PW}',
      MASTER_USE_GTID=slave_pos, MASTER_SSL=1, MASTER_SSL_CA='/certs/ca.pem', MASTER_SSL_VERIFY_SERVER_CERT=1;
    START REPLICA;"
  sleep 3
  "${C[@]}" exec -T mariadb mariadb -uroot -p"$PW" -e "SHOW REPLICA STATUS\G" | grep -E "Slave_(IO|SQL)_Running:"
}

drill() {
  step "1. before: both servers hold the same data"
  local before_primary before_replica
  before_primary="$(count mariadb)"; wait_caught_up || fail "the replica never caught up"; before_replica="$(count mariadb-replica)"
  echo "enrollments: primary=$before_primary replica=$before_replica"
  [[ "$before_primary" == "$before_replica" ]] || fail "replica is missing data"

  step "2. stop writes: stop the API and the worker"
  "${C[@]}" stop server worker >/dev/null 2>&1 || true

  step "3. the old primary is 'lost'"
  "${C[@]}" stop mariadb >/dev/null
  promote

  step "4. point the API and worker at the new primary"
  DB_PRIMARY_HOST=mariadb-replica DB_REPLICA_HOST=mariadb-replica DB_REPLICA_URL= DB_MONITOR_REPLICA_URL= \
    "${C[@]}" up -d --no-deps --force-recreate server worker >/dev/null 2>&1
  for _ in $(seq 1 40); do
    curl -fsS http://localhost:8080/api/readyz >/dev/null 2>&1 && break
    sleep 2
  done
  curl -fsS http://localhost:8080/api/readyz | python3 -c "import sys,json;d=json.load(sys.stdin);print('API ready, database host:', d['database']['host'])"

  step "5. the data survived, and writes work on the new primary"
  [[ "$(count mariadb-replica)" == "$before_primary" ]] || fail "enrollments were lost in the failover"
  echo "enrollments: $(count mariadb-replica) (nothing lost)"
  code="$(curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' \
    -d "{\"name\":\"Failover Drill\",\"email\":\"drill.$RANDOM@test.edu\",\"course_id\":1}" http://localhost:8080/api/enrollments)"
  [[ "$code" == "201" ]] || fail "enrolling after failover returned HTTP $code"
  echo "a new enrollment was accepted (HTTP 201); enrollments now: $(count mariadb-replica)"

  step "6. bring the old primary back as a replica"
  "${C[@]}" start mariadb >/dev/null
  for _ in $(seq 1 30); do sql mariadb "SELECT 1" >/dev/null 2>&1 && break; sleep 2; done
  rejoin
  wait_caught_up_old() { for _ in $(seq 1 30); do [[ "$(count mariadb)" == "$(count mariadb-replica)" ]] && return 0; sleep 1; done; return 1; }
  wait_caught_up_old || fail "the old primary did not catch up"
  echo "both servers hold $(count mariadb) enrollments"
  step "failover drill complete (roles are now swapped; run stack.sh down then up to restore the normal layout)"
}

case "${1:-status}" in
  status) status ;;
  promote) promote ;;
  rejoin) rejoin ;;
  drill) drill ;;
  *) echo "usage: db-failover.sh status|promote|rejoin|drill" >&2; exit 2 ;;
esac
