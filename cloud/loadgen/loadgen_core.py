"""The shape of the load and the arithmetic around it. Pure functions, no network."""
import random
import string

PATTERNS = ("ramp", "spike", "steady")


def rate_at(pattern: str, peak_rps: float, elapsed: float, duration: float) -> float:
    """Requests per second the generator should be sending `elapsed` seconds into the test.

    ramp   climbs linearly from 5% of the peak to the peak over the first 70% of the test, then holds
    spike  idles at 10% of the peak, jumps to the peak for the middle half of the test, then drops back
    steady holds the peak the whole time
    """
    if pattern == "steady":
        return peak_rps
    if pattern == "ramp":
        climb = max(duration * 0.7, 1e-9)
        return peak_rps if elapsed >= climb else peak_rps * (0.05 + 0.95 * elapsed / climb)
    if pattern == "spike":
        low = max(peak_rps * 0.1, 1.0)
        return peak_rps if duration * 0.25 <= elapsed < duration * 0.75 else low
    raise ValueError(f"unknown pattern {pattern!r}")


def percentile(values: list[float], fraction: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(len(ordered) * fraction))]


def pick_request(rng: random.Random, course_ids: int = 12) -> str:
    """A path to request. Most are searches with a random term, which the cache has never seen,
    so each one is real database work; the rest are the cheap cached endpoints."""
    roll = rng.random()
    if roll < 0.7:
        term = "".join(rng.choices(string.ascii_lowercase, k=6))
        return f"/api/courses?q={term}"
    if roll < 0.9:
        return "/api/meta"
    return f"/api/courses/{rng.randint(1, course_ids)}"
