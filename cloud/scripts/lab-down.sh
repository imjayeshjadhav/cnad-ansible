#!/usr/bin/env bash
# Remove the rehearsal lab containers and network.
set -uo pipefail
docker rm -f web01 db01 worker01 >/dev/null 2>&1
docker network rm learnhub-lab >/dev/null 2>&1
echo "lab removed"
