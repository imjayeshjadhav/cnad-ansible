#!/usr/bin/env bash
# Start, stop and inspect the local Docker stack with the optional profiles.
#
#   bash cloud/scripts/stack.sh up              app, MariaDB, Redis, worker
#   bash cloud/scripts/stack.sh up obs          + Prometheus, Loki, Alloy, Jaeger, Grafana
#   bash cloud/scripts/stack.sh up obs scaling  + autoscaler and load generator
#   bash cloud/scripts/stack.sh ps | logs [service] | down
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
COMPOSE=(docker compose -f "$ROOT/cloud/docker/docker-compose.yml")
ACTION="${1:-up}"
shift || true

profiles=()
for arg in "$@"; do
  case "$arg" in
    obs|observability) profiles+=(observability) ;;
    scaling)           profiles+=(scaling) ;;
    *) [[ "$ACTION" == logs ]] || { echo "unknown profile: $arg" >&2; exit 2; } ;;
  esac
done

if [[ " ${profiles[*]:-} " == *" observability "* ]]; then
  export LOG_FORMAT=json                                   # structured logs for Loki
  export OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318    # API traces to Jaeger
  export OTEL_TRACE=on OTEL_EXPORTER_HOSTPORT=jaeger:4317   # Nginx traces to Jaeger
fi
if ((${#profiles[@]})); then
  COMPOSE_PROFILES="$(IFS=,; echo "${profiles[*]}")"
  export COMPOSE_PROFILES
fi

case "$ACTION" in
  up)   bash "$ROOT/cloud/scripts/gen-cert.sh" >/dev/null
        "${COMPOSE[@]}" up -d --build --wait --wait-timeout 300 ;;
  down) COMPOSE_PROFILES="observability,scaling" "${COMPOSE[@]}" down -v ;;
  ps)   COMPOSE_PROFILES="observability,scaling" "${COMPOSE[@]}" ps ;;
  logs) COMPOSE_PROFILES="observability,scaling" "${COMPOSE[@]}" logs -f --tail 50 "$@" ;;
  *) echo "usage: stack.sh up|down|ps|logs [obs] [scaling]" >&2; exit 2 ;;
esac
