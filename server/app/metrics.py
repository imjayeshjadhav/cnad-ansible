"""Prometheus metrics, exposed at /metrics (deliberately *outside* /api/, so the Nginx
proxy rule for /api/ never makes it reachable from the internet).

Gunicorn runs several worker processes per replica. With PROMETHEUS_MULTIPROC_DIR set,
prometheus_client keeps each worker's numbers in memory-mapped files and /metrics merges
them, so one scrape returns the whole replica. That variable must be set before this module
is imported, which is why the container and the systemd unit set it in the environment.
"""
import os
import socket
import time

from flask import Flask, Response, g, request
from prometheus_client import (CONTENT_TYPE_LATEST, REGISTRY, CollectorRegistry, Counter, Gauge, Histogram,
                               generate_latest, multiprocess)

HOSTNAME = socket.gethostname()

# One-off commands (flask init-db) import this module without Gunicorn, whose start hook normally creates the directory.
if os.environ.get("PROMETHEUS_MULTIPROC_DIR"):
    os.makedirs(os.environ["PROMETHEUS_MULTIPROC_DIR"], exist_ok=True)

REQUESTS = Counter("http_requests_total", "HTTP requests handled", ["method", "route", "status"])
LATENCY = Histogram(
    "http_request_duration_seconds", "HTTP request latency in seconds", ["method", "route"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
)
IN_FLIGHT = Gauge("http_requests_in_flight", "Requests being handled right now", multiprocess_mode="livesum")
ENROLLMENTS = Counter("enrollments_total", "Enrollment attempts by outcome", ["outcome"])
DB_READS = Counter("db_reads_total", "Lag-tolerant reads by the database that served them", ["target"])
CACHE = Counter("cache_requests_total", "Catalogue cache lookups", ["result"])
RATE_LIMITED = Counter("rate_limited_total", "Requests refused with 429", ["scope"])
# One series per replica: lets dashboards show the container name next to its address
REPLICA_INFO = Gauge("learnhub_replica_info", "Always 1; labels identify the replica",
                     ["hostname", "version"], multiprocess_mode="max")


def _registry():
    if os.getenv("PROMETHEUS_MULTIPROC_DIR"):
        registry = CollectorRegistry()
        multiprocess.MultiProcessCollector(registry)
        return registry
    return REGISTRY


def count_enrollment(outcome: str) -> None:
    ENROLLMENTS.labels(outcome).inc()


def init_app(app: Flask) -> None:
    REPLICA_INFO.labels(HOSTNAME, app.config["APP_VERSION"]).set(1)

    @app.get("/metrics")
    def metrics() -> Response:
        return Response(generate_latest(_registry()), mimetype=CONTENT_TYPE_LATEST)

    @app.before_request
    def _begin():
        if request.path != "/metrics":
            g.metrics_started = time.perf_counter()
            IN_FLIGHT.inc()

    @app.after_request
    def _record(response):
        started = g.pop("metrics_started", None)
        if started is not None:
            IN_FLIGHT.dec()
            # The URL template, not the URL: /api/courses/<int:course_id> stays one series
            route = request.url_rule.rule if request.url_rule else "unmatched"
            REQUESTS.labels(request.method, route, str(response.status_code)).inc()
            LATENCY.labels(request.method, route).observe(time.perf_counter() - started)
        return response
