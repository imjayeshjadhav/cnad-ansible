#!/bin/bash
# Runs once, on the first start of the MariaDB container (empty data volume).
# Same least-privilege report account the Ansible mariadb role creates on EC2.
set -euo pipefail
mariadb -uroot -p"${MARIADB_ROOT_PASSWORD}" <<SQL
CREATE USER IF NOT EXISTS 'learnhub_report'@'%' IDENTIFIED BY '${MARIADB_REPORT_PASSWORD}';
GRANT SELECT, SHOW VIEW, TRIGGER, LOCK TABLES ON learnhub_db.* TO 'learnhub_report'@'%';
FLUSH PRIVILEGES;
SQL
