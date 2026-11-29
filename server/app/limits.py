"""Rate limiting: fixed-window counters, shared between API replicas through Redis.

Each client IP gets a default allowance for the whole API plus tighter limits on the
sensitive endpoints (sign-in against brute force, enrollment against floods). Counters live
in Redis so every replica and every Gunicorn worker sees the same count; without Redis, or
when it fails, an in-process counter takes over (limits then apply per process) so the limiter
never becomes a single point of failure.

The load generator sends a secret `X-Loadtest-Key` header and is exempt, otherwise the
autoscaling demo would just measure 429 responses.
"""
import hmac
import threading
import time
from functools import wraps

import redis
from flask import Flask, current_app, request

from . import cache, metrics
from .errors import RateLimited

# Never limited: orchestration probes and Prometheus scraping
EXEMPT_PATHS = {"/api/healthz", "/api/readyz"}


def parse_limit(value: str) -> tuple[int, int]:
    """'5/60' -> 5 requests per 60 seconds; also accepts 5/minute, 240/hour."""
    count, _, window = value.partition("/")
    units = {"second": 1, "minute": 60, "hour": 3600}
    return int(count), units.get(window.strip().lower(), None) or int(window)


class RateLimiter:
    def __init__(self, redis_client=None):
        self.redis = redis_client
        self._memory: dict[str, tuple[int, float]] = {}
        self._lock = threading.Lock()

    def hit(self, scope: str, identity: str, limit: int, window: int) -> tuple[bool, int, int]:
        """Count one request. Returns (allowed, remaining, seconds until the window resets)."""
        now = time.time()
        bucket = int(now // window)
        reset_in = int(window - (now % window)) or 1
        key = f"learnhub:rl:{scope}:{identity}:{bucket}"
        count = self._increment(key, window + 1)
        return count <= limit, max(limit - count, 0), reset_in

    def _increment(self, key: str, ttl: int) -> int:
        if self.redis is not None:
            try:
                pipe = self.redis.pipeline()
                pipe.incr(key)
                pipe.expire(key, ttl)
                return int(pipe.execute()[0])
            except (redis.RedisError, OSError):
                pass  # fall through to the in-process counter
        with self._lock:
            now = time.time()
            if len(self._memory) > 10_000:
                self._memory = {k: v for k, v in self._memory.items() if v[1] > now}
            count, expires = self._memory.get(key, (0, 0.0))
            if expires <= now:
                count, expires = 0, now + ttl
            self._memory[key] = (count + 1, expires)
            return count + 1


def init_app(app: Flask) -> None:
    app.extensions["learnhub_limiter"] = RateLimiter(cache.get_redis_for(app))
    app.before_request(_default_limit)


def _exempt() -> bool:
    cfg = current_app.config
    if not cfg["RATELIMIT_ENABLED"] or request.method == "OPTIONS":
        return True
    if not request.path.startswith("/api/") or request.path in EXEMPT_PATHS:
        return True
    key = cfg.get("LOADTEST_KEY")
    sent = request.headers.get("X-Loadtest-Key", "")
    return bool(key) and hmac.compare_digest(sent.encode(), key.encode())


def _check(scope: str) -> None:
    limit, window = parse_limit(current_app.config[f"RATELIMIT_{scope.upper()}"])
    limiter: RateLimiter = current_app.extensions["learnhub_limiter"]
    allowed, _remaining, reset_in = limiter.hit(scope, request.remote_addr or "unknown", limit, window)
    if not allowed:
        current_app.logger.warning("rate limited scope=%s ip=%s path=%s", scope, request.remote_addr, request.path)
        metrics.RATE_LIMITED.labels(scope).inc()
        raise RateLimited(reset_in)


def _default_limit() -> None:
    if not _exempt():
        _check("default")


def rate_limit(scope: str):
    """Decorator for routes that need a tighter limit than the API-wide default."""

    def decorator(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            if not _exempt():
                _check(scope)
            return view(*args, **kwargs)

        return wrapper

    return decorator
