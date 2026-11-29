"""Every lab machine: accounts, permissions (case study Q2), software (Q3), log directories.

Run against the lab or AWS (from WSL, repo root):
    pytest test/cloud/infra --connection=ansible \
        --ansible-inventory=cloud/ansible/inventory.lab.ini --sudo
"""
import pytest

testinfra_hosts = ["ansible://lab"]

STUDENTS = ["student01", "student02", "student03"]


@pytest.mark.parametrize("group", ["students", "labadmins", "learnhub-readers"])
def test_lab_groups_exist(host, group):
    assert host.group(group).exists


@pytest.mark.parametrize("name", STUDENTS)
def test_student_accounts(host, name):
    user = host.user(name)
    assert user.exists
    assert "students" in user.groups
    assert "learnhub-readers" in user.groups
    assert "sudo" not in user.groups
    assert user.shell == "/bin/bash"
    assert user.password in ("!", "*", "!*")  # no password: SSH keys only
    assert user.expiration_date is not None  # expires at semester end


@pytest.mark.parametrize("name", STUDENTS + ["labadmin"])
def test_home_directories_are_private(host, name):
    home = host.file(f"/home/{name}")
    assert home.is_directory
    assert home.user == name
    assert home.mode == 0o750


def test_students_have_no_sudo(host):
    assert host.run("sudo -l -U student01").stdout.find("not allowed") != -1


def test_labadmin_sudo_is_limited_to_learnhub_services(host):
    rules = host.run("sudo -l -U labadmin").stdout
    assert "systemctl restart learnhub-*" in rules
    assert "(ALL : ALL) ALL" not in rules


def test_sudoers_file_is_locked_down(host):
    sudoers = host.file("/etc/sudoers.d/50-learnhub-labadmins")
    assert sudoers.user == "root"
    assert sudoers.mode == 0o440


def test_shared_workspace_is_group_writable_with_setgid(host):
    shared = host.file("/srv/lab-shared")
    assert shared.group == "students"
    assert shared.mode == 0o2770


@pytest.mark.parametrize("package", ["python3", "python3-venv", "git"])
def test_software_installed(host, package):
    assert host.package(package).is_installed


def test_git_system_defaults(host):
    assert host.run("git config --system init.defaultBranch").stdout.strip() == "main"


def test_service_account_cannot_log_in(host):
    account = host.user("learnhub")
    assert account.exists
    assert account.shell == "/usr/sbin/nologin"


def test_time_zone(host):
    assert host.file("/etc/timezone").content_string.strip() == "Asia/Kolkata"


def test_log_root(host):
    root = host.file("/var/log/learnhub")
    assert root.user == "root"
    assert root.group == "learnhub-readers"
    assert root.mode == 0o750


@pytest.mark.parametrize(("directory", "owner"), [("api", "learnhub"), ("nginx", "www-data"), ("worker", "learnhub")])
def test_service_log_directories(host, directory, owner):
    log_dir = host.file(f"/var/log/learnhub/{directory}")
    assert log_dir.user == owner
    assert log_dir.group == "learnhub-readers"
    assert log_dir.mode == 0o2750  # setgid: new files join the readers group


def test_existing_logs_are_read_only_for_readers(host):
    writable = host.run("find /var/log/learnhub -type f -perm /g+w,o+rwx").stdout.strip()
    assert writable == ""


def test_logrotate_is_configured(host):
    config = host.file("/etc/logrotate.d/learnhub")
    assert config.contains("/var/log/learnhub/api/\\*.log")
    assert host.run("logrotate --debug /etc/logrotate.d/learnhub").rc == 0
