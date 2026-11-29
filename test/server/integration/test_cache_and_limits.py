"""Redis catalogue cache and rate limiting, shared between replicas.

Redis is replaced by fakeredis; several apps sharing one FakeServer stand in for several
API replicas sharing one Redis.
"""
import time

import fakeredis
import pytest
import redis

from app import cache, create_app
from app.config import TestConfig
from app.seed import seed_all


class BrokenRedis:
    """A Redis that is down: every call fails like a refused connection."""

    def __getattr__(self, name):
        def fail(*_args, **_kwargs):
            raise redis.ConnectionError("connection refused")

        return fail


@pytest.fixture()
def fake_server(monkeypatch):
    server = fakeredis.FakeServer()
    monkeypatch.setattr(cache, "_make_client",
                        lambda url: fakeredis.FakeRedis(server=server, decode_responses=True))
    return server


def make_app(**overrides):
    config = type("Config", (TestConfig,), {"REDIS_URL": "redis://fake", **overrides})
    app = create_app(config)
    with app.app_context():
        seed_all()
    return app


def login(client, password="wrong", ip=None):
    headers = {"X-Forwarded-For": ip} if ip else {}
    return client.post("/api/admin/login", json={"username": "admin", "password": password}, headers=headers)


class TestCatalogueCache:
    def test_second_request_is_served_from_cache(self, fake_server):
        client = make_app().test_client()
        first = client.get("/api/courses")
        second = client.get("/api/courses")
        assert (first.headers["X-Cache"], second.headers["X-Cache"]) == ("MISS", "HIT")
        assert first.get_json() == second.get_json()

    def test_each_query_string_has_its_own_entry(self, fake_server):
        client = make_app().test_client()
        assert client.get("/api/courses?q=ansible").headers["X-Cache"] == "MISS"
        assert client.get("/api/courses?q=ansible").headers["X-Cache"] == "HIT"
        assert client.get("/api/courses?q=cloud").headers["X-Cache"] == "MISS"

    def test_detail_and_meta_are_cached_too(self, fake_server):
        client = make_app().test_client()
        for path in ("/api/courses/1", "/api/meta"):
            assert client.get(path).headers["X-Cache"] == "MISS"
            assert client.get(path).headers["X-Cache"] == "HIT"

    def test_without_redis_the_api_works_uncached(self):
        client = create_app(TestConfig).test_client()
        assert client.get("/api/meta").headers["X-Cache"] == "BYPASS"

    def test_an_enrollment_invalidates_the_catalogue(self, fake_server):
        client = make_app().test_client()
        before = client.get("/api/courses/2").get_json()["enrolled"]
        assert client.get("/api/courses/2").headers["X-Cache"] == "HIT"
        enrolled = client.post("/api/enrollments", json={"name": "Asha Rao", "email": "asha@test.edu", "course_id": 2})
        assert enrolled.status_code == 201
        after = client.get("/api/courses/2")
        assert after.headers["X-Cache"] == "MISS"
        assert after.get_json()["enrolled"] == before + 1

    def test_an_admin_edit_invalidates_the_catalogue(self, fake_server):
        client = make_app().test_client()
        token = login(client, "admin123").get_json()["token"]
        client.get("/api/courses/1")
        assert client.get("/api/courses/1").headers["X-Cache"] == "HIT"
        client.put("/api/admin/courses/1", json={"title": "Renamed"}, headers={"Authorization": f"Bearer {token}"})
        fresh = client.get("/api/courses/1")
        assert fresh.headers["X-Cache"] == "MISS"
        assert fresh.get_json()["title"] == "Renamed"

    def test_entries_expire(self, fake_server):
        client = make_app(CACHE_TTL=1).test_client()
        client.get("/api/meta")
        assert client.get("/api/meta").headers["X-Cache"] == "HIT"
        time.sleep(1.2)
        assert client.get("/api/meta").headers["X-Cache"] == "MISS"

    def test_errors_are_not_cached(self, fake_server):
        client = make_app().test_client()
        for _ in range(2):
            response = client.get("/api/courses/9999")
            assert response.status_code == 404
            assert "X-Cache" not in response.headers

    def test_replicas_share_one_cache(self, fake_server):
        first, second = make_app().test_client(), make_app().test_client()
        first.get("/api/courses")
        assert second.get("/api/courses").headers["X-Cache"] == "HIT"

    def test_redis_outage_degrades_to_uncached_not_to_errors(self, monkeypatch):
        monkeypatch.setattr(cache, "_make_client", lambda url: BrokenRedis())
        client = make_app().test_client()
        response = client.get("/api/courses")
        assert response.status_code == 200
        assert response.headers["X-Cache"] == "BYPASS"
        assert len(response.get_json()) == 12

    def test_readiness_reports_redis_without_depending_on_it(self, monkeypatch, fake_server):
        ready = make_app().test_client().get("/api/readyz")
        assert ready.get_json()["redis"]["connected"] is True
        monkeypatch.setattr(cache, "_make_client", lambda url: BrokenRedis())
        down = make_app().test_client().get("/api/readyz")
        assert down.status_code == 200  # Redis is optional: the API is still ready
        assert down.get_json()["redis"] == {"enabled": True, "connected": False, "latency_ms": None}


class TestRateLimiting:
    def test_repeated_bad_logins_are_blocked_with_retry_after(self, fake_server):
        client = make_app(RATELIMIT_ENABLED=True, RATELIMIT_LOGIN="3/minute").test_client()
        assert [login(client).status_code for _ in range(3)] == [401, 401, 401]
        blocked = login(client)
        assert blocked.status_code == 429
        body = blocked.get_json()
        assert body["error"].startswith("Too many requests. Try again in")
        assert 1 <= body["retry_after"] <= 60
        assert blocked.headers["Retry-After"] == str(body["retry_after"])

    def test_the_correct_password_is_also_blocked_once_over_the_limit(self, fake_server):
        client = make_app(RATELIMIT_ENABLED=True, RATELIMIT_LOGIN="2/minute").test_client()
        login(client), login(client)
        assert login(client, "admin123").status_code == 429  # a brute-forcer cannot just keep guessing

    def test_each_client_ip_has_its_own_allowance(self, fake_server):
        """Behind Nginx the real client comes from X-Forwarded-For (ProxyFix)."""
        client = make_app(RATELIMIT_ENABLED=True, RATELIMIT_LOGIN="2/minute").test_client()
        for _ in range(2):
            login(client, ip="203.0.113.7")
        assert login(client, ip="203.0.113.7").status_code == 429
        assert login(client, ip="198.51.100.9").status_code == 401  # a different visitor is unaffected

    def test_replicas_share_the_same_counters(self, fake_server):
        config = {"RATELIMIT_ENABLED": True, "RATELIMIT_LOGIN": "4/minute"}
        one, two = make_app(**config).test_client(), make_app(**config).test_client()
        login(one), login(one), login(two), login(two)
        assert login(one).status_code == 429  # 5th attempt overall, spread across two replicas
        assert login(two).status_code == 429

    def test_enrollment_has_its_own_limit(self, fake_server):
        client = make_app(RATELIMIT_ENABLED=True, RATELIMIT_ENROLL="2/minute").test_client()
        codes = [client.post("/api/enrollments",
                             json={"name": "Asha Rao", "email": f"s{n}@test.edu", "course_id": 1}).status_code
                 for n in range(3)]
        assert codes == [201, 201, 429]

    def test_whole_api_default_limit_but_probes_are_exempt(self, fake_server):
        client = make_app(RATELIMIT_ENABLED=True, RATELIMIT_DEFAULT="3/minute").test_client()
        assert [client.get("/api/meta").status_code for _ in range(3)] == [200, 200, 200]
        assert client.get("/api/meta").status_code == 429
        for _ in range(10):
            assert client.get("/api/healthz").status_code == 200
            assert client.get("/api/readyz").status_code == 200

    def test_load_generator_key_bypasses_the_limits(self, fake_server):
        config = {"RATELIMIT_ENABLED": True, "RATELIMIT_DEFAULT": "2/minute", "LOADTEST_KEY": "s3cret"}
        client = make_app(**config).test_client()
        assert all(client.get("/api/meta", headers={"X-Loadtest-Key": "s3cret"}).status_code == 200 for _ in range(8))
        wrong = [client.get("/api/meta", headers={"X-Loadtest-Key": "guess"}).status_code for _ in range(4)]
        assert 429 in wrong

    def test_limits_still_apply_without_redis(self):
        client = create_app(type("C", (TestConfig,), {"RATELIMIT_ENABLED": True, "RATELIMIT_LOGIN": "2/minute"})).test_client()
        assert [login(client).status_code for _ in range(3)] == [401, 401, 429]

    def test_limits_still_apply_when_redis_fails(self, monkeypatch):
        monkeypatch.setattr(cache, "_make_client", lambda url: BrokenRedis())
        client = make_app(RATELIMIT_ENABLED=True, RATELIMIT_LOGIN="2/minute").test_client()
        assert [login(client).status_code for _ in range(3)] == [401, 401, 429]

    def test_disabled_limits_never_block(self, fake_server):
        client = make_app(RATELIMIT_ENABLED=False, RATELIMIT_LOGIN="1/minute").test_client()
        assert all(login(client).status_code == 401 for _ in range(5))
