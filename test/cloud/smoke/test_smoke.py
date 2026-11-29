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


def test_content_security_policy_restricts_the_page():
    csp = get("/").headers.get("Content-Security-Policy", "")
    assert "default-src 'self'" in csp and "frame-ancestors 'none'" in csp
    assert "script-src 'self'" in csp and "unsafe-eval" not in csp


# --- HTTPS: only where the deployment has it (the Docker stack publishes it on 8443) ---
HTTPS_URL = os.getenv("HTTPS_URL", "").rstrip("/")
CA_FILE = os.getenv("CA_FILE", True)  # the local CA, or True for a publicly trusted certificate
needs_https = pytest.mark.skipif(not HTTPS_URL, reason="set HTTPS_URL (e.g. https://localhost:8443) and CA_FILE")


@needs_https
def test_https_serves_the_app_with_a_valid_certificate():
    response = requests.get(f"{HTTPS_URL}/", timeout=TIMEOUT, verify=CA_FILE)
    assert response.status_code == 200 and '<div id="root">' in response.text
    assert requests.get(f"{HTTPS_URL}/api/healthz", timeout=TIMEOUT, verify=CA_FILE).status_code == 200


@needs_https
def test_https_refuses_old_tls_versions():
    import socket
    import ssl
    from urllib.parse import urlparse

    url = urlparse(HTTPS_URL)
    old = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    old.check_hostname = False
    old.verify_mode = ssl.CERT_NONE
    old.maximum_version = ssl.TLSVersion.TLSv1_1
    with pytest.raises((ssl.SSLError, OSError)), socket.create_connection((url.hostname, url.port or 443), timeout=5) as raw:
        old.wrap_socket(raw, server_hostname=url.hostname)


@needs_https
def test_https_negotiates_modern_tls():
    import socket
    import ssl
    from urllib.parse import urlparse

    url = urlparse(HTTPS_URL)
    context = ssl.create_default_context(cafile=CA_FILE if isinstance(CA_FILE, str) else None)
    with socket.create_connection((url.hostname, url.port or 443), timeout=5) as raw,             context.wrap_socket(raw, server_hostname=url.hostname) as tls:
        assert tls.version() in ("TLSv1.2", "TLSv1.3")


@needs_https
def test_http_port_redirects_when_enabled():
    """HTTPS_REDIRECT=on turns port 80 into a redirect; with it off the app is served on both."""
    response = requests.get(f"{BASE_URL}/courses", timeout=TIMEOUT, allow_redirects=False)
    assert response.status_code in (200, 301)
    if response.status_code == 301:
        assert response.headers["Location"].startswith("https://")
