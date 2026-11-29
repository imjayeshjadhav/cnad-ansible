"""Worker nodes: Java (case study Q3), report and backup jobs on systemd timers."""
import pytest

testinfra_hosts = ["ansible://workers"]


def test_java_installed_with_java_home(host):
    assert host.run("java -version").rc == 0
    assert host.file("/etc/profile.d/java.sh").contains("JAVA_HOME=")


@pytest.mark.parametrize("timer", ["learnhub-report.timer", "learnhub-backup.timer"])
def test_timers_enabled_and_active(host, timer):
    service = host.service(timer)
    assert service.is_enabled
    assert service.is_running


def test_report_job_runs_successfully(host):
    assert host.run("systemctl start learnhub-report.service").rc == 0
    result = host.check_output("systemctl show -p Result --value learnhub-report.service")
    assert result == "success"
    assert host.run("ls /var/lib/learnhub/reports/enrollment-summary-*.csv").rc == 0


def test_backup_job_writes_a_valid_archive(host):
    assert host.run("systemctl start learnhub-backup.service").rc == 0
    latest = host.check_output("ls -t /var/lib/learnhub/backups/*.sql.gz | head -1")
    assert host.run(f"gzip -t {latest}").rc == 0
    assert host.file(latest).mode == 0o600


def test_backups_are_private(host):
    assert host.file("/var/lib/learnhub/backups").mode == 0o700


def test_worker_env_uses_the_read_only_account(host):
    env = host.file("/etc/learnhub/worker.env")
    assert env.mode == 0o640
    assert env.contains('DB_USER="learnhub_report"')
