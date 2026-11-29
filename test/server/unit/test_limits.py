import pytest

from app import limits
from app.errors import RateLimited
from app.limits import RateLimiter, parse_limit


@pytest.mark.parametrize(
    ("text", "expected"),
    [("5/60", (5, 60)), ("240/minute", (240, 60)), ("10/hour", (10, 3600)), ("3/second", (3, 1))],
)
def test_parse_limit(text, expected):
    assert parse_limit(text) == expected


def test_counts_within_a_window_and_reports_remaining():
    limiter = RateLimiter()
    results = [limiter.hit("login", "1.2.3.4", 3, 60) for _ in range(4)]
    assert [r[0] for r in results] == [True, True, True, False]
    assert [r[1] for r in results] == [2, 1, 0, 0]
    assert 1 <= results[-1][2] <= 60


def test_scopes_and_identities_are_counted_separately():
    limiter = RateLimiter()
    assert limiter.hit("login", "a", 1, 60)[0] is True
    assert limiter.hit("login", "a", 1, 60)[0] is False
    assert limiter.hit("login", "b", 1, 60)[0] is True  # another client
    assert limiter.hit("enroll", "a", 1, 60)[0] is True  # another scope


def test_a_new_window_starts_a_new_count(monkeypatch):
    clock = {"now": 1_000_000.0}
    monkeypatch.setattr(limits.time, "time", lambda: clock["now"])
    limiter = RateLimiter()
    assert limiter.hit("x", "a", 1, 10)[0] is True
    assert limiter.hit("x", "a", 1, 10)[0] is False
    clock["now"] += 10
    assert limiter.hit("x", "a", 1, 10)[0] is True


def test_the_in_process_counter_forgets_expired_entries(monkeypatch):
    clock = {"now": 1_000_000.0}
    monkeypatch.setattr(limits.time, "time", lambda: clock["now"])
    limiter = RateLimiter()
    for n in range(10_001):
        limiter.hit("x", str(n), 5, 10)
    clock["now"] += 100
    limiter.hit("x", "fresh", 5, 10)
    assert len(limiter._memory) < 10_001


def test_rate_limited_error_carries_retry_after():
    error = RateLimited(7)
    assert error.status == 429
    assert error.headers == {"Retry-After": "7"}
    assert error.to_dict() == {"error": "Too many requests. Try again in 7 seconds.", "retry_after": 7}
    assert "1 second." in RateLimited(1).message
