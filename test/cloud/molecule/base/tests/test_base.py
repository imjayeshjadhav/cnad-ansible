"""Molecule verifier: reuses the infrastructure tests that also run against the lab and AWS."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[3] / "infra"))

from test_common import *  # noqa: E402,F401,F403
from test_worker import test_java_installed_with_java_home  # noqa: E402,F401

# Run against the Molecule instance, not the groups named in the shared modules
testinfra_hosts = ["ansible://all"]
