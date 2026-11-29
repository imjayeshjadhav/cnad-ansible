"""Post-deployment smoke tests: is the deployed stack serving correctly?

Point BASE_URL at any deployment:
    Docker Compose   BASE_URL=http://localhost:8080
    Local lab        BASE_URL=http://172.30.0.10
    AWS              BASE_URL=http://<web01 public IP>
"""
import os

import pytest
import requests

BASE_URL = os.getenv("BASE_URL", "").rstrip("/")
pytestmark = pytest.mark.skipif(not BASE_URL, reason="set BASE_URL to a running deployment")
TIMEOUT = 10


def get(path, **kwargs):
    return requests.get(f"{BASE_URL}{path}", timeout=TIMEOUT, **kwargs)


def test_home_page_is_served():
    response = get("/")
    assert response.status_code == 200
    assert '<div id="root">' in response.text


def test_client_routes_fall_back_to_the_app():
    """Deep links such as /admin/courses must load the single-page app, not 404."""
    response = get("/admin/courses")
    assert response.status_code == 200
    assert '<div id="root">' in response.text


def test_api_is_ready_and_connected_to_the_database():
    response = get("/api/readyz")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "ready"
    assert body["database"]["connected"] is True


def test_database_runs_on_a_separate_host():
    """Three-tier check: the API talks to a database that is not on the web node."""
    body = get("/api/readyz").json()
    assert body["database"]["engine"] == "mysql"
    assert body["database"]["host"] not in ("local", "localhost", "127.0.0.1")


def test_catalogue_has_courses():
    courses = get("/api/courses").json()
    assert len(courses) >= 1
    assert {"code", "title", "seats_left"} <= set(courses[0])


def test_admin_api_is_protected():
    assert get("/api/admin/stats").status_code == 401


def test_security_headers_are_set():
    headers = get("/").headers
    assert headers.get("X-Content-Type-Options") == "nosniff"
    assert headers.get("X-Frame-Options") == "DENY"
    assert "Referrer-Policy" in headers


def test_static_assets_are_cached_long_term():
    html = get("/").text
    asset = html.split('src="', 1)[1].split('"', 1)[0]  # the fingerprinted JS bundle
    response = get(asset)
    assert response.status_code == 200
    assert "immutable" in response.headers.get("Cache-Control", "")


def test_server_version_is_hidden():
    assert "nginx/" not in get("/").headers.get("Server", "")


def test_responses_name_the_serving_node():
    assert get("/api/healthz").headers.get("X-Served-By")
