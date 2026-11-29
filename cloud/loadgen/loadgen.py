"""Load generator for the autoscaling demo (local Compose `scaling` profile only).

Sends real HTTP traffic through Nginx to the API replicas, following one of three patterns
(see loadgen_core.rate_at), and reports what happened. The admin panel starts and stops it
through the API, which holds the shared secret. Requests carry X-Loadtest-Key, which the API
exempts from rate limiting; otherwise the demo would only measure 429 responses.
"""
import asyncio
import hmac
import logging
import os
import random
import threading
import time
from collections import deque

import aiohttp
from flask import Flask, jsonify, request

from loadgen_core import PATTERNS, percentile, pick_request, rate_at

log = logging.getLogger("loadgen")

TARGET = os.getenv("TARGET", "http://client")
LOADTEST_KEY = os.getenv("LOADTEST_KEY", "")
TOKEN = os.getenv("CLUSTER_TOKEN", "")
MAX_CONCURRENCY = int(os.getenv("MAX_CONCURRENCY", "300"))

app = Flask(__name__)
lock = threading.Lock()
stop_event = threading.Event()
run = {"running": False, "pattern": None, "started": 0.0, "duration": 0, "target_rps": 0.0,
       "sent": 0, "ok": 0, "limited": 0, "errors": 0, "elapsed": 0.0}
latencies: deque = deque(maxlen=3000)


def reset(pattern: str, duration: int) -> None:
    with lock:
        run.update(running=True, pattern=pattern, started=time.time(), duration=duration, target_rps=0.0,
                   sent=0, ok=0, limited=0, errors=0, elapsed=0.0)
        latencies.clear()


async def one_request(session: aiohttp.ClientSession, gate: asyncio.Semaphore, path: str) -> None:
    async with gate:
        began = time.perf_counter()
        outcome = "errors"
        try:
            async with session.get(TARGET + path, headers={"X-Loadtest-Key": LOADTEST_KEY}) as response:
                await response.read()
                outcome = "ok" if response.status < 400 else "limited" if response.status == 429 else "errors"
        except (aiohttp.ClientError, asyncio.TimeoutError):
            outcome = "errors"
        elapsed_ms = (time.perf_counter() - began) * 1000
    with lock:
        run[outcome] += 1
        latencies.append(elapsed_ms)


async def generate(pattern: str, peak_rps: float, duration: int) -> None:
    rng = random.Random()
    gate = asyncio.Semaphore(MAX_CONCURRENCY)
    timeout = aiohttp.ClientTimeout(total=10)
    started = time.monotonic()
    tasks: set = set()
    async with aiohttp.ClientSession(timeout=timeout, connector=aiohttp.TCPConnector(limit=0)) as session:
        while not stop_event.is_set():
            elapsed = time.monotonic() - started
            if elapsed >= duration:
                break
            rate = rate_at(pattern, peak_rps, elapsed, duration)
            count = max(int(rate), 1)
            with lock:
                run.update(target_rps=round(rate, 1), elapsed=round(elapsed, 1), sent=run["sent"] + count)
            tick_start = time.monotonic()
            for i in range(count):  # spread this second's requests evenly across it
                task = asyncio.create_task(one_request(session, gate, pick_request(rng)))
                tasks.add(task)
                task.add_done_callback(tasks.discard)
                await asyncio.sleep(max(0.0, tick_start + (i + 1) / count - time.monotonic()))
            await asyncio.sleep(max(0.0, tick_start + 1.0 - time.monotonic()))
        if tasks:
            await asyncio.wait(tasks, timeout=15)


def worker(pattern: str, peak_rps: float, duration: int) -> None:
    try:
        asyncio.run(generate(pattern, peak_rps, duration))
    except Exception:  # noqa: BLE001
        log.exception("load test crashed")
    finally:
        with lock:
            run.update(running=False, target_rps=0.0, elapsed=min(round(time.time() - run["started"], 1), run["duration"]))


def snapshot() -> dict:
    with lock:
        return {"running": run["running"], "pattern": run["pattern"], "elapsed_seconds": int(run["elapsed"]),
                "duration_seconds": run["duration"], "target_rps": run["target_rps"], "sent": run["sent"],
                "ok": run["ok"], "limited": run["limited"], "errors": run["errors"],
                "p95_ms": None if not latencies else round(percentile(list(latencies), 0.95), 1)}


@app.before_request
def authenticate():
    sent = request.headers.get("X-Cluster-Token", "")
    if not TOKEN or not hmac.compare_digest(sent.encode(), TOKEN.encode()):
        return jsonify(error="unauthorized"), 401
    return None


@app.get("/status")
def status():
    return jsonify(snapshot())


@app.post("/start")
def start():
    body = request.get_json(silent=True) or {}
    pattern = body.get("pattern")
    try:
        peak, duration = float(body["peak_rps"]), int(body["duration_seconds"])
    except (KeyError, TypeError, ValueError):
        return jsonify(error="peak_rps and duration_seconds are required numbers"), 400
    if pattern not in PATTERNS or not 1 <= peak <= 1000 or not 5 <= duration <= 600:
        return jsonify(error="pattern must be ramp, spike or steady; peak 1-1000 req/s; duration 5-600 s"), 400
    if snapshot()["running"]:
        return jsonify(error="a load test is already running"), 409
    stop_event.clear()
    reset(pattern, duration)
    threading.Thread(target=worker, args=(pattern, peak, duration), daemon=True).start()
    return jsonify(snapshot())


@app.post("/stop")
def stop():
    stop_event.set()
    return jsonify(snapshot())


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
