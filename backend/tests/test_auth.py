from datetime import UTC, datetime, timedelta

import bcrypt
import jwt
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from pydantic_ai.models.test import TestModel
from sqlmodel import Session, select

from src.auth import ALGORITHM, AUDIENCE, ISSUER
from src.config import Settings, get_settings
from src.database import get_engine
from src.models import User


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{(tmp_path / 'auth.sqlite').as_posix()}")
    monkeypatch.setenv("JWT_SECRET", "test-only-secret-not-for-production-123456789")
    get_settings.cache_clear()
    get_engine.cache_clear()
    from src.main import app

    with TestClient(app) as client:
        yield client
    get_engine.cache_clear()
    get_settings.cache_clear()


def signed_token(**overrides):
    now = datetime.now(UTC)
    claims = {
        "sub": "1",
        "iat": now,
        "exp": now + timedelta(minutes=30),
        "iss": ISSUER,
        "aud": AUDIENCE,
    }
    claims.update(overrides)
    return jwt.encode(claims, get_settings().jwt_secret, algorithm=ALGORITHM)


def test_login_and_private_profile(client):
    result = client.post("/login", json={"email": " Test@Test.com ", "password": "test"})
    assert result.status_code == 200
    assert result.headers["cache-control"] == "no-store"
    login = result.json()
    assert login["token_type"] == "bearer"
    assert login["expires_in"] == 1800
    assert login["user"] == {"id": 1, "email": "test@test.com"}
    claims = jwt.decode(
        login["access_token"], get_settings().jwt_secret,
        algorithms=["HS256"], issuer=ISSUER, audience=AUDIENCE,
    )
    assert claims["exp"] - claims["iat"] == 1800
    profile = client.get("/me", headers={"Authorization": f"Bearer {login['access_token']}"})
    assert profile.status_code == 200
    assert profile.json() == login["user"]
    assert profile.headers["cache-control"] == "no-store"
    assert "hashed_password" not in profile.text
    assert "JWT_SECRET" not in result.text


@pytest.mark.parametrize("email,password", [
    ("test@test.com", "wrong"),
    ("unknown@test.com", "test"),
    ("test@test.com", ""),
    ("test@test.com", "é" * 73),
])
def test_invalid_credentials_are_generic_and_never_crash(client, email, password):
    response = client.post("/login", json={"email": email, "password": password})
    assert response.status_code == 401
    assert response.json()["detail"] == "Adresse e-mail ou mot de passe incorrect."


def test_login_requires_both_fields(client):
    assert client.post("/login", json={"email": "test@test.com"}).status_code == 422


@pytest.mark.parametrize("header", [None, "Basic dGVzdDp0ZXN0", "Bearer invalid"])
def test_private_route_requires_a_valid_bearer(client, header):
    headers = {"Authorization": header} if header else {}
    response = client.get("/me", headers=headers)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("overrides", [
    {"exp": datetime.now(UTC) - timedelta(seconds=10)},
    {"iat": datetime.now(UTC) + timedelta(hours=1)},
    {"iss": "another-service"},
    {"aud": "another-app"},
    {"sub": "not-an-id"},
    {"sub": "99999"},
    {"sub": "-1"},
])
def test_expired_or_invalid_claims_are_rejected(client, overrides):
    token = signed_token(**overrides)
    assert client.get("/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


@pytest.mark.parametrize("claim", ["sub", "exp", "iat", "iss", "aud"])
def test_required_claims_cannot_be_omitted(client, claim):
    token = signed_token()
    claims = jwt.decode(token, options={"verify_signature": False})
    claims.pop(claim)
    token = jwt.encode(claims, get_settings().jwt_secret, algorithm=ALGORITHM)
    assert client.get("/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


@pytest.mark.parametrize("algorithm,key", [
    ("HS256", "forged-key-not-the-server-key-123456789"),
    ("HS512", "different-test-key-with-at-least-sixty-four-characters-for-sha512-123456789"),
    ("none", ""),
])
def test_forged_signatures_and_unapproved_algorithms_are_rejected(client, algorithm, key):
    claims = jwt.decode(signed_token(), options={"verify_signature": False})
    token = jwt.encode(claims, key, algorithm=algorithm)
    assert client.get("/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_deleted_user_cannot_keep_using_their_token(client):
    result = client.post("/login", json={"email": "test@test.com", "password": "test"})
    token = result.json()["access_token"]
    with Session(get_engine()) as session:
        user = session.exec(select(User)).first()
        session.delete(user)
        session.commit()
    assert client.get("/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_short_signing_secret_is_rejected(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "short")
    with pytest.raises(ValidationError):
        Settings(_env_file=None, DATABASE_URL="sqlite://")

def login_headers(client, email):
    response = client.post(
        "/login", json={"email": email, "password": "test"}
    )
    assert response.status_code == 200
    token = response.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_chat_access_is_limited_to_its_owner(client, monkeypatch):
    from src import llm

    with Session(get_engine()) as session:
        password_hash = bcrypt.hashpw(b"test", bcrypt.gensalt()).decode()
        session.add(User(email="bob@test.com", hashed_password=password_hash))
        session.commit()

    alice = login_headers(client, "test@test.com")
    bob = login_headers(client, "bob@test.com")

    created = client.post("/chats", headers=alice, json={"title": "Veille IA"})
    assert created.status_code == 201
    chat_url = f"/chats/{created.json()['id']}"
    message_url = f"{chat_url}/messages"

    fake_model = TestModel(custom_output_text="Reponse simulee")
    monkeypatch.setattr(llm, "model", fake_model)

    async def fake_news_context():
        return {
            "status": "empty", "articles": [], "captured_at": datetime.now(UTC).isoformat(),
            "system_prompt": llm.CHAT_SYSTEM_PROMPT,
        }

    monkeypatch.setattr(llm, "capture_news_context", fake_news_context)

    with llm.chat_agent.override(model=fake_model):
        sent = client.post(
            message_url, headers=alice, json={"content": "Veille IA en Europe"}
        )
        assert sent.status_code == 200
        assert [
            (message["role"], message["content"])
            for message in sent.json()["messages"]
        ] == [("user", "Veille IA en Europe"), ("assistant", "Reponse simulee")]

        before = client.get(chat_url, headers=alice)
        assert before.status_code == 200
        assert before.json()["messages"] == sent.json()["messages"]

        assert client.get(chat_url, headers=bob).status_code == 404
        denied = client.post(
            message_url, headers=bob, json={"content": "Sujet propose par Bob"}
        )
        assert denied.status_code == 404

        after = client.get(chat_url, headers=alice)
        assert after.status_code == 200
        assert after.json() == before.json()


def test_reviews_use_chat_sources_and_are_private(client, monkeypatch):
    from src import chats
    from src.models import Chat
    from src.reviews import ReviewDraft

    with Session(get_engine()) as session:
        alice_id = session.exec(select(User).where(User.email == "test@test.com")).one().id
        bob = User(email="bob@test.com", hashed_password=bcrypt.hashpw(b"test", bcrypt.gensalt()).decode())
        session.add(bob)
        session.commit()

        discussion = Chat(
            title="Énergie",
            user_id=alice_id,
            messages=[{"role": "user", "content": "Parle-moi de la rénovation."}],
            news_context={"articles": [{
                "title": "Le programme de rénovation",
                "url": "https://example.com/renovation",
                "publish_date": "2026-12-14T08:00:00Z",
            }]},
        )
        empty_chat = Chat(title="Discussion vide", user_id=alice_id)
        session.add_all([discussion, empty_chat])
        session.commit()
        chat_id, empty_id = discussion.id, empty_chat.id

    alice = login_headers(client, "test@test.com")
    bob_headers = login_headers(client, "bob@test.com")
    calls = []

    async def generate(topic, messages, catalog):
        calls.append(topic)
        assert messages[0]["role"] == "user"
        assert list(catalog) == ["S1"]
        return ReviewDraft.model_validate({
            "title": "Revue énergie",
            "summary": "Résumé de la revue",
            "articles": [{"source_id": "S99" if topic == "Source inconnue" else "S1", "summary": "Résumé de la source"}],
        })

    monkeypatch.setattr(chats, "generate_review", generate)
    url = f"/chats/{chat_id}/reviews"
    assert client.get("/reviews").status_code == 401
    assert client.post(url, headers=bob_headers, json={"content": "Rénovation"}).status_code == 404
    assert client.post(f"/chats/{empty_id}/reviews", headers=alice, json={"content": "Rénovation"}).status_code == 409
    assert calls == []

    created = client.post(url, headers=alice, json={"content": "Rénovation"})
    assert created.status_code == 201
    review = created.json()
    assert review["id"] > 0
    assert review["chat_id"] == chat_id
    assert review["articles"] == [{
        "source_id": "S1", "summary": "Résumé de la source", "title": "Le programme de rénovation",
        "publish_date": "2026-12-14T08:00:00Z", "url": "https://example.com/renovation",
    }]
    assert client.post(url, headers=alice, json={"content": "Source inconnue"}).status_code == 502
    saved = client.get("/reviews", headers=alice)
    assert saved.status_code == 200
    assert [item["id"] for item in saved.json()] == [review["id"]]
    assert client.get("/reviews", headers=bob_headers).json() == []
