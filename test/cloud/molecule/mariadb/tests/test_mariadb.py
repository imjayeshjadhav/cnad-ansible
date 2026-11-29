"""Molecule verifier: reuses the database infrastructure tests."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[3] / "infra"))

from test_db import *  # noqa: E402,F401,F403

testinfra_hosts = ["ansible://all"]
