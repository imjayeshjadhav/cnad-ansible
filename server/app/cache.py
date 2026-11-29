"""Redis connection and the catalogue cache.

The cache is *cache-aside* with **version-counter invalidation**: every key embeds the
current catalogue version, and any change (an enrollment, an admin course edit) bumps the
counter. Old keys simply stop being read and expire on their own, so nothing needs to scan
or delete keys, and a slow request that started before a change can never serve stale data.

Everything here fails open: if Redis is missing or down the API still works, just without
caching (`X-Cache: BYPASS`).
"""
import json
import logging
import time

import redis
from flask import Flask, Response, current_app, jsonify, request

from . import metrics

log = logging.getLogger("learnhub.cache")

VERSION_KEY = "learnhub:catalogue:version"
_last_warning = 0.0


def _make_client(url: str):
    # Short timeouts: a slow Redis must never make the API slow
    return redis.Redis.from_url(url, socket_timeout=0.5, socket_connect_timeout=0.5, decode_responses=True)


def init_app(app: Flask) -> None:
    url = app.config.get("REDIS_URL")
    app.extensions["learnhub_redis"] = _make_client(url) if url else None


def get_redis():
    return current_app.extensions.get("learnhub_redis")


def get_redis_for(app: Flask):
    return app.extensions.get("learnhub_redis")


def _safe(operation, default=None):
    """Run a Redis operation; on any connection problem log (at most every 30 s) and return default."""
    global _last_warning
    try:
        return operation()
    except (redis.RedisError, OSError) as exc:
        if time.time() - _last_warning > 30:
            _last_warning = time.time()
            log.warning("redis unavailable, continuing without it: %s", exc)
        return default


def status() -> dict:
    """For /api/readyz. Redis being down never makes the API 'not ready'."""
    client = get_redis()
    if client is None:
        return {"enabled": False, "connected": False, "latency_ms": None}
    started = time.perf_counter()
    ok = _safe(client.ping, False)
    return {"enabled": True, "connected": bool(ok),
            "latency_ms": round((time.perf_counter() - started) * 1000, 1) if ok else None}


def _respond(data, result: str) -> Response:
    response = jsonify(data)
    response.headers["X-Cache"] = result
    metrics.CACHE.labels(result).inc()
    return response


def cached_json(compute) -> Response:
    """Serve compute() from Redis when possible. The key is the path plus the sorted query string."""
    client = get_redis()
    if client is None:
        return _respond(compute(), "BYPASS")
    version = _safe(lambda: int(client.get(VERSION_KEY) or 0))
    if version is None:
        return _respond(compute(), "BYPASS")
    query = "&".join(f"{k}={v}" for k, v in sorted(request.args.items()))
    key = f"learnhub:catalogue:v{version}:{request.path}?{query}"
    raw = _safe(lambda: client.get(key))
    if raw is not None:
        return _respond(json.loads(raw), "HIT")
    data = compute()
    _safe(lambda: client.set(key, json.dumps(data), ex=current_app.config["CACHE_TTL"]))
    return _respond(data, "MISS")


def invalidate_catalogue() -> None:
    """Call after anything that changes what the catalogue shows (seats left, course details)."""
    client = get_redis()
    if client is not None:
        _safe(lambda: client.incr(VERSION_KEY))
