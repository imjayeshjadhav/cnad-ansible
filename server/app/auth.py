"""Stateless admin authentication with signed, time-limited tokens.

No server-side session is stored, so any web node can verify any token.
"""
import hmac
from functools import wraps

from flask import current_app, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

SALT = "learnhub-admin"


def _serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt=SALT)


def check_credentials(username: str, password: str) -> bool:
    cfg = current_app.config
    ok_user = hmac.compare_digest(username.encode(), cfg["ADMIN_USERNAME"].encode())
    ok_pass = hmac.compare_digest(password.encode(), cfg["ADMIN_PASSWORD"].encode())
    return ok_user and ok_pass


def issue_token(username: str) -> str:
    return _serializer().dumps({"sub": username, "role": "admin"})


def verify_token(token: str) -> dict:
    """Return the token payload, or raise SignatureExpired / BadSignature."""
    return _serializer().loads(token, max_age=current_app.config["ADMIN_TOKEN_MAX_AGE"])


def admin_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        header = request.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            return jsonify(error="Sign in as an administrator to continue."), 401
        try:
            payload = verify_token(header[7:])
        except SignatureExpired:
            return jsonify(error="Your session has expired. Sign in again."), 401
        except BadSignature:
            return jsonify(error="Invalid session token. Sign in again."), 401
        if payload.get("role") != "admin":
            return jsonify(error="Administrator access required."), 403
        return view(*args, **kwargs)

    return wrapper
