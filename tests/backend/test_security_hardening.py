from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.security import is_default_secret
from services.rate_limit import MAX_ACCOUNT_FAILURES, login_rate_limiter


def _login(client: TestClient, username: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def test_security_response_headers(client: TestClient) -> None:
    tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.headers.get("x-content-type-options") == "nosniff"
    assert health.headers.get("x-frame-options") == "DENY"
    assert health.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert "camera=()" in (health.headers.get("permissions-policy") or "")
    assert "frame-ancestors 'none'" in (health.headers.get("content-security-policy") or "")

    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.headers.get("cache-control") == "no-store"


def test_weak_password_rejected_on_user_creation(client: TestClient) -> None:
    admin_tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    headers = {"Authorization": f"Bearer {admin_tokens['access_token']}"}

    for weak_pw in ("lowercase123", "UPPERCASE123", "NoDigitsHere", "Short1!"):
        res = client.post(
            "/api/v1/users",
            headers=headers,
            json={
                "username": "weak.check",
                "email": "weak@conveyoriq.com",
                "full_name": "Weak Test",
                "password": weak_pw,
                "role": "Sales Executive",
                "is_active": True,
            },
        )
        assert res.status_code == 422, f"Expected 422 for weak password {weak_pw!r}, got {res.status_code}"
        assert "password" in res.text.lower()


def test_login_rate_limit_locks_after_repeated_failures(client: TestClient) -> None:
    login_rate_limiter.reset_all()
    try:
        for _ in range(MAX_ACCOUNT_FAILURES):
            res = client.post(
                "/api/v1/auth/login",
                json={"username": "sec.lockout.target", "password": "WrongPassword!99"},
            )
            assert res.status_code == 401

        blocked = client.post(
            "/api/v1/auth/login",
            json={"username": "sec.lockout.target", "password": "WrongPassword!99"},
        )
        assert blocked.status_code == 429
        assert int(blocked.headers.get("retry-after", "0")) > 0
    finally:
        login_rate_limiter.reset_all()


def test_token_revocation_on_password_change_and_admin_reset(client: TestClient) -> None:
    admin_tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    admin_headers = {"Authorization": f"Bearer {admin_tokens['access_token']}"}

    created = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "username": "sec.rotation.user",
            "email": "sec.rotation@conveyoriq.com",
            "full_name": "Rotation User",
            "password": "InitialPass!123",
            "role": "Design Engineer",
            "is_active": True,
        },
    )
    assert created.status_code == 201, created.text
    user_id = created.json()["id"]

    old_tokens = _login(client, "sec.rotation.user", "InitialPass!123")
    old_access = old_tokens["access_token"]
    old_refresh = old_tokens["refresh_token"]

    rotated = client.post(
        "/api/v1/auth/change-password",
        headers={"Authorization": f"Bearer {old_access}"},
        json={
            "current_password": "InitialPass!123",
            "new_password": "RotatedPass!456",
        },
    )
    assert rotated.status_code == 200, rotated.text
    new_access = rotated.json()["access_token"]

    # Prior access and refresh tokens must be immediately invalidated
    revoked_me = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {old_access}"},
    )
    assert revoked_me.status_code == 401

    revoked_refresh = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": old_refresh},
    )
    assert revoked_refresh.status_code == 401

    # Newly issued access token works
    valid_me = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {new_access}"},
    )
    assert valid_me.status_code == 200

    # Admin password reset also invalidates the current access token
    reset = client.patch(
        f"/api/v1/users/{user_id}",
        headers=admin_headers,
        json={"password": "AdminReset!789"},
    )
    assert reset.status_code == 200
    after_reset = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {new_access}"},
    )
    assert after_reset.status_code == 401

    # Old WebSocket token is rejected
    try:
        with client.websocket_connect(f"/api/v1/ws?token={new_access}") as ws:
            ws.receive_json()
        assert False, "Expected WebSocket rejection for revoked token"
    except WebSocketDisconnect:
        pass


def test_default_secret_detector() -> None:
    assert is_default_secret("dev-only-change-me-in-production-32bytes-min") is True
    assert is_default_secret("short-secret") is True
    assert is_default_secret("A_Very_Strong_Unique_Production_Secret_Key_2026_987654") is False
