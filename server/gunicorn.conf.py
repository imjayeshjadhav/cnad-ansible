"""Gunicorn settings, all overridable from the environment (rendered by Ansible on EC2)."""
import multiprocessing
import os

bind = os.getenv("GUNICORN_BIND", "0.0.0.0:5000")
workers = int(os.getenv("GUNICORN_WORKERS", multiprocessing.cpu_count() * 2 + 1))
timeout = int(os.getenv("GUNICORN_TIMEOUT", "30"))
graceful_timeout = 20
keepalive = 5

_log_dir = os.getenv("LOG_DIR")
accesslog = os.path.join(_log_dir, "access.log") if _log_dir else "-"
errorlog = os.path.join(_log_dir, "error.log") if _log_dir else "-"
loglevel = os.getenv("LOG_LEVEL", "info").lower()


# --- Prometheus multiprocess mode -------------------------------------------------------
# Each worker writes its metrics to files in PROMETHEUS_MULTIPROC_DIR; /metrics merges them.
_metrics_dir = os.getenv("PROMETHEUS_MULTIPROC_DIR")


def on_starting(server):
    """Start from a clean slate: files left by a previous run would double-count."""
    if _metrics_dir:
        os.makedirs(_metrics_dir, exist_ok=True)
        for name in os.listdir(_metrics_dir):
            os.remove(os.path.join(_metrics_dir, name))


def child_exit(server, worker):
    """A worker died or was recycled: stop reporting its live gauges."""
    if _metrics_dir:
        from prometheus_client import multiprocess

        multiprocess.mark_process_dead(worker.pid)
