"""OpenTelemetry tracing: one trace per request, with spans for Flask, SQL and Redis.

Off unless OTEL_EXPORTER_OTLP_ENDPOINT is set (the Compose `observability` profile sets it
to Jaeger). When Nginx also runs the OTel module, it passes the W3C `traceparent` header, so
the Nginx span becomes the parent of the API span and the whole request is one trace.
"""
import logging

from flask import Flask

log = logging.getLogger("learnhub.tracing")
_provider = None


def _make_exporter(endpoint: str):
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

    return OTLPSpanExporter(endpoint=endpoint.rstrip("/") + "/v1/traces", timeout=3)


def init_app(app: Flask, db) -> bool:
    """Returns True when tracing was switched on."""
    global _provider
    endpoint = app.config.get("OTEL_EXPORTER_OTLP_ENDPOINT")
    if not endpoint:
        return False
    from opentelemetry import trace
    from opentelemetry.instrumentation.flask import FlaskInstrumentor
    from opentelemetry.instrumentation.redis import RedisInstrumentor
    from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor

    if _provider is None:  # one provider per process, however many apps are created
        _provider = TracerProvider(resource=Resource.create({"service.name": app.config["OTEL_SERVICE_NAME"]}))
        _provider.add_span_processor(BatchSpanProcessor(_make_exporter(endpoint)))
        trace.set_tracer_provider(_provider)

    # Probes and the metrics scrape would drown real requests in noise
    FlaskInstrumentor().instrument_app(app, excluded_urls="healthz,readyz,metrics", tracer_provider=_provider)
    with app.app_context():
        SQLAlchemyInstrumentor().instrument(engine=db.engine, tracer_provider=_provider)
    RedisInstrumentor().instrument(tracer_provider=_provider)
    log.info("tracing on, exporting to %s", endpoint)
    return True
