import json
from pathlib import Path
import subprocess
import sys

from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def test_health_endpoint(client: TestClient) -> None:
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["database"] == "connected"


def test_admin_auth_conveyor_types_and_rbac(client: TestClient) -> None:
    admin_tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    admin_headers = {"Authorization": f"Bearer {admin_tokens['access_token']}"}

    me = client.get("/api/v1/auth/me", headers=admin_headers)
    assert me.status_code == 200
    assert me.json()["role"] == "Administrator"

    conveyor_types = client.get("/api/v1/conveyor-types", headers=admin_headers)
    assert conveyor_types.status_code == 200
    codes = {item["code"] for item in conveyor_types.json()}
    assert codes == {
        "belt",
        "roller",
        "screw",
        "chain",
        "modular",
        "assembly-line",
        "custom",
        "integrated-system",
    }

    roles_res = client.get("/api/v1/roles", headers=admin_headers)
    assert roles_res.status_code == 200
    design_role = [r for r in roles_res.json() if r["name"] == "Design Engineer"][0]
    assert "Belt & Bulk Conveyors" in design_role["specializations"]

    create_eng = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "username": "j.engineer",
            "email": "j.engineer@conveyoriq.com",
            "full_name": "Jane Engineer",
            "password": "StrongPassword!123",
            "role": "Design Engineer",
            "specialization": "Belt & Bulk Conveyors",
            "is_active": True,
        },
    )
    assert create_eng.status_code == 201, create_eng.text
    assert create_eng.json()["specialization"] == "Belt & Bulk Conveyors"
    eng_id = create_eng.json()["id"]

    eng_tokens = _login(client, "j.engineer", "StrongPassword!123")
    eng_headers = {"Authorization": f"Bearer {eng_tokens['access_token']}"}

    forbidden_create = client.post(
        "/api/v1/users",
        headers=eng_headers,
        json={
            "username": "unauthorized",
            "email": "unauth@conveyoriq.com",
            "full_name": "No Access",
            "password": "StrongPassword!123",
            "role": "Sales Executive",
        },
    )
    assert forbidden_create.status_code == 403

    forbidden_audit = client.get("/api/v1/audit-logs", headers=eng_headers)
    assert forbidden_audit.status_code == 403

    patch_res = client.patch(
        f"/api/v1/users/{eng_id}",
        headers=admin_headers,
        json={"full_name": "Jane Lead Engineer", "specialization": "Parametric CAD & Structural"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["full_name"] == "Jane Lead Engineer"
    assert patch_res.json()["specialization"] == "Parametric CAD & Structural"

    audit_res = client.get("/api/v1/audit-logs", headers=admin_headers)
    assert audit_res.status_code == 200
    actions = {entry["action"] for entry in audit_res.json()}
    assert {"auth.login", "user.created", "user.updated"}.issubset(actions)


def test_token_refresh_and_invalid_login_audit(client: TestClient) -> None:
    bad_login = client.post(
        "/api/v1/auth/login",
        json={"username": "admin", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401

    tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    refreshed = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert refreshed.status_code == 200
    assert refreshed.json()["user"]["username"] == "admin"


def test_local_python_worker_ping() -> None:
    worker_script = Path(__file__).resolve().parents[2] / "backend" / "engineering" / "local_worker.py"
    proc = subprocess.run(
        [sys.executable, str(worker_script)],
        input=json.dumps({"command": "ping"}),
        text=True,
        capture_output=True,
        check=True,
    )
    data = json.loads(proc.stdout)
    assert data["ok"] is True
    assert data["service"] == "conveyoriq-local-worker"
    assert "freecad" in data
