"""Autoscaler for the local Docker demo.

It watches the request rate of every API replica in Prometheus and starts or stops real
containers with `docker compose up --scale`, following policy.py. It also answers the admin
panel's "Load balancing" page (through the API, which holds the shared secret).

SECURITY: this container mounts the Docker socket, which is effectively root on the host.
That is acceptable for a throwaway local demo and is why this service exists only in the
Compose `scaling` profile. It is never deployed by Ansible and never goes to AWS (there the
equivalent is an Auto Scaling group behind a load balancer).
"""
import hmac
import logging
import os
import subprocess
import threading
import time
from collections import deque

import requests
from flask import Flask, jsonify, request

from policy import Policy, State, applied, clamp, decide

log = logging.getLogger("autoscaler")

PROJECT = os.getenv("COMPOSE_PROJECT", "learnhub")
SERVICE = os.getenv("SCALE_SERVICE", "server")
COMPOSE_FILE = os.getenv("COMPOSE_FILE", "/project/cloud/docker/docker-compose.yml")
PROMETHEUS_URL = os.getenv("PROMETHEUS_URL", "http://prometheus:9090")
TOKEN = os.getenv("CLUSTER_TOKEN", "")
INTERVAL = float(os.getenv("INTERVAL_SECONDS", "5"))

policy = Policy(
    minimum=int(os.getenv("MIN_REPLICAS", "2")),
    maximum=int(os.getenv("MAX_REPLICAS", "6")),
    scale_out_above_rps=float(os.getenv("SCALE_OUT_ABOVE_RPS", "40")),
    scale_in_below_rps=float(os.getenv("SCALE_IN_BELOW_RPS", "10")),
    cooldown_seconds=float(os.getenv("COOLDOWN_SECONDS", "20")),
)

# One series per API replica, labelled with its container name (the same name the API
# reports in X-Served-By): requests per second over the last 15 seconds.
RPS_QUERY = (
    'sum by (hostname) (rate(http_requests_total{job="learnhub-api"}[15s]) '
    "* on (instance) group_left (hostname) max by (instance, hostname) (learnhub_replica_info))"
)

app = Flask(__name__)
lock = threading.RLock()
scaling = threading.Lock()  # held while a `docker compose` scale command runs
state = State()
settings = {"autoscale": True}
decisions: deque = deque(maxlen=30)
history: deque = deque(maxlen=120)  # 10 minutes at 5-second samples
latest = {"replicas": [], "rps": {}, "total": 0.0}


def sh(args: list[str], timeout: int = 90) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, text=True, timeout=timeout)


def list_replicas() -> list[dict]:
    """The running API containers of this Compose project, with their address and health."""
    ids = sh(["docker", "ps", "-q", "--filter", f"label=com.docker.compose.project={PROJECT}",
              "--filter", f"label=com.docker.compose.service={SERVICE}"]).stdout.split()
    if not ids:
        return []
    fmt = ("{{.Config.Hostname}}|{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}|"
           "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}|{{.State.Running}}")
    out = sh(["docker", "inspect", "--format", fmt, *ids]).stdout.strip().splitlines()
    replicas = []
    for line in out:
        hostname, address, health, running = line.split("|")
        if running != "true":
            continue
        replicas.append({"hostname": hostname, "address": address,
                         "state": "starting" if health == "starting" else "up"})
    return sorted(replicas, key=lambda r: r["hostname"])


def fetch_rps() -> dict[str, float] | None:
    """requests/s per replica, or None if Prometheus cannot be read (then we never scale)."""
    try:
        response = requests.get(f"{PROMETHEUS_URL}/api/v1/query", params={"query": RPS_QUERY}, timeout=3)
        response.raise_for_status()
        result = response.json()["data"]["result"]
        return {r["metric"].get("hostname", "?"): max(float(r["value"][1]), 0.0) for r in result
                if r["value"][1] not in ("NaN", "+Inf", "-Inf")}
    except (requests.RequestException, ValueError, KeyError) as exc:
        log.warning("cannot read Prometheus: %s", exc)
        return None


def apply_scale(target: int, action: str, reason: str) -> None:
    """Start or stop containers so that exactly `target` replicas run."""
    with scaling:
        current = len(list_replicas())
        log.info("scaling %s %d -> %d (%s)", action, current, target, reason)
        result = sh(["docker", "compose", "-p", PROJECT, "-f", COMPOSE_FILE, "up", "-d", "--no-deps",
                     "--no-recreate", "--no-build", "--scale", f"{SERVICE}={target}", SERVICE], timeout=180)
        with lock:
            decisions.appendleft({"ts": int(time.time()), "action": action, "from": current, "to": target,
                                  "reason": reason if result.returncode == 0
                                  else f"{reason} (failed: {result.stderr.strip()[-120:]})"})
            applied(state, time.time())
        if result.returncode != 0:
            log.error("docker compose failed: %s", result.stderr)


def tick() -> None:
    replicas = list_replicas()
    rps = fetch_rps()
    now = time.time()
    with lock:
        per_replica = {r["hostname"]: round((rps or {}).get(r["hostname"], 0.0), 2) for r in replicas}
        total = round(sum(per_replica.values()), 2)
        latest.update(replicas=replicas, rps=per_replica, total=total)
        history.append({"ts": int(now), "replicas": len(replicas), "total_rps": total, "per_replica": per_replica})
        enabled = settings["autoscale"]
        decision = decide(policy, state, len(replicas), total, now) if (enabled and rps is not None) else None
    if decision and not scaling.locked():
        threading.Thread(target=apply_scale, args=(decision.target, decision.action, decision.reason),
                         daemon=True).start()


def loop() -> None:
    while True:
        try:
            tick()
        except Exception:  # noqa: BLE001 - the loop must survive anything
            log.exception("autoscaler tick failed")
        time.sleep(INTERVAL)


def snapshot() -> dict:
    with lock:
        total = latest["total"]
        replicas = [{**r, "rps": latest["rps"].get(r["hostname"], 0.0),
                     "share": round(latest["rps"].get(r["hostname"], 0.0) / total, 3) if total else 0.0}
                    for r in latest["replicas"]]
        return {
            "replicas": replicas, "desired": len(replicas), "min": policy.minimum, "max": policy.maximum,
            "total_rps": total,
            "autoscale": {"enabled": settings["autoscale"], "scale_out_above_rps": policy.scale_out_above_rps,
                          "scale_in_below_rps": policy.scale_in_below_rps, "cooldown_seconds": policy.cooldown_seconds},
            "decisions": list(decisions), "history": list(history),
        }


@app.before_request
def authenticate():
    sent = request.headers.get("X-Cluster-Token", "")
    if not TOKEN or not hmac.compare_digest(sent.encode(), TOKEN.encode()):
        return jsonify(error="unauthorized"), 401
    return None


@app.get("/status")
def status():
    return jsonify(snapshot())


@app.post("/scale")
def scale():
    body = request.get_json(silent=True) or {}
    try:
        target = clamp(policy, int(body["replicas"]))
    except (KeyError, TypeError, ValueError):
        return jsonify(error="replicas must be a whole number"), 400
    current = len(list_replicas())
    if target != current:
        if scaling.locked():
            return jsonify(error="A scaling operation is already running. Wait for it to finish."), 409
        # Starting containers can take a while: do it in the background and let the status
        # endpoint show the new replicas as they appear
        reason = f"set to {target} replica{'s' if target != 1 else ''} by an administrator"
        threading.Thread(target=apply_scale, args=(target, "manual", reason), daemon=True).start()
    return jsonify(snapshot())


@app.post("/autoscale")
def autoscale():
    body = request.get_json(silent=True) or {}
    settings["autoscale"] = bool(body.get("enabled"))
    with lock:
        state.high = state.low = 0
    return jsonify(snapshot())


def start() -> None:
    threading.Thread(target=loop, daemon=True).start()


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
if os.getenv("AUTOSCALER_NO_LOOP") != "1":
    start()
