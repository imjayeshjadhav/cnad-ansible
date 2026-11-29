#!/usr/bin/env bash
# Nightly logical backup of the LearnHub database — runs on the worker node.
#
# Environment (from /etc/learnhub/worker.env on EC2, or the container env):
#   DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD   connection (read-only report user)
#   BACKUP_DIR                                    default ./backups
#   BACKUP_RETENTION_DAYS                         default 7
#   LOG_DIR                                       optional
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION="${BACKUP_RETENTION_DAYS:-7}"
STAMP="$(date +%Y-%m-%d_%H%M%S)"
TARGET="${BACKUP_DIR}/${DB_NAME}-${STAMP}.sql.gz"

log() {
  local line
  line="$(date '+%Y-%m-%d %H:%M:%S') INFO learnhub.backup $*"
  echo "$line"
  if [[ -n "${LOG_DIR:-}" ]]; then echo "$line" >> "${LOG_DIR}/backup.log"; fi
}

mkdir -p "$BACKUP_DIR"
umask 077   # backups contain personal data: owner-only

# Password via the environment, never on the command line (visible in `ps`)
export MYSQL_PWD="$DB_PASSWORD"

# --single-transaction: consistent snapshot without locking InnoDB tables
mysqldump \
  --host="$DB_HOST" --port="${DB_PORT:-3306}" --user="$DB_USER" \
  --single-transaction --skip-lock-tables --no-tablespaces \
  --routines=false --triggers \
  "$DB_NAME" | gzip -9 > "${TARGET}.tmp"
mv "${TARGET}.tmp" "$TARGET"

# Prove the archive is readable before trusting it
gzip -t "$TARGET"
SIZE="$(du -h "$TARGET" | cut -f1)"

PRUNED="$(find "$BACKUP_DIR" -name "${DB_NAME}-*.sql.gz" -mtime +"$RETENTION" -print -delete | wc -l)"
log "backup written path=${TARGET} size=${SIZE} pruned=${PRUNED}"
