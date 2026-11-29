"""Admin Monitoring API: reads Prometheus, Loki and Jaeger on the admin's behalf.

The three upstream services are replaced by one fake `_get`, so these tests check what the API
asks for and how it shapes the answer, not the services themselves.
"""
import json

import pytest
import requests

from app import create_app
from app.config import TestConfig
from app.services import observability

URLS = {"PROMETHEUS_URL": "http://prometheus:9090", "LOKI_URL": "http://loki:3100", "JAEGER_URL": "http://jaeger:16686"}


def prom(value, **metric):
    return {"data": {"result": [{"metric": metric, "value": [0, str(value)]}]}}


@pytest.fixture()
def monitored(monkeypatch):
    """An app with the monitoring URLs set, a recorder of upstream calls and a signed-in admin."""
    calls = []
    answers = {}

    def fake_get(setting, path, params=None):
        calls.append((setting, path, params))
        for needle, answer in answers.items():
            if needle in (params or {}).get("query", "") or needle == path:
                return answer
        return {"data": {"result": []}}

    monkeypatch.setattr(observability, "_get", fake_get)
    app = create_app(type("C", (TestConfig,), URLS))
    client = app.test_client()
    token = client.post("/api/admin/login", json={"username": "admin", "password": "admin123"}).get_json()["token"]
    return type("M", (), {"client": client, "calls": calls, "answers": answers,
                          "headers": {"Authorization": f"Bearer {token}"}})


ENDPOINTS = ["/summary", "/series", "/logs", "/traces", "/traces/abc123"]


@pytest.mark.parametrize("path", ENDPOINTS)
def test_every_monitoring_endpoint_requires_an_admin(client, path):
    assert client.get(f"/api/admin/monitoring{path}").status_code == 401


@pytest.mark.parametrize("path", ENDPOINTS)
def test_unconfigured_stack_answers_503_with_a_hint(client, admin_headers, path):
    response = client.get(f"/api/admin/monitoring{path}", headers=admin_headers)
    assert response.status_code == 503
    assert "bash cloud/scripts/stack.sh up obs" in response.get_json()["error"]


def test_an_unreachable_upstream_becomes_503_not_a_crash(monkeypatch, admin_headers):
    def refuse(*_a, **_k):
        raise requests.ConnectionError("connection refused")

    monkeypatch.setattr(requests, "get", refuse)
    client = create_app(type("C", (TestConfig,), URLS)).test_client()
    token = client.post("/api/admin/login", json={"username": "admin", "password": "admin123"}).get_json()["token"]
    response = client.get("/api/admin/monitoring/summary", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 503
    assert "stack.sh up obs" in response.get_json()["error"]


class TestSummary:
    def test_shapes_the_numbers_for_the_dashboard(self, monitored):
        monitored.answers["histogram_quantile"] = prom(0.0125)
        monitored.answers["sum by (outcome)"] = {"data": {"result": [
            {"metric": {"outcome": "created"}, "value": [0, "0.4"]}, {"metric": {"outcome": "full"}, "value": [0, "0"]}]}}
        monitored.answers["http_requests_total"] = prom(1.5)
        monitored.answers["count(up"] = prom(2)
        data = monitored.client.get("/api/admin/monitoring/summary", headers=monitored.headers).get_json()
        assert data["requests_per_second"] == 1.5
        assert data["p95_ms"] == pytest.approx(12.5)  # seconds to milliseconds
        assert data["replicas_up"] == 2
        assert data["enrollments_per_minute"] == {"created": 0.4, "full": 0.0}

    def test_nan_and_missing_values_become_null(self, monitored):
        monitored.answers["http_requests_total"] = prom("NaN")
        data = monitored.client.get("/api/admin/monitoring/summary", headers=monitored.headers).get_json()
        assert data["requests_per_second"] is None
        assert data["error_rate"] is None
        assert data["cache_hit_ratio"] is None
        assert data["enrollments_per_minute"] == {}

    def test_queries_only_the_api_job(self, monitored):
        monitored.client.get("/api/admin/monitoring/summary", headers=monitored.headers)
        queries = [params["query"] for _s, _p, params in monitored.calls]
        assert queries and all('job="learnhub-api"' in q for q in queries)


class TestSeries:
    def test_returns_points_in_milliseconds(self, monitored):
        monitored.answers["http_requests_total"] = {"data": {"result": [{"values": [[1000, "1.5"], [1030, "NaN"]]}]}}
        data = monitored.client.get("/api/admin/monitoring/series?range=15m", headers=monitored.headers).get_json()
        assert data["range"] == "15m" and data["step_seconds"] == 10
        assert data["series"]["rps"] == [[1_000_000, 1.5], [1_030_000, None]]
        assert set(data["series"]) == {"rps", "errors", "p50_ms", "p95_ms", "p99_ms", "cache_hit_ratio", "rate_limited", "in_flight"}

    def test_empty_results_give_empty_lists(self, monitored):
        data = monitored.client.get("/api/admin/monitoring/series", headers=monitored.headers).get_json()
        assert data["range"] == "1h"
        assert all(points == [] for points in data["series"].values())

    @pytest.mark.parametrize("bad", ["2d", "", "1h; drop"])
    def test_unknown_ranges_are_rejected(self, monitored, bad):
        response = monitored.client.get(f"/api/admin/monitoring/series?range={bad}", headers=monitored.headers)
        assert response.status_code == 400 and "range" in response.get_json()["fields"]


class TestLogs:
    def loki(self, *lines):
        return {"data": {"result": [{"stream": {"service": "server", "container": "learnhub-server-1"},
                                     "values": [[str(ts), line] for ts, line in lines]}]}}

    def test_json_and_plain_lines_are_both_returned_newest_first(self, monitored):
        record = json.dumps({"level": "ERROR", "message": "boom", "request_id": "r1", "trace_id": "a" * 32,
                             "exception": "Traceback..."})
        monitored.answers["/loki/api/v1/query_range"] = self.loki((100, record), (300, "GET /health 200 (plain)"),
                                                                  (200, json.dumps({"level": "INFO", "message": "ok"})))
        rows = monitored.client.get("/api/admin/monitoring/logs", headers=monitored.headers).get_json()
        assert [r["ts_ns"] for r in rows] == [300, 200, 100]
        assert rows[0]["level"] is None and rows[0]["message"] == "GET /health 200 (plain)"
        assert rows[2]["level"] == "ERROR" and rows[2]["request_id"] == "r1"
        assert rows[2]["message"] == "boom\nTraceback..."
        assert rows[2]["trace_id"] == "a" * 32

    def test_filters_become_a_logql_query(self, monitored):
        monitored.client.get('/api/admin/monitoring/logs?service=worker&level=error&q=say "hi"&limit=5',
                             headers=monitored.headers)
        _setting, path, params = monitored.calls[-1]
        assert path == "/loki/api/v1/query_range"
        assert params["query"].startswith('{service="worker"}')
        assert '\\"level\\": \\"ERROR\\"' in params["query"]
        assert 'say \\"hi\\"' in params["query"]  # quotes are escaped, so the filter cannot break out
        assert params["limit"] == 5

    def test_limit_is_capped(self, monitored):
        monitored.client.get("/api/admin/monitoring/logs?limit=100000", headers=monitored.headers)
        assert monitored.calls[-1][2]["limit"] == 500

    def test_service_names_cannot_inject_logql(self, monitored):
        response = monitored.client.get('/api/admin/monitoring/logs?service=server"}%20or%20{x="', headers=monitored.headers)
        assert response.status_code == 400
        assert not monitored.calls


def span(span_id, name, start, duration, parent=None, process="p1", tags=()):
    return {"spanID": span_id, "operationName": name, "startTime": start, "duration": duration, "processID": process,
            "references": [{"refType": "CHILD_OF", "spanID": parent}] if parent else [],
            "tags": [{"key": k, "value": v} for k, v in tags]}


TRACE = {"traceID": "t1", "processes": {"p1": {"serviceName": "learnhub-nginx"}, "p2": {"serviceName": "learnhub-api"}},
         "spans": [span("s3", "SELECT courses", 1_004_000, 2_000, parent="s2", process="p2",
                        tags=[("db.statement", "SELECT 1"), ("not.kept", "x")]),
                   span("s1", "GET /api/courses", 1_000_000, 10_000, process="p1"),
                   span("s2", "GET /api/courses", 1_002_000, 7_000, parent="s1", process="p2",
                        tags=[("http.status_code", 500)])]}


class TestTraces:
    def test_list_summarises_each_trace(self, monitored):
        monitored.answers["/api/traces"] = {"data": [TRACE]}
        rows = monitored.client.get("/api/admin/monitoring/traces", headers=monitored.headers).get_json()
        assert rows == [{"trace_id": "t1", "name": "GET /api/courses", "start_ms": 1000, "duration_ms": 10.0,
                         "spans": 3, "services": ["learnhub-api", "learnhub-nginx"], "error": True}]

    def test_detail_is_a_depth_first_waterfall(self, monitored):
        monitored.answers["/api/traces/t1"] = {"data": [TRACE]}
        data = monitored.client.get("/api/admin/monitoring/traces/t1", headers=monitored.headers).get_json()
        assert [(s["name"], s["depth"], s["service"]) for s in data["spans"]] == [
            ("GET /api/courses", 0, "learnhub-nginx"), ("GET /api/courses", 1, "learnhub-api"),
            ("SELECT courses", 2, "learnhub-api")]
        assert [s["offset_ms"] for s in data["spans"]] == [0.0, 2.0, 4.0]
        assert data["duration_ms"] == 10.0
        assert data["spans"][1]["error"] is True  # HTTP 500
        assert data["spans"][2]["tags"] == {"db.statement": "SELECT 1"}  # only useful tags are kept

    def test_missing_trace_is_explained(self, monitored):
        monitored.answers["/api/traces/gone"] = {"data": []}
        response = monitored.client.get("/api/admin/monitoring/traces/gone", headers=monitored.headers)
        assert response.status_code == 503 and "no longer stored" in response.get_json()["error"]

    def test_trace_ids_must_be_alphanumeric(self, monitored):
        response = monitored.client.get("/api/admin/monitoring/traces/..%2Fadmin", headers=monitored.headers)
        assert response.status_code in (400, 404)
        assert not monitored.calls
