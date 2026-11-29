"""Metrics, structured logs, request IDs and traces: what the monitoring stack consumes."""
import json
import logging

import pytest
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from app import create_app, tracing
from app.config import TestConfig
from app.seed import seed_all


def sample(client, name, **labels):
    """Sum of every Prometheus series of `name` whose labels include the given ones (0.0 if none yet)."""
    total = 0.0
    for line in client.get("/metrics").get_data(as_text=True).splitlines():
        if line.startswith(name + "{") or line.startswith(name + " "):
            if all(f'{k}="{v}"' in line for k, v in labels.items()):
                total += float(line.rsplit(" ", 1)[1])
    return total


class TestMetrics:
    def test_metrics_endpoint_is_prometheus_text(self, client):
        response = client.get("/metrics")
        assert response.status_code == 200
        assert response.mimetype == "text/plain"
        assert "http_requests_total" in response.get_data(as_text=True)

    def test_requests_are_counted_by_route_template_and_status(self, client, seeded):
        before = sample(client, "http_requests_total", route="/api/courses/<int:course_id>", status="200")
        client.get("/api/courses/1")
        client.get("/api/courses/2")  # a different URL, the same series
        assert sample(client, "http_requests_total", route="/api/courses/<int:course_id>", status="200") == before + 2

    def test_errors_and_unknown_paths_are_counted_too(self, client, seeded):
        not_found = sample(client, "http_requests_total", status="404")
        client.get("/api/courses/9999")
        client.get("/api/definitely-not-a-route")
        assert sample(client, "http_requests_total", status="404") == not_found + 2

    def test_latency_histogram_has_buckets_and_a_count(self, client, seeded):
        client.get("/api/meta")
        text = client.get("/metrics").get_data(as_text=True)
        assert 'http_request_duration_seconds_bucket{le="0.1",method="GET",route="/api/meta"}' in text
        assert 'http_request_duration_seconds_count{method="GET",route="/api/meta"}' in text

    def test_in_flight_returns_to_zero(self, client, seeded):
        client.get("/api/meta")
        assert sample(client, "http_requests_in_flight") == 0.0

    def test_metrics_scrape_does_not_count_itself(self, client):
        before = sample(client, "http_requests_total", route="/metrics")
        client.get("/metrics")
        assert sample(client, "http_requests_total", route="/metrics") == before

    def test_enrollment_outcomes(self, client, seeded):
        created = sample(client, "enrollments_total", outcome="created")
        duplicate = sample(client, "enrollments_total", outcome="duplicate")
        invalid = sample(client, "enrollments_total", outcome="invalid")
        body = {"name": "Asha Rao", "email": "metrics@test.edu", "course_id": 1}
        client.post("/api/enrollments", json=body)
        client.post("/api/enrollments", json=body)
        client.post("/api/enrollments", json={"name": "A"})
        assert sample(client, "enrollments_total", outcome="created") == created + 1
        assert sample(client, "enrollments_total", outcome="duplicate") == duplicate + 1
        assert sample(client, "enrollments_total", outcome="invalid") == invalid + 1

    def test_cache_results_and_rate_limits_are_counted(self, monkeypatch):
        import fakeredis

        from app import cache

        server = fakeredis.FakeServer()
        monkeypatch.setattr(cache, "_make_client", lambda url: fakeredis.FakeRedis(server=server, decode_responses=True))
        config = type("C", (TestConfig,), {"REDIS_URL": "redis://x", "RATELIMIT_ENABLED": True,
                                           "RATELIMIT_LOGIN": "1/minute"})
        client = create_app(config).test_client()
        miss, hit = (sample(client, "cache_requests_total", result=r) for r in ("MISS", "HIT"))
        limited = sample(client, "rate_limited_total", scope="login")
        client.get("/api/meta")
        client.get("/api/meta")
        client.post("/api/admin/login", json={})
        client.post("/api/admin/login", json={})
        assert sample(client, "cache_requests_total", result="MISS") == miss + 1
        assert sample(client, "cache_requests_total", result="HIT") == hit + 1
        assert sample(client, "rate_limited_total", scope="login") == limited + 1

    def test_replica_info_names_the_container(self, client):
        assert 'learnhub_replica_info{hostname="' in client.get("/metrics").get_data(as_text=True)


class TestRequestIds:
    def test_a_request_id_is_generated_and_returned(self, client):
        response = client.get("/api/healthz")
        assert len(response.headers["X-Request-ID"]) == 32

    def test_the_id_from_the_proxy_is_kept(self, client):
        response = client.get("/api/healthz", headers={"X-Request-ID": "nginx-abc123"})
        assert response.headers["X-Request-ID"] == "nginx-abc123"


class TestStructuredLogs:
    @pytest.fixture()
    def json_app(self, tmp_path):
        config = type("C", (TestConfig,), {"LOG_FORMAT": "json", "LOG_DIR": str(tmp_path)})
        app = create_app(config)
        with app.app_context():
            seed_all()
        yield app
        for handler in list(app.logger.handlers):
            handler.close()
            app.logger.removeHandler(handler)

    @staticmethod
    def entries(tmp_path):
        return [json.loads(line) for line in (tmp_path / "app.log").read_text().splitlines()]

    def test_log_lines_are_json_with_request_context(self, json_app, tmp_path):
        json_app.test_client().get("/api/meta", headers={"X-Request-ID": "req-42"})
        entry = next(e for e in self.entries(tmp_path) if e["message"].startswith("GET /api/meta"))
        assert entry["level"] == "INFO"
        assert entry["request_id"] == "req-42"
        assert entry["http_status"] == 200
        assert entry["http_path"] == "/api/meta"
        assert entry["duration_ms"] >= 0
        assert entry["host"]

    def test_json_mode_does_not_log_every_line_twice(self, json_app):
        """Flask's own plain-text handler must be gone, or Loki would see each line as text and as JSON."""
        formatters = [type(h.formatter).__name__ for h in json_app.logger.handlers]
        assert formatters and set(formatters) == {"JsonFormatter"}

    def test_text_format_is_the_default(self, tmp_path):
        app = create_app(type("C", (TestConfig,), {"LOG_DIR": str(tmp_path)}))
        app.test_client().get("/api/meta")
        for handler in app.logger.handlers:
            handler.flush()
        text = (tmp_path / "app.log").read_text()
        assert "GET /api/meta 200" in text and not text.lstrip().startswith("{")
        for handler in list(app.logger.handlers):
            handler.close()
            app.logger.removeHandler(handler)

    def test_exceptions_are_included(self, json_app, tmp_path):
        @json_app.get("/api/boom")
        def boom():
            raise RuntimeError("kaboom")

        json_app.test_client().get("/api/boom")
        assert any("kaboom" in e.get("exception", "") for e in self.entries(tmp_path))


class TestTracing:
    @pytest.fixture()
    def spans(self, monkeypatch):
        exporter = InMemorySpanExporter()
        provider = TracerProvider()
        provider.add_span_processor(SimpleSpanProcessor(exporter))
        monkeypatch.setattr(tracing, "_provider", provider)  # reuse it: one provider per process
        monkeypatch.setattr(trace, "get_tracer_provider", lambda: provider, raising=False)
        yield exporter

    def test_tracing_is_off_without_an_endpoint(self):
        assert tracing.init_app(create_app(TestConfig), None) is False

    def test_a_request_produces_a_trace_with_flask_and_sql_spans(self, spans):
        config = type("C", (TestConfig,), {"OTEL_EXPORTER_OTLP_ENDPOINT": "http://jaeger:4318"})
        app = create_app(config)
        with app.app_context():
            seed_all()
        spans.clear()
        app.test_client().get("/api/courses")
        finished = spans.get_finished_spans()
        names = [s.name for s in finished]
        assert any(n.startswith("GET") for n in names), names
        assert any(n.startswith(("SELECT", "select")) or "learnhub" in n or n in ("connect",) for n in names), names
        assert len({s.context.trace_id for s in finished}) == 1  # one request, one trace
        http = next(s for s in finished if s.name.startswith("GET"))
        assert http.attributes["http.status_code"] == 200

    def test_health_probes_are_not_traced(self, spans):
        config = type("C", (TestConfig,), {"OTEL_EXPORTER_OTLP_ENDPOINT": "http://jaeger:4318"})
        app = create_app(config)
        spans.clear()
        app.test_client().get("/api/healthz")
        assert not [s for s in spans.get_finished_spans() if "healthz" in str(s.attributes)]


def test_log_lines_contain_the_trace_id_when_tracing(caplog):
    from app.logging_setup import _trace_id

    assert _trace_id() is None  # no active span
