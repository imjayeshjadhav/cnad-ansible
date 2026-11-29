"""Twelve-factor configuration: values come from the environment."""
import importlib

import pytest

import app.config as config_module


@pytest.mark.parametrize("value", ["1", "true", "TRUE", " yes ", "on"])
def test_truthy_values(monkeypatch, value):
    monkeypatch.setenv("FLAG", value)
    assert config_module._bool("FLAG", "false") is True


@pytest.mark.parametrize("value", ["0", "false", "no", "off", ""])
def test_falsy_values(monkeypatch, value):
    monkeypatch.setenv("FLAG", value)
    assert config_module._bool("FLAG", "true") is False


def test_settings_are_read_from_the_environment(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "mysql+pymysql://u:p@10.0.2.11:3306/learnhub_db")
    monkeypatch.setenv("SEED_ON_START", "false")
    monkeypatch.setenv("DB_CONNECT_RETRIES", "9")
    reloaded = importlib.reload(config_module)
    try:
        assert reloaded.Config.SQLALCHEMY_DATABASE_URI.startswith("mysql+pymysql://")
        assert reloaded.Config.SEED_ON_START is False
        assert reloaded.Config.DB_CONNECT_RETRIES == 9
    finally:
        monkeypatch.undo()
        importlib.reload(config_module)


def test_defaults_work_without_any_environment(monkeypatch):
    for key in ("DATABASE_URL", "SEED_ON_START", "ADMIN_USERNAME"):
        monkeypatch.delenv(key, raising=False)
    reloaded = importlib.reload(config_module)
    assert reloaded.Config.SQLALCHEMY_DATABASE_URI == "sqlite:///learnhub.db"
    assert reloaded.Config.SEED_ON_START is True
    assert reloaded.Config.ADMIN_USERNAME == "admin"
