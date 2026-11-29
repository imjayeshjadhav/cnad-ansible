#!/bin/bash
# Runs once, on the first start of an empty MariaDB data directory (primary and replica).
# Creates the least-privilege accounts. The application account (learnhub) is created by the
# image itself from MARIADB_USER / MARIADB_PASSWORD.
set -euo pipefail

mariadb -uroot -p"${MARIADB_ROOT_PASSWORD}" <<SQL
-- Worker: reports and backups. Read-only.
CREATE USER IF NOT EXISTS 'learnhub_report'@'%' IDENTIFIED BY '${MARIADB_REPORT_PASSWORD}';
GRANT SELECT, SHOW VIEW, TRIGGER, LOCK TABLES ON learnhub_db.* TO 'learnhub_report'@'%';

-- Replication: the replica logs in with this; it may only read the binary log, and only over TLS.
CREATE USER IF NOT EXISTS 'repl'@'%' IDENTIFIED BY '${MARIADB_REPL_PASSWORD}' REQUIRE SSL;
GRANT REPLICATION REPLICA ON *.* TO 'repl'@'%';

-- Monitoring: the admin Database page. Reads status and the account list, changes nothing.
CREATE USER IF NOT EXISTS 'monitor'@'%' IDENTIFIED BY '${MARIADB_MONITOR_PASSWORD}';
GRANT BINLOG MONITOR, REPLICA MONITOR, PROCESS ON *.* TO 'monitor'@'%';
GRANT SELECT ON mysql.user TO 'monitor'@'%';

FLUSH PRIVILEGES;
SQL
