"""LearnHub API — application factory."""
import socket
import time
import uuid

from dotenv import load_dotenv
from flask import Flask, g, jsonify, request
from flask_cors import CORS
from flask_migrate import Migrate
from sqlalchemy import event, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError, OperationalError
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

load_dotenv()

from . import cache, limits, logging_setup, metrics, replica, tracing  # noqa: E402
from .config import Config  # noqa: E402  (environment must be loaded first)
from .dbtools import MIGRATIONS_DIR, migrate_to_head  # noqa: E402
from .errors import ServiceError  # noqa: E402
from .models import db  # noqa: E402
from .seed import seed_all  # noqa: E402

migrate = Migrate()

HOSTNAME = socket.gethostname()


@event.listens_for(Engine, "connect")
def _sqlite_foreign_keys(dbapi_conn, _record):
    """SQLite ignores foreign keys unless enabled per connection."""
    if dbapi_conn.__class__.__module__.startswith("sqlite3"):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def _register_request_id(app: Flask) -> None:
    """Every request gets an ID: Nginx sends one (X-Request-ID), otherwise we make one."""

    @app.before_request
    def _request_id():
        g.request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex

    @app.after_request
    def _echo_request_id(response):
        response.headers["X-Request-ID"] = g.get("request_id", "-")
        return response


def _register_hooks(app: Flask) -> None:
    @app.before_request
    def _start_timer():
        g.started = time.perf_counter()
        # If we booted while the DB was down, finish initialisation once it is back
        state = app.extensions["learnhub"]
        if not state["db_ready"] and time.time() - state["last_attempt"] > 5:
            state["last_attempt"] = time.time()
            state["db_ready"] = _init_database(app, seed=app.config["SEED_ON_START"],
                                               retries=1)

    @app.after_request
    def _finish(response):
        # Lets the UI (and the examiner) see which web node answered
        response.headers["X-Served-By"] = HOSTNAME
        if request.path.startswith("/api/") and request.path not in ("/api/healthz",):
            elapsed = (time.perf_counter() - g.get("started", time.perf_counter())) * 1000
            app.logger.info("%s %s %s %.1fms", request.method, request.path,
                            response.status_code, elapsed,
                            extra={"http_method": request.method, "http_path": request.path,
                                   "http_status": response.status_code, "duration_ms": round(elapsed, 1),
                                   "client_ip": request.remote_addr})
        return response


def _register_errors(app: Flask) -> None:
    @app.errorhandler(ServiceError)
    def _service_error(err: ServiceError):
        return jsonify(err.to_dict()), err.status, err.headers

    @app.errorhandler(OperationalError)
    def _db_unavailable(err: OperationalError):
        db.session.rollback()
        reason = str(err.orig).splitlines()[0] if err.orig else str(err).splitlines()[0]
        app.logger.warning("database unavailable during %s %s: %s",
                           request.method, request.path, reason)
        return jsonify(error="The database is temporarily unavailable. Try again shortly."), 503

    @app.errorhandler(HTTPException)
    def _http_error(err: HTTPException):
        return jsonify(error=err.description), err.code

    @app.errorhandler(Exception)
    def _unexpected(err: Exception):
        db.session.rollback()
        app.logger.exception("unhandled error: %s", err)
        return jsonify(error="Something went wrong on the server. Try again."), 500


def create_app(config_class: type = Config) -> Flask:
    app = Flask(__name__)
    app.config.from_object(config_class)

    logging_setup.configure(app)
    _register_request_id(app)
    db.init_app(app)
    tracing.init_app(app, db)
    # render_as_batch lets Alembic alter tables on SQLite, which cannot ALTER in place
    migrate.init_app(app, db, directory=str(MIGRATIONS_DIR), render_as_batch=True, compare_type=True)
    if app.config["TRUSTED_PROXIES"]:
        # Behind Nginx request.remote_addr is Nginx itself: take the real client from X-Forwarded-For,
        # otherwise every visitor would share one rate-limit bucket
        hops = app.config["TRUSTED_PROXIES"]
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=hops, x_proto=hops, x_host=hops)
    cache.init_app(app)
    replica.init_app(app)
    metrics.init_app(app)  # before the limiter, so refused requests are counted too
    limits.init_app(app)
    CORS(app, resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
         expose_headers=["X-Served-By", "X-Cache", "Retry-After"])

    from .routes import admin, cluster, database, health, monitoring, public

    app.register_blueprint(public.bp)
    app.register_blueprint(admin.bp)
    app.register_blueprint(health.bp)
    app.register_blueprint(monitoring.bp)
    app.register_blueprint(cluster.bp)
    app.register_blueprint(database.bp)
    _register_hooks(app)
    _register_errors(app)

    @app.cli.command("init-db")
    def init_db_command():
        """Apply schema migrations and load demo data once (the release step run by
        Ansible and Docker Compose before the web tier starts)."""
        if not _init_database(app, seed=False):  # waits until the database answers
            raise SystemExit(1)
        with app.app_context():
            before, after = migrate_to_head()
            result = seed_all()
        schema = f"unchanged at {after}" if before == after else f"{before or 'none'} -> {after}"
        # Stable output so automation can tell whether anything changed
        print(f"init-db: schema {schema}; "
              f"seeded courses={result['courses']} enrollments={result['enrollments']}")

    with app.app_context():
        backend = db.engine.url.get_backend_name()
    app.extensions["learnhub"] = {
        "db_ready": _init_database(app, seed=app.config["SEED_ON_START"]),
        "last_attempt": time.time(),
    }

    app.logger.info("LearnHub API %s started on %s (db=%s)", app.config["APP_VERSION"],
                    HOSTNAME, backend)
    return app


def _init_database(app: Flask, seed: bool, retries: int | None = None) -> bool:
    """Wait for the database; with AUTO_CREATE_TABLES also create tables (and seed).

    Safe to run from many processes at once: Gunicorn workers and several web
    nodes may race, and whoever loses simply finds the work already done.
    Never crashes the process — if the DB stays down, /api/readyz reports 503.
    Real databases get their schema from `flask init-db` (migrations), not from here.
    """
    retries = retries or app.config["DB_CONNECT_RETRIES"]
    delay = app.config["DB_CONNECT_DELAY"]
    with app.app_context():
        for attempt in range(1, retries + 1):
            try:
                if app.config["AUTO_CREATE_TABLES"]:
                    db.metadata.create_all(db.engine)  # primary only; a replica gets its tables by replication
                    if seed:
                        seed_all()
                else:
                    db.session.execute(text("SELECT 1"))
                return True
            except IntegrityError:
                db.session.rollback()
                app.logger.info("database already initialised by another process")
                return True
            except OperationalError as exc:
                db.session.rollback()
                reason = str(exc.orig).splitlines()[0] if exc.orig else str(exc)
                if "already exists" in reason:
                    return True
                app.logger.warning("database not reachable (attempt %d/%d): %s",
                                   attempt, retries, reason)
                if attempt < retries:
                    time.sleep(delay * attempt)
    app.logger.error("starting without database; /api/readyz will report unavailable")
    return False
