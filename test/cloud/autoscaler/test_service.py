"""The autoscaler's HTTP surface, with Docker and Prometheus replaced by fakes."""
import os

os.environ["AUTOSCALER_NO_LOOP"] = "1"
os.environ["CLUSTER_TOKEN"] = "secret"

import pytest  # noqa: E402

import autoscaler  # noqa: E402

AUTH = {"X-Cluster-Token": "secret"}


class Done:
    def __init__(self, stdout="", returncode=0, stderr=""):
        self.stdout, self.returncode, self.stderr = stdout, returncode, stderr


class InlineThread:
    """Runs the 'background' work immediately, so tests can assert on its effects."""

    def __init__(self, target, args=(), daemon=None):
        self.target, self.args = target, args

    def start(self):
        self.target(*self.args)


@pytest.fixture()
def service(monkeypatch):
    commands = []
    replicas = [{"hostname": "aaa111", "address": "172.18.0.2", "state": "up"},
                {"hostname": "bbb222", "address": "172.18.0.3", "state": "starting"}]
    monkeypatch.setattr(autoscaler, "list_replicas", lambda: list(replicas))
    monkeypatch.setattr(autoscaler, "fetch_rps", lambda: {"aaa111": 30.0, "bbb222": 10.0})
    monkeypatch.setattr(autoscaler, "sh", lambda args, timeout=90: commands.append(args) or Done())
    monkeypatch.setattr(autoscaler.threading, "Thread", InlineThread)
    autoscaler.decisions.clear()
    autoscaler.history.clear()
    autoscaler.settings["autoscale"] = True
    autoscaler.state.__init__()
    return type("S", (), {"client": autoscaler.app.test_client(), "commands": commands})


def test_every_endpoint_needs_the_shared_secret(service):
    for method, path in (("get", "/status"), ("post", "/scale"), ("post", "/autoscale")):
        assert getattr(service.client, method)(path).status_code == 401
        assert getattr(service.client, method)(path, headers={"X-Cluster-Token": "wrong"}).status_code == 401


def test_status_reports_replicas_with_their_share_of_traffic(service):
    autoscaler.tick()
    data = service.client.get("/status", headers=AUTH).get_json()
    assert data["total_rps"] == 40.0
    assert [(r["hostname"], r["rps"], r["share"], r["state"]) for r in data["replicas"]] == [
        ("aaa111", 30.0, 0.75, "up"), ("bbb222", 10.0, 0.25, "starting")]
    assert (data["desired"], data["min"], data["max"]) == (2, 2, 6)
    assert data["autoscale"] == {"enabled": True, "scale_out_above_rps": 40.0, "scale_in_below_rps": 10.0,
                                 "cooldown_seconds": 20.0}
    assert data["history"][-1]["per_replica"] == {"aaa111": 30.0, "bbb222": 10.0}


def test_history_is_capped_at_ten_minutes(service):
    for _ in range(130):
        autoscaler.tick()
    assert len(service.client.get("/status", headers=AUTH).get_json()["history"]) == 120


def test_manual_scale_runs_compose_and_is_logged(service):
    response = service.client.post("/scale", json={"replicas": 4}, headers=AUTH)
    assert response.status_code == 200
    [command] = service.commands
    assert command[:3] == ["docker", "compose", "-p"] and "--scale" in command and "server=4" in command
    assert "--no-recreate" in command and "--no-build" in command and "--no-deps" in command
    decision = autoscaler.decisions[0]
    assert (decision["action"], decision["from"], decision["to"]) == ("manual", 2, 4)


def test_manual_scale_is_clamped_to_the_limits(service):
    service.client.post("/scale", json={"replicas": 50}, headers=AUTH)
    assert "server=6" in service.commands[-1]


def test_scaling_to_the_current_size_does_nothing(service):
    service.client.post("/scale", json={"replicas": 2}, headers=AUTH)
    assert service.commands == []


@pytest.mark.parametrize("body", [{}, {"replicas": "many"}, {"replicas": None}])
def test_scale_rejects_bad_input(service, body):
    assert service.client.post("/scale", json=body, headers=AUTH).status_code == 400


def test_a_second_scale_while_one_runs_is_refused(service):
    autoscaler.scaling.acquire()
    try:
        assert service.client.post("/scale", json={"replicas": 4}, headers=AUTH).status_code == 409
    finally:
        autoscaler.scaling.release()


def test_autoscale_switch(service):
    data = service.client.post("/autoscale", json={"enabled": False}, headers=AUTH).get_json()
    assert data["autoscale"]["enabled"] is False


def test_a_failed_compose_command_is_recorded_not_hidden(service, monkeypatch):
    monkeypatch.setattr(autoscaler, "sh", lambda args, timeout=90: Done(returncode=1, stderr="no such image"))
    service.client.post("/scale", json={"replicas": 3}, headers=AUTH)
    assert "failed: no such image" in autoscaler.decisions[0]["reason"]


def test_overload_triggers_an_automatic_scale_out(service, monkeypatch):
    monkeypatch.setattr(autoscaler, "fetch_rps", lambda: {"aaa111": 120.0, "bbb222": 120.0})
    autoscaler.state.last_change = 0
    autoscaler.tick()
    autoscaler.tick()  # two samples above the threshold
    assert any("--scale" in c and "server=6" in c for c in service.commands)
    assert autoscaler.decisions[0]["action"] == "scale_out"


def test_no_scaling_when_prometheus_is_unreachable(service, monkeypatch):
    monkeypatch.setattr(autoscaler, "fetch_rps", lambda: None)
    for _ in range(10):
        autoscaler.tick()
    assert service.commands == []


def test_disabled_autoscaler_never_acts(service, monkeypatch):
    autoscaler.settings["autoscale"] = False
    monkeypatch.setattr(autoscaler, "fetch_rps", lambda: {"aaa111": 500.0, "bbb222": 500.0})
    for _ in range(6):
        autoscaler.tick()
    assert service.commands == []
