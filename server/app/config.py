"""Twelve-factor configuration: every setting comes from the environment.

The same code runs locally (SQLite) and on AWS (MariaDB on the DB EC2 instance);
only DATABASE_URL changes.
"""
import os


def _bool(name: str, default: str) -> bool:
    return os.getenv(name, default).strip().lower() in {"1", "true", "yes", "on"}


_DEFAULT_DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///learnhub.db")
_REPLICA_URL = os.getenv("DATABASE_REPLICA_URL") or None


class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-change-me")
    SQLALCHEMY_DATABASE_URI = _DEFAULT_DATABASE_URL
    # Create tables straight from the models at start-up. Convenient for a throwaway
    # SQLite file; off for real databases, where `flask init-db` applies the migrations.
    # Optional read replica for the admin statistics and CSV export (see replica.py). Leave unset
    # for a single database. MONITOR_* are read-only accounts used to measure replica lag and to
    # fill the admin Database page.
    DATABASE_REPLICA_URL = _REPLICA_URL
    SQLALCHEMY_BINDS = {"replica": _REPLICA_URL} if _REPLICA_URL else {}
    MONITOR_URL = os.getenv("MONITOR_URL") or None
    MONITOR_REPLICA_URL = os.getenv("MONITOR_REPLICA_URL") or None
    REPLICA_MAX_LAG = float(os.getenv("REPLICA_MAX_LAG", "5"))  # seconds
    AUTO_CREATE_TABLES = _bool(
        "AUTO_CREATE_TABLES", "true" if _DEFAULT_DATABASE_URL.startswith("sqlite") else "false"
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    # pool_pre_ping survives MariaDB closing idle connections (wait_timeout)
    SQLALCHEMY_ENGINE_OPTIONS = {"pool_pre_ping": True, "pool_recycle": 280}

    ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "admin")
    ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "admin123")
    ADMIN_TOKEN_MAX_AGE = int(os.getenv("ADMIN_TOKEN_MAX_AGE", "28800"))  # 8 hours

    SEED_ON_START = _bool("SEED_ON_START", "true")
    # Startup waits for the DB with linear backoff: delay, 2*delay, 3*delay ...
    DB_CONNECT_RETRIES = int(os.getenv("DB_CONNECT_RETRIES", "5"))
    DB_CONNECT_DELAY = float(os.getenv("DB_CONNECT_DELAY", "2"))
    # Redis: catalogue cache and rate-limit counters shared by every replica.
    # Unset means no cache and per-process rate limits, so a laptop needs no Redis.
    REDIS_URL = os.getenv("REDIS_URL") or None
    CACHE_TTL = int(os.getenv("CACHE_TTL", "15"))  # seconds; changes also invalidate immediately
    RATELIMIT_ENABLED = _bool("RATELIMIT_ENABLED", "true")
    RATELIMIT_DEFAULT = os.getenv("RATELIMIT_DEFAULT", "240/minute")  # whole API, per client IP
    RATELIMIT_ENROLL = os.getenv("RATELIMIT_ENROLL", "10/minute")
    RATELIMIT_LOGIN = os.getenv("RATELIMIT_LOGIN", "5/minute")  # brute-force protection
    LOADTEST_KEY = os.getenv("LOADTEST_KEY") or None  # lets the load generator skip rate limits
    # Reverse proxies in front of the API whose X-Forwarded-For we trust (Nginx = 1)
    TRUSTED_PROXIES = int(os.getenv("TRUSTED_PROXIES", "1"))
    # Admin Monitoring page: where to read metrics, logs and traces (unset = reports "not running")
    PROMETHEUS_URL = os.getenv("PROMETHEUS_URL") or None
    LOKI_URL = os.getenv("LOKI_URL") or None
    JAEGER_URL = os.getenv("JAEGER_URL") or None
    MONITORING_TIMEOUT = float(os.getenv("MONITORING_TIMEOUT", "3"))
    # Admin "Load balancing" page: the local autoscaler and load generator (Compose `scaling` profile)
    AUTOSCALER_URL = os.getenv("AUTOSCALER_URL") or None
    LOADGEN_URL = os.getenv("LOADGEN_URL") or None
    CLUSTER_TOKEN = os.getenv("CLUSTER_TOKEN") or None  # shared secret with those two services
    LOG_DIR = os.getenv("LOG_DIR")  # e.g. /var/log/learnhub/api (created by Ansible)
    LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO")
    LOG_FORMAT = os.getenv("LOG_FORMAT", "text")  # "json" for Loki
    # Tracing is off unless an OTLP/HTTP endpoint is given, e.g. http://jaeger:4318
    OTEL_EXPORTER_OTLP_ENDPOINT = os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT") or None
    OTEL_SERVICE_NAME = os.getenv("OTEL_SERVICE_NAME", "learnhub-api")
    CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*")
    APP_VERSION = os.getenv("APP_VERSION", "2.0.0")


class TestConfig(Config):
    TESTING = True
    SECRET_KEY = "test-secret"
    SQLALCHEMY_DATABASE_URI = os.getenv("TEST_DATABASE_URL", "sqlite:///:memory:")
    SQLALCHEMY_ENGINE_OPTIONS = {}
    AUTO_CREATE_TABLES = True
    REDIS_URL = None
    RATELIMIT_ENABLED = False  # tests that need it switch it on explicitly
    LOADTEST_KEY = None
    PROMETHEUS_URL = LOKI_URL = JAEGER_URL = None
    DATABASE_REPLICA_URL = MONITOR_URL = MONITOR_REPLICA_URL = None
    SQLALCHEMY_BINDS = {}
    AUTOSCALER_URL = LOADGEN_URL = CLUSTER_TOKEN = None
    ADMIN_USERNAME = "admin"
    ADMIN_PASSWORD = "admin123"
    SEED_ON_START = False
    DB_CONNECT_RETRIES = 1
    DB_CONNECT_DELAY = 0
    LOG_DIR = None
