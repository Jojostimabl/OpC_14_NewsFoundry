import importlib

import bcrypt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError
from sqlmodel import Session, select

from src.config import get_settings
from src.database import get_engine
from src.models import User


@pytest.fixture
def configured_db(tmp_path, monkeypatch):
    monkeypatch.setenv(
        "DATABASE_URL", f"sqlite:///{(tmp_path / 'test.sqlite').as_posix()}"
    )
    monkeypatch.setenv("JWT_SECRET", "test-only-secret-not-for-production-123456789")
    get_settings.cache_clear()
    get_engine.cache_clear()
    yield tmp_path
    get_engine().dispose()
    get_engine.cache_clear()
    get_settings.cache_clear()


def test_startup_creates_one_demo_user_with_a_hashed_password(configured_db):
    main = importlib.import_module("src.main")
    for _ in range(2):
        with TestClient(main.app) as client:
            assert client.get("/health").status_code == 200
    with Session(get_engine()) as session:
        users = session.exec(select(User)).all()
        assert len(users) == 1
        assert users[0].email == "test@test.com"
        assert users[0].hashed_password != "test"
        assert bcrypt.checkpw(b"test", users[0].hashed_password.encode())


def test_unavailable_database_prevents_startup(configured_db, monkeypatch):
    monkeypatch.setenv(
        "DATABASE_URL",
        f"sqlite:///{(configured_db / 'missing' / 'db.sqlite').as_posix()}",
    )
    get_settings.cache_clear()
    get_engine.cache_clear()
    main = importlib.import_module("src.main")
    with pytest.raises(OperationalError), TestClient(main.app):
        pytest.fail("An unavailable database must prevent startup")


def test_cors_accepts_only_the_configured_frontend(configured_db):
    main = importlib.import_module("src.main")
    with TestClient(main.app) as client:
        headers = {
            "Origin": "http://127.0.0.1:3014",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization",
        }
        assert client.options("/health", headers=headers).status_code == 200
        headers["Origin"] = "https://unexpected.example"
        assert client.options("/health", headers=headers).status_code == 400
