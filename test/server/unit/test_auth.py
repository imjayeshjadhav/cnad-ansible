import pytest
from itsdangerous import BadSignature, SignatureExpired

from app.auth import check_credentials, issue_token, verify_token


def test_token_round_trip(ctx):
    payload = verify_token(issue_token("admin"))
    assert payload == {"sub": "admin", "role": "admin"}


def test_tampered_token_is_rejected(ctx):
    token = issue_token("admin")
    with pytest.raises(BadSignature):
        verify_token(token[:-2] + ("AA" if not token.endswith("AA") else "BB"))


def test_token_signed_with_another_key_is_rejected(ctx):
    token = issue_token("admin")
    ctx.config["SECRET_KEY"] = "a-different-secret"
    with pytest.raises(BadSignature):
        verify_token(token)


def test_expired_token_is_rejected(ctx):
    token = issue_token("admin")
    ctx.config["ADMIN_TOKEN_MAX_AGE"] = -1
    with pytest.raises(SignatureExpired):
        verify_token(token)


@pytest.mark.parametrize(
    ("username", "password", "expected"),
    [("admin", "admin123", True), ("admin", "wrong", False), ("root", "admin123", False), ("", "", False)],
)
def test_check_credentials(ctx, username, password, expected):
    assert check_credentials(username, password) is expected
