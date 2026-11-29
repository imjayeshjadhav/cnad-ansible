"""When to add or remove API replicas. Pure functions: no Docker, no network, easy to test.

The signal is the average request rate per replica, taken from Prometheus every few seconds.
 - Scale OUT when the average stays above `scale_out_above_rps` for `out_checks` samples in a
   row. The new size is proportional to the load (aiming at 70% of the threshold per replica),
   so a sudden spike is answered in one step instead of one replica at a time.
 - Scale IN, one replica at a time, only after the average has stayed below `scale_in_below_rps`
   for `in_checks` samples. Scaling in is deliberately slower than scaling out.
 - After any change nothing happens for `cooldown_seconds`, which stops the count flapping.
"""
import math
from dataclasses import dataclass


@dataclass(frozen=True)
class Policy:
    minimum: int = 2
    maximum: int = 6
    scale_out_above_rps: float = 40.0
    scale_in_below_rps: float = 10.0
    cooldown_seconds: float = 20.0
    out_checks: int = 2
    in_checks: int = 6
    headroom: float = 0.7  # aim for this fraction of the threshold per replica after scaling out


@dataclass
class State:
    last_change: float = 0.0
    high: int = 0  # consecutive samples above the scale-out threshold
    low: int = 0  # consecutive samples below the scale-in threshold


@dataclass(frozen=True)
class Decision:
    action: str  # "scale_out" or "scale_in"
    current: int
    target: int
    reason: str


def clamp(policy: Policy, replicas: int) -> int:
    return max(policy.minimum, min(policy.maximum, replicas))


def decide(policy: Policy, state: State, replicas: int, total_rps: float, now: float) -> Decision | None:
    """Update the streak counters and return a Decision if the replica count should change."""
    average = total_rps / max(replicas, 1)
    state.high = state.high + 1 if average > policy.scale_out_above_rps else 0
    state.low = state.low + 1 if average < policy.scale_in_below_rps else 0

    if now - state.last_change < policy.cooldown_seconds:
        return None

    if state.high >= policy.out_checks and replicas < policy.maximum:
        wanted = math.ceil(total_rps / (policy.scale_out_above_rps * policy.headroom))
        target = clamp(policy, max(replicas + 1, wanted))
        return Decision("scale_out", replicas, target,
                        f"average {average:.1f} requests/s per replica is above {policy.scale_out_above_rps:g}")

    if state.low >= policy.in_checks and replicas > policy.minimum:
        return Decision("scale_in", replicas, replicas - 1,
                        f"average {average:.1f} requests/s per replica has stayed below {policy.scale_in_below_rps:g}")
    return None


def applied(state: State, now: float) -> None:
    """Record that the replica count changed: start the cooldown and clear the streaks."""
    state.last_change = now
    state.high = state.low = 0
