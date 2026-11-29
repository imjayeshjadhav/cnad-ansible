import random

import pytest

from loadgen_core import PATTERNS, percentile, pick_request, rate_at


def test_steady_holds_the_peak():
    assert {rate_at("steady", 60, t, 60) for t in (0, 30, 59)} == {60}


def test_ramp_climbs_then_holds():
    start, mid, top, end = (rate_at("ramp", 200, t, 100) for t in (0, 35, 70, 99))
    assert start == pytest.approx(10)  # 5% of the peak
    assert start < mid < top
    assert top == end == 200


def test_spike_idles_jumps_and_drops_back():
    assert rate_at("spike", 300, 2, 40) == 30  # 10% of the peak
    assert rate_at("spike", 300, 10, 40) == 300
    assert rate_at("spike", 300, 29, 40) == 300
    assert rate_at("spike", 300, 35, 40) == 30


def test_a_tiny_peak_never_idles_at_zero():
    assert rate_at("spike", 3, 0, 40) == 1


def test_unknown_pattern_is_an_error():
    with pytest.raises(ValueError):
        rate_at("wave", 10, 0, 10)


def test_percentile():
    assert percentile([], 0.95) is None
    assert percentile(list(range(1, 101)), 0.95) == 96
    assert percentile([5], 0.95) == 5


def test_requests_are_mostly_uncached_searches():
    rng = random.Random(1)
    paths = [pick_request(rng) for _ in range(2000)]
    searches = [p for p in paths if p.startswith("/api/courses?q=")]
    assert 0.6 < len(searches) / len(paths) < 0.8
    assert len(set(searches)) > len(searches) * 0.95  # random terms: the cache never has them
    assert all(p == "/api/meta" or p.startswith("/api/courses") for p in paths)
    assert set(PATTERNS) == {"ramp", "spike", "steady"}
