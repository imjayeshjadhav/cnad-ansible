"""Talks to the local autoscaler and load generator for the admin "Load balancing" page.

The browser never calls those services (they hold a shared secret and can start containers);
the API does it for a signed-in admin and merges both answers into one status object.
"""
import requests
from flask import current_app

from ..errors import ConflictError, UpstreamUnavailable, ValidationError

HINT = "The scaling demo isn't running. Start it with: bash cloud/scripts/stack.sh up obs scaling"
PATTERNS = ("ramp", "spike", "steady")


def _call(setting: str, method: str, path: str, body: dict | None = None) -> dict:
    base = current_app.config.get(setting)
    token = current_app.config.get("CLUSTER_TOKEN")
    if not base or not token:
        raise UpstreamUnavailable(HINT)
    try:
        response = requests.request(method, base.rstrip("/") + path, json=body, timeout=5,
                                    headers={"X-Cluster-Token": token})
    except requests.RequestException as exc:
        current_app.logger.warning("cluster upstream %s%s failed: %s", setting, path, exc)
        raise UpstreamUnavailable(HINT) from exc
    if response.status_code in (400, 409):
        message = (response.json() or {}).get("error", "The request was refused.")
        raise (ValidationError if response.status_code == 400 else ConflictError)(message)
    if not response.ok:
        raise UpstreamUnavailable(HINT)
    return response.json()


def status() -> dict:
    merged = _call("AUTOSCALER_URL", "GET", "/status")
    merged["load"] = _call("LOADGEN_URL", "GET", "/status")
    return merged


def scale(replicas) -> dict:
    if isinstance(replicas, bool) or not isinstance(replicas, int) or not 1 <= replicas <= 20:
        raise ValidationError("Choose a whole number of replicas.", {"replicas": "Enter a whole number from 1 to 20."})
    _call("AUTOSCALER_URL", "POST", "/scale", {"replicas": replicas})
    return status()


def autoscale(enabled) -> dict:
    if not isinstance(enabled, bool):
        raise ValidationError("Say whether autoscaling is on or off.", {"enabled": "Must be true or false."})
    _call("AUTOSCALER_URL", "POST", "/autoscale", {"enabled": enabled})
    return status()


def start_loadtest(pattern, peak_rps, duration_seconds) -> dict:
    errors = {}
    if pattern not in PATTERNS:
        errors["pattern"] = "Choose ramp, spike or steady."
    if isinstance(peak_rps, bool) or not isinstance(peak_rps, (int, float)) or not 1 <= peak_rps <= 500:
        errors["peak_rps"] = "Enter a rate from 1 to 500 requests per second."
    if isinstance(duration_seconds, bool) or not isinstance(duration_seconds, int) or not 10 <= duration_seconds <= 300:
        errors["duration_seconds"] = "Enter a duration from 10 to 300 seconds."
    if errors:
        raise ValidationError("Check the load test settings.", errors)
    _call("LOADGEN_URL", "POST", "/start", {"pattern": pattern, "peak_rps": peak_rps, "duration_seconds": duration_seconds})
    return status()


def stop_loadtest() -> dict:
    _call("LOADGEN_URL", "POST", "/stop")
    return status()
