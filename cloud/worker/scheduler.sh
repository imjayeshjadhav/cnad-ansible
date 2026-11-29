#!/usr/bin/env bash
# Container-only scheduler. On EC2 the same jobs are run by systemd timers
# (learnhub-report.timer, learnhub-backup.timer) installed by Ansible.
# Runs both jobs once at start-up, then every WORKER_INTERVAL_SECONDS.
set -uo pipefail
INTERVAL="${WORKER_INTERVAL_SECONDS:-86400}"
while true; do
  python enrollment_report.py || echo "report job failed (exit $?)"
  ./backup_db.sh || echo "backup job failed (exit $?)"
  sleep "$INTERVAL"
done
