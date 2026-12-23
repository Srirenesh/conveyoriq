from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def test_central_settings_and_drafts_stored_in_database(client: TestClient) -> None:
    admin_tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    admin_headers = {"Authorization": f"Bearer {admin_tokens['access_token']}"}

    # 1. Default workspace settings retrieved from DB
    get_res = client.get("/api/v1/settings", headers=admin_headers)
    assert get_res.status_code == 200, get_res.text
    assert get_res.json()["company_name"] == "ConveyorIQ Engineering"
    assert get_res.json()["default_currency"] == "INR"

    # 2. Update workspace settings in DB
    patch_res = client.patch(
        "/api/v1/settings",
        headers=admin_headers,
        json={
            "company_name": "Apex Conveyors Pvt Ltd",
            "default_currency": "USD",
            "measurement_system": "imperial",
            "confirm_before_delete": False,
        },
    )
    assert patch_res.status_code == 200, patch_res.text
    updated = patch_res.json()
    assert updated["company_name"] == "Apex Conveyors Pvt Ltd"
    assert updated["default_currency"] == "USD"
    assert updated["measurement_system"] == "imperial"
    assert updated["confirm_before_delete"] is False

    # 3. Create an engineer account and confirm RBAC + draft isolation
    eng_user = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "username": "db.engineer",
            "email": "db.engineer@conveyoriq.com",
            "full_name": "DB Engineer",
            "password": "StrongPassword!123",
            "role": "Design Engineer",
            "is_active": True,
        },
    )
    assert eng_user.status_code == 201, eng_user.text
    eng_tokens = _login(client, "db.engineer", "StrongPassword!123")
    eng_headers = {"Authorization": f"Bearer {eng_tokens['access_token']}"}

    forbidden_patch = client.patch(
        "/api/v1/settings",
        headers=eng_headers,
        json={"company_name": "Unauthorized Change"},
    )
    assert forbidden_patch.status_code == 403

    # 4. Save, list, update, and delete workspace draft in DB
    put_res = client.put(
        "/api/v1/drafts/enquiry_test_1",
        headers=eng_headers,
        json={
            "entity_type": "enquiry",
            "title": "6m Belt Line Draft",
            "payload": {"length_mm": 6000, "width_mm": 800},
        },
    )
    assert put_res.status_code == 200, put_res.text
    assert put_res.json()["owner_username"] == "db.engineer"

    list_res = client.get("/api/v1/drafts", headers=eng_headers)
    assert list_res.status_code == 200
    assert any(d["id"] == "enquiry_test_1" for d in list_res.json())

    del_res = client.delete("/api/v1/drafts/enquiry_test_1", headers=eng_headers)
    assert del_res.status_code == 204
    after_del = client.get("/api/v1/drafts", headers=eng_headers).json()
    assert not any(d["id"] == "enquiry_test_1" for d in after_del)
