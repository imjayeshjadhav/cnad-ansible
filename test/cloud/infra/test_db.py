"""Database servers: MariaDB on the private interface with least-privilege accounts."""
testinfra_hosts = ["ansible://dbservers"]


def sql(host, query):
    return host.check_output(f'mariadb -N -e "{query}"')


def test_mariadb_running_and_enabled(host):
    service = host.service("mariadb")
    assert service.is_running
    assert service.is_enabled


def test_listens_on_a_private_address_only(host):
    listeners = [s for s in host.socket.get_listening_sockets() if s.endswith(":3306")]
    assert listeners, "MariaDB is not listening"
    assert "tcp://0.0.0.0:3306" not in listeners
    assert "tcp://:::3306" not in listeners


def test_application_database_exists(host):
    assert "learnhub_db" in sql(host, "SHOW DATABASES").split()


def test_test_database_and_anonymous_users_are_removed(host):
    assert "test" not in sql(host, "SHOW DATABASES").split()
    assert sql(host, "SELECT COUNT(*) FROM mysql.user WHERE user=''") == "0"


def test_accounts_are_bound_to_specific_hosts(host):
    hosts = sql(host, "SELECT host FROM mysql.user WHERE user LIKE 'learnhub%'").split()
    assert hosts, "no application accounts"
    assert "%" not in hosts  # never "from anywhere"


def test_report_account_is_read_only(host):
    grants = sql(host, "SELECT GROUP_CONCAT(DISTINCT privilege_type) FROM information_schema.schema_privileges "
                       "WHERE grantee LIKE \\\"'learnhub_report'@%\\\"")
    assert "SELECT" in grants
    for write in ("INSERT", "UPDATE", "DELETE", "DROP"):
        assert write not in grants
