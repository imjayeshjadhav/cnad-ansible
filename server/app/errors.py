"""Domain errors raised by services and turned into JSON responses by the app."""


class ServiceError(Exception):
    status = 400
    headers: dict[str, str] = {}

    def __init__(self, message: str, fields: dict | None = None):
        super().__init__(message)
        self.message = message
        self.fields = fields or {}

    def to_dict(self) -> dict:
        body = {"error": self.message}
        if self.fields:
            body["fields"] = self.fields
        return body


class ValidationError(ServiceError):
    status = 400


class NotFoundError(ServiceError):
    status = 404


class ConflictError(ServiceError):
    status = 409


class UpstreamUnavailable(ServiceError):
    """503: a service this feature depends on (Prometheus, Loki, ...) is not reachable."""

    status = 503


class RateLimited(ServiceError):
    """429: the caller sent too many requests; Retry-After says when to try again."""

    status = 429

    def __init__(self, retry_after: int):
        seconds = max(int(retry_after), 1)
        super().__init__(f"Too many requests. Try again in {seconds} second{'s' if seconds != 1 else ''}.")
        self.retry_after = seconds
        self.headers = {"Retry-After": str(seconds)}

    def to_dict(self) -> dict:
        return {**super().to_dict(), "retry_after": self.retry_after}
