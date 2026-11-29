"""Web servers: Nginx + Gunicorn under systemd, React build published."""
import json

testinfra_hosts = ["ansible://webservers"]


def test_services_running_and_enabled(host):
    for name in ("nginx", "learnhub-api"):
        service = host.service(name)
        assert service.is_running, name
        assert service.is_enabled, name


def test_gunicorn_listens_on_loopback_only(host):
    assert host.socket("tcp://127.0.0.1:5000").is_listening
    assert not host.socket("tcp://0.0.0.0:5000").is_listening


def test_nginx_listens_publicly(host):
    assert host.socket("tcp://0.0.0.0:80").is_listening


def test_api_runs_as_the_service_account(host):
    users = host.run("ps -o user= -C gunicorn").stdout.split()
    assert users and set(users) == {"learnhub"}


def test_secrets_file_is_not_world_readable(host):
    env = host.file("/etc/learnhub/api.env")
    assert env.user == "root"
    assert env.group == "learnhub"
    assert env.mode == 0o640
    assert env.contains("SEED_ON_START=\"false\"")


def test_systemd_unit_is_hardened(host):
    unit = host.file("/etc/systemd/system/learnhub-api.service")
    for directive in ("Restart=always", "NoNewPrivileges=true", "ProtectSystem=strict", "UMask=0027"):
        assert unit.contains(directive), directive


def test_react_build_is_published(host):
    assert host.file("/var/www/learnhub/index.html").exists
    assert host.file("/var/www/learnhub/assets").is_directory


def test_site_answers_through_nginx(host):
    ready = json.loads(host.check_output("curl -fsS http://127.0.0.1/api/readyz"))
    assert ready["status"] == "ready"
    assert ready["database"]["connected"] is True


def test_nginx_configuration_is_valid(host):
    assert host.run("nginx -t").rc == 0


def test_api_writes_its_log(host):
    assert host.file("/var/log/learnhub/api/app.log").exists
