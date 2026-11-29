"""Logging: plain text for humans, or one JSON object per line for Loki.

Every line carries the request ID (set by Nginx as X-Request-ID, or generated here) and, when
tracing is on, the trace ID, so one request can be followed across logs, metrics and traces.
"""
import json
import logging
import os
import socket
from logging.handlers import RotatingFileHandler

from flask import Flask, g, has_request_context
from flask.logging import default_handler

TEXT_FORMAT = "%(asctime)s %(levelname)s %(name)s %(message)s"
HOSTNAME = socket.gethostname()
# Extra fields a log call can attach (extra={"http_status": 200}) that JSON output keeps
STRUCTURED_FIELDS = ("http_method", "http_path", "http_status", "duration_ms", "client_ip")


def _trace_id() -> str | None:
    try:
        from opentelemetry import trace

        context = trace.get_current_span().get_span_context()
        return f"{context.trace_id:032x}" if context.is_valid else None
    except ImportError:  # tracing packages are optional at runtime
        return None


class RequestContextFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = g.get("request_id", "-") if has_request_context() else "-"
        record.trace_id = _trace_id() or "-"
        return True


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S") + f".{int(record.msecs):03d}",
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "host": HOSTNAME,
            "request_id": getattr(record, "request_id", "-"),
            "trace_id": getattr(record, "trace_id", "-"),
        }
        for field in STRUCTURED_FIELDS:
            if hasattr(record, field):
                entry[field] = getattr(record, field)
        if record.exc_info:
            entry["exception"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


def configure(app: Flask) -> None:
    level = getattr(logging, app.config["LOG_LEVEL"].upper(), logging.INFO)
    app.logger.setLevel(level)
    formatter = JsonFormatter() if app.config["LOG_FORMAT"] == "json" else logging.Formatter(TEXT_FORMAT)
    handlers: list[logging.Handler] = []

    log_dir = app.config.get("LOG_DIR")
    if log_dir:
        os.makedirs(log_dir, exist_ok=True)
        handlers.append(RotatingFileHandler(os.path.join(log_dir, "app.log"), maxBytes=5_000_000, backupCount=5))
    if app.config["LOG_FORMAT"] == "json":
        # Containers log to stdout; Alloy ships it to Loki
        handlers.append(logging.StreamHandler())

    for handler in handlers:
        handler.setFormatter(formatter)
        handler.addFilter(RequestContextFilter())
        app.logger.addHandler(handler)
    if app.config["LOG_FORMAT"] == "json":
        # Flask attaches its own plain-text stderr handler; leaving it would log every line twice
        app.logger.removeHandler(default_handler)
