"""Admin Load balancing API: validation, secrets and merging of the two services' answers."""
import pytest
import requests

from app import create_app
from app.config import TestConfig
from app.services import cluster

CONFIG = {"AUTOSCALER_URL": "http://autoscaler:8000", "LOADGEN_URL": "http://loadgen:8000", "CLUSTER_TOKEN": "tok"}
SCALER = {"replicas": [], "desired": 2, "min": 2, "max": 6, "total_rps": 0, "autoscale": {"enabled": True},
          "decisions": [], "history": []}
LOAD = {"running": False, "pattern": None, "elapsed_seconds": 0, "duration_seconds": 0, "target_rps": 0,
        "sent": 0, "ok": 0, "limited": 0, "errors": 0, "p95_ms": None}


class Reply:
    def __init__(self, body, status=200):
        self.body, self.status_code, self.ok = body, status, status < 400

    def json(self):
        return self.body


@pytest.fixture()
def demo(monkeypatch):
    calls = []

    def fake(method, url, json=None, timeout=None, headers=None):
        calls.append((method, url, json, headers))
        return Reply(dict(SCALER) if "autoscaler" in url else dict(LOAD))

    monkeypatch.setattr(requests, "request", fake)
    client = create_app(type("C", (TestConfig,), CONFIG)).test_client()
    token = client.post("/api/admin/login", json={"username": "admin", "password": "admin123"}).get_json()["token"]
    return type("D", (), {"client": client, "calls": calls, "headers": {"Authorization": f"Bearer {token}"}})


PATHS = [("get", "/status"), ("post", "/scale"), ("post", "/autoscale"), ("post", "/loadtest"), ("post", "/loadtest/stop")]


@pytest.mark.parametrize(("method", "path"), PATHS)
def test_requires_an_admin(client, method, path):
    assert getattr(client, method)(f"/api/admin/cluster{path}").status_code == 401


@pytest.mark.parametrize(("method", "path"), PATHS)
def test_not_running_is_a_503_with_the_command_to_start_it(client, admin_headers, method, path):
    body = {"replicas": 3, "enabled": True, "pattern": "ramp", "peak_rps": 100, "duration_seconds": 30}
    response = getattr(client, method)(f"/api/admin/cluster{path}", json=body, headers=admin_headers)
    assert response.status_code == 503
    assert "stack.sh up obs scaling" in response.get_json()["error"]


def test_status_merges_the_autoscaler_and_the_load_generator(demo):
    data = demo.client.get("/api/admin/cluster/status", headers=demo.headers).get_json()
    assert data["desired"] == 2 and data["load"]["running"] is False
    assert {c[1] for c in demo.calls} == {"http://autoscaler:8000/status", "http://loadgen:8000/status"}


def test_the_shared_secret_is_sent_to_the_services_never_to_the_browser(demo):
    response = demo.client.get("/api/admin/cluster/status", headers=demo.headers)
    assert all(c[3] == {"X-Cluster-Token": "tok"} for c in demo.calls)
    assert "tok" not in response.get_data(as_text=True)


def test_scale_is_forwarded(demo):
    demo.client.post("/api/admin/cluster/scale", json={"replicas": 4}, headers=demo.headers)
    assert ("POST", "http://autoscaler:8000/scale", {"replicas": 4}) in [c[:3] for c in demo.calls]


@pytest.mark.parametrize("bad", [0, 21, "4", None, True, 2.5])
def test_scale_validates(demo, bad):
    response = demo.client.post("/api/admin/cluster/scale", json={"replicas": bad}, headers=demo.headers)
    assert response.status_code == 400 and "replicas" in response.get_json()["fields"]
    assert not demo.calls


def test_autoscale_switch_is_forwarded_and_validated(demo):
    demo.client.post("/api/admin/cluster/autoscale", json={"enabled": False}, headers=demo.headers)
    assert ("POST", "http://autoscaler:8000/autoscale", {"enabled": False}) in [c[:3] for c in demo.calls]
    assert demo.client.post("/api/admin/cluster/autoscale", json={"enabled": "yes"}, headers=demo.headers).status_code == 400


def test_loadtest_is_forwarded(demo):
    body = {"pattern": "ramp", "peak_rps": 200, "duration_seconds": 60}
    demo.client.post("/api/admin/cluster/loadtest", json=body, headers=demo.headers)
    assert ("POST", "http://loadgen:8000/start", body) in [c[:3] for c in demo.calls]


@pytest.mark.parametrize(("change", "field"), [({"pattern": "wave"}, "pattern"), ({"peak_rps": 0}, "peak_rps"),
                                                ({"peak_rps": 501}, "peak_rps"), ({"duration_seconds": 5}, "duration_seconds"),
                                                ({"duration_seconds": 301}, "duration_seconds")])
def test_loadtest_validates(demo, change, field):
    body = {"pattern": "ramp", "peak_rps": 100, "duration_seconds": 30, **change}
    response = demo.client.post("/api/admin/cluster/loadtest", json=body, headers=demo.headers)
    assert response.status_code == 400 and field in response.get_json()["fields"]
    assert not demo.calls


def test_stop(demo):
    demo.client.post("/api/admin/cluster/loadtest/stop", headers=demo.headers)
    assert ("POST", "http://loadgen:8000/stop", None) in [c[:3] for c in demo.calls]


def test_a_refusal_from_a_service_is_passed_on(monkeypatch, demo):
    monkeypatch.setattr(requests, "request", lambda *a, **k: Reply({"error": "a load test is already running"}, 409))
    body = {"pattern": "ramp", "peak_rps": 100, "duration_seconds": 30}
    response = demo.client.post("/api/admin/cluster/loadtest", json=body, headers=demo.headers)
    assert response.status_code == 409 and "already running" in response.get_json()["error"]


def test_an_unreachable_service_is_a_503(monkeypatch, demo):
    def refuse(*_a, **_k):
        raise requests.ConnectionError("down")

    monkeypatch.setattr(requests, "request", refuse)
    assert demo.client.get("/api/admin/cluster/status", headers=demo.headers).status_code == 503
    assert cluster.HINT.endswith("stack.sh up obs scaling")
