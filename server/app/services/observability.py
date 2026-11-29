"""Reads metrics (Prometheus), logs (Loki) and traces (Jaeger) for the admin Monitoring page.

The browser never talks to those services: the API queries them on behalf of a signed-in
admin and returns small, display-ready JSON. If a service is unreachable the caller gets
a 503 with a hint that says how to start it.
"""
import json
import time
from collections import defaultdict

import requests
from flask import current_app

from ..errors import UpstreamUnavailable, ValidationError

HINT = "The monitoring stack isn't running. Start it with: bash cloud/scripts/stack.sh up obs"
API = 'job="learnhub-api"'

# range -> (seconds, step in seconds)
RANGES = {"15m": (900, 10), "1h": (3600, 30), "6h": (21600, 120), "24h": (86400, 300)}


def _get(setting: str, path: str, params: dict | None = None) -> dict:
    base = current_app.config.get(setting)
    if not base:
        raise UpstreamUnavailable(HINT)
    try:
        response = requests.get(base.rstrip("/") + path, params=params, timeout=current_app.config["MONITORING_TIMEOUT"])
        response.raise_for_status()
        return response.json()
    except (requests.RequestException, ValueError) as exc:
        current_app.logger.warning("monitoring upstream %s%s failed: %s", setting, path, exc)
        raise UpstreamUnavailable(HINT) from exc


def _number(value) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return None if number != number or number in (float("inf"), float("-inf")) else number


# ---- metrics ---------------------------------------------------------------------------

def _instant(query: str) -> list[dict]:
    return _get("PROMETHEUS_URL", "/api/v1/query", {"query": query})["data"]["result"]


def _scalar(query: str) -> float | None:
    result = _instant(query)
    return _number(result[0]["value"][1]) if result else None


def _quantile(q: float, window: str = "1m") -> str:
    return f"histogram_quantile({q}, sum by (le) (rate(http_request_duration_seconds_bucket{{{API}}}[{window}])))"


def _hit_ratio() -> str:
    return (f'sum(rate(cache_requests_total{{{API},result="HIT"}}[1m])) / '
            f'sum(rate(cache_requests_total{{{API},result=~"HIT|MISS"}}[1m]))')


def summary() -> dict:
    p95 = _scalar(_quantile(0.95))
    outcomes = {r["metric"].get("outcome", "?"): _number(r["value"][1]) or 0.0
                for r in _instant(f"sum by (outcome) (rate(enrollments_total{{{API}}}[5m])) * 60")}
    return {
        "requests_per_second": _scalar(f"sum(rate(http_requests_total{{{API}}}[1m]))"),
        "error_rate": _scalar(f'sum(rate(http_requests_total{{{API},status=~"5.."}}[1m])) / '
                              f"sum(rate(http_requests_total{{{API}}}[1m]))"),
        "p95_ms": None if p95 is None else p95 * 1000,
        "in_flight": _scalar(f"sum(http_requests_in_flight{{{API}}})"),
        "cache_hit_ratio": _scalar(_hit_ratio()),
        "rate_limited_per_minute": _scalar(f"sum(rate(rate_limited_total{{{API}}}[1m])) * 60"),
        "replicas_up": _scalar(f"count(up{{{API}}} == 1)"),
        "enrollments_per_minute": outcomes,
    }


def series(range_name: str) -> dict:
    if range_name not in RANGES:
        raise ValidationError(f"Choose a range: {', '.join(RANGES)}.", {"range": "Unknown range."})
    seconds, step = RANGES[range_name]
    end = int(time.time())
    queries = {
        "rps": f"sum(rate(http_requests_total{{{API}}}[1m]))",
        "errors": f'sum(rate(http_requests_total{{{API},status=~"5.."}}[1m]))',
        "p50_ms": f"{_quantile(0.5)} * 1000",
        "p95_ms": f"{_quantile(0.95)} * 1000",
        "p99_ms": f"{_quantile(0.99)} * 1000",
        "cache_hit_ratio": _hit_ratio(),
        "rate_limited": f"sum(rate(rate_limited_total{{{API}}}[1m]))",
        "in_flight": f"sum(http_requests_in_flight{{{API}}})",
    }
    out = {}
    for name, query in queries.items():
        data = _get("PROMETHEUS_URL", "/api/v1/query_range",
                    {"query": query, "start": end - seconds, "end": end, "step": step})["data"]["result"]
        values = data[0]["values"] if data else []
        out[name] = [[int(ts * 1000), _number(v)] for ts, v in values]
    return {"range": range_name, "step_seconds": step, "series": out}


# ---- logs ------------------------------------------------------------------------------

def _logql_string(text: str) -> str:
    return text.replace("\\", "\\\\").replace('"', '\\"')


def logs(service: str = "", level: str = "", text: str = "", minutes: int = 15, limit: int = 100) -> list[dict]:
    service = service or "server"
    if not service.replace("-", "").replace("_", "").isalnum():
        raise ValidationError("Unknown service.", {"service": "Use a service name such as server."})
    selector = f'{{service="{service}"}}'
    if level:
        selector += ' |= "\\"level\\": \\"' + _logql_string(level.upper()) + '\\""'
    if text:
        selector += f' |= "{_logql_string(text)}"'
    now = time.time_ns()
    result = _get("LOKI_URL", "/loki/api/v1/query_range", {
        "query": selector, "limit": min(max(limit, 1), 500), "direction": "backward",
        "start": now - minutes * 60 * 1_000_000_000, "end": now,
    })["data"]["result"]
    entries = []
    for stream in result:
        labels = stream.get("stream", {})
        for ts, line in stream["values"]:
            entry = {"ts_ns": int(ts), "service": labels.get("service"), "container": labels.get("container"),
                     "level": None, "message": line, "request_id": None, "trace_id": None}
            try:
                parsed = json.loads(line)
                entry.update(level=parsed.get("level"), message=parsed.get("message", line),
                             request_id=parsed.get("request_id"), trace_id=parsed.get("trace_id"))
                if parsed.get("exception"):
                    entry["message"] += "\n" + parsed["exception"]
            except (ValueError, AttributeError):
                pass  # plain-text line (Gunicorn, Nginx): shown as is
            entries.append(entry)
    entries.sort(key=lambda e: e["ts_ns"], reverse=True)
    return entries[:limit]


# ---- traces ----------------------------------------------------------------------------

def _is_error(span: dict) -> bool:
    tags = {t["key"]: t["value"] for t in span.get("tags", [])}
    status = tags.get("http.status_code", tags.get("http.response.status_code"))
    return tags.get("error") in (True, "true") or (status is not None and int(status) >= 500)


def _parent(span: dict) -> str | None:
    refs = [r["spanID"] for r in span.get("references", []) if r.get("refType") == "CHILD_OF"]
    return refs[0] if refs else None


def traces(limit: int = 20, lookback: str = "1h", service: str = "learnhub-api") -> list[dict]:
    data = _get("JAEGER_URL", "/api/traces",
                {"service": service, "limit": min(max(limit, 1), 100), "lookback": lookback})
    out = []
    for trace in data.get("data", []):
        spans = trace["spans"]
        ids = {s["spanID"] for s in spans}
        roots = [s for s in spans if _parent(s) not in ids] or spans
        root = min(roots, key=lambda s: s["startTime"])
        services = sorted({trace["processes"][s["processID"]]["serviceName"] for s in spans})
        end = max(s["startTime"] + s["duration"] for s in spans)
        out.append({"trace_id": trace["traceID"], "name": root["operationName"], "start_ms": root["startTime"] // 1000,
                    "duration_ms": round((end - root["startTime"]) / 1000, 2), "spans": len(spans),
                    "services": services, "error": any(_is_error(s) for s in spans)})
    return sorted(out, key=lambda t: t["start_ms"], reverse=True)


KEPT_TAGS = ("http.method", "http.status_code", "http.target", "http.route", "db.system", "db.statement",
             "db.name", "net.peer.name", "http.url", "db.operation", "url.path", "http.response.status_code")


def trace_detail(trace_id: str) -> dict:
    if not trace_id.isalnum():
        raise ValidationError("Invalid trace ID.")
    data = _get("JAEGER_URL", f"/api/traces/{trace_id}").get("data", [])
    if not data:
        raise UpstreamUnavailable("That trace is no longer stored. Jaeger keeps traces in memory.")
    trace = data[0]
    spans = {s["spanID"]: s for s in trace["spans"]}
    children = defaultdict(list)
    for span in spans.values():
        parent = _parent(span)
        children[parent if parent in spans else None].append(span)
    origin = min(s["startTime"] for s in spans.values())
    rows = []

    def walk(parent_id, depth):
        for span in sorted(children[parent_id], key=lambda s: s["startTime"]):
            rows.append({
                "span_id": span["spanID"], "parent_id": parent_id, "depth": depth,
                "service": trace["processes"][span["processID"]]["serviceName"], "name": span["operationName"],
                "offset_ms": round((span["startTime"] - origin) / 1000, 3),
                "duration_ms": round(span["duration"] / 1000, 3), "error": _is_error(span),
                "tags": {t["key"]: t["value"] for t in span.get("tags", []) if t["key"] in KEPT_TAGS},
            })
            walk(span["spanID"], depth + 1)

    walk(None, 0)
    total = max(r["offset_ms"] + r["duration_ms"] for r in rows)
    return {"trace_id": trace_id, "duration_ms": round(total, 3), "spans": rows}
