# MariaDB for the LearnHub stack. The same image runs the primary and the replica; the build
# argument picks which configuration is baked in.
#
# Why baked in and not bind-mounted: MariaDB ignores a config file that looks world-writable,
# and every file on a Windows (WSL /mnt/c) mount looks like that, so a mounted .cnf would be
# silently skipped.
FROM mariadb:11.4

ARG ROLE=primary

COPY --chmod=0644 ${ROLE}.cnf /etc/mysql/conf.d/50-learnhub.cnf
COPY --chmod=0755 initdb/ /docker-entrypoint-initdb.d/
