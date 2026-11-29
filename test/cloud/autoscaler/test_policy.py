"""The autoscaler's decisions, tested as plain functions: no Docker, no clock, no network."""
import pytest

from policy import Policy, State, applied, clamp, decide

P = Policy(minimum=2, maximum=6, scale_out_above_rps=40, scale_in_below_rps=10, cooldown_seconds=20, out_checks=2, in_checks=6)


def run(samples, replicas=2, policy=P, start=1000.0, state=None):
    """Feed one load sample every 5 seconds; return the decisions made."""
    state = state or State()
    now, made = start, []
    for total in samples:
        decision = decide(policy, state, replicas, total, now)
        if decision:
            made.append(decision)
            applied(state, now)
            replicas = decision.target
        now += 5
    return made


def test_steady_moderate_load_changes_nothing():
    assert run([50] * 30) == []  # 25 req/s per replica: between the two thresholds


def test_a_single_spike_sample_does_not_scale():
    assert run([200, 20, 20, 20]) == []  # needs two samples in a row


def test_sustained_load_scales_out_in_one_proportional_step():
    [decision] = run([200, 200], replicas=2)
    assert (decision.action, decision.current) == ("scale_out", 2)
    assert decision.target == 6  # ceil(200 / (40 * 0.7)) = 8, capped at the maximum
    assert "100.0 requests/s per replica is above 40" in decision.reason


def test_modest_overload_adds_at_least_one_replica():
    [decision] = run([90, 90], replicas=2)  # 45 per replica, just over the threshold
    assert decision.target == 4  # ceil(90 / 28) = 4


def test_never_scales_out_past_the_maximum():
    assert run([1000] * 10, replicas=6) == []


def test_cooldown_blocks_a_second_change():
    made = run([200] * 8, replicas=2)  # 40 seconds of overload
    assert len(made) == 1  # scaled to 6, then at the maximum


def test_scale_in_needs_a_long_calm_period_and_goes_one_at_a_time():
    made = run([4] * 40, replicas=4)  # about 1 req/s per replica
    assert [d.action for d in made] == ["scale_in", "scale_in"]
    assert [(d.current, d.target) for d in made] == [(4, 3), (3, 2)]


def test_scale_in_stops_at_the_minimum():
    assert run([0] * 60, replicas=2) == []


def test_calm_streak_resets_when_load_returns():
    assert run([4] * 5 + [100] + [4] * 5, replicas=4) == []  # never 6 calm samples in a row


def test_cooldown_applies_after_a_manual_change_too():
    state = State()
    applied(state, 1000.0)
    assert decide(P, state, 2, 500, 1005.0) is None  # inside the cooldown
    state.high = 5
    assert decide(P, state, 2, 500, 1021.0) is not None


@pytest.mark.parametrize(("wanted", "expected"), [(0, 2), (1, 2), (4, 4), (99, 6)])
def test_clamp(wanted, expected):
    assert clamp(P, wanted) == expected
