import json
from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def _create_project_with_belt_config(client: TestClient, headers: dict) -> tuple[str, str]:
    cust = client.post(
        "/api/v1/customers",
        headers=headers,
        json={"company_name": "CAD Test Industries", "contact_person": "A. Designer"},
    ).json()
    proj = client.post(
        "/api/v1/projects",
        headers=headers,
        json={
            "customer_id": cust["id"],
            "name": "Belt Line CAD Project",
            "initial_configurations": [
                {
                    "conveyor_type_code": "belt",
                    "name": "Main Infeed Belt",
                    "tag_number": "BELT-01",
                    "quantity": 1,
                    "specifications": {
                        "dimensions": {"length_mm": 5000, "width_mm": 600, "height_mm": 900},
                        "capacity_requirements": {"load_per_meter_kg": 100},
                        "speed": {"speed_m_per_min": 20},
                    },
                }
            ],
        },
    ).json()
    return proj["id"], proj["configurations"][0]["id"]


def test_cad_preview_calculate_export_and_parameter_patch(client: TestClient) -> None:
    tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    _, cfg_id = _create_project_with_belt_config(client, headers)

    # 1. Preview returns deterministic measurements, 3D parts, and 2D views
    preview = client.get(f"/api/v1/cad/configurations/{cfg_id}/preview", headers=headers)
    assert preview.status_code == 200, preview.text
    pdata = preview.json()
    assert pdata["measurements"]["inputs"]["length_mm"] == 5000.0
    assert pdata["measurements"]["geometry"]["support_count"] == 3
    assert len(pdata["scene"]["parts_3d"]) > 5
    assert {"top", "front", "side"}.issubset(pdata["scene"]["views_2d"].keys())

    # 2. Save deterministic calculation
    calc = client.post(f"/api/v1/cad/configurations/{cfg_id}/calculate", headers=headers)
    assert calc.status_code == 200, calc.text
    assert calc.json()["measurements"]["engineering"]["selected_motor_kw"] >= 0.37

    # 3. Generate verified STL, DXF, PDF and download them
    gen = client.post(
        f"/api/v1/cad/configurations/{cfg_id}/generate",
        headers=headers,
        json={"formats": ["stl", "dxf", "pdf"]},
    )
    assert gen.status_code == 200, gen.text
    generated = gen.json()["generated"]
    assert {f["file_format"] for f in generated} == {"stl", "dxf", "pdf"}

    for item in generated:
        assert item["verified"] is True
        assert item["size_bytes"] > 0
        dl = client.get(f"/api/v1/cad/files/{item['id']}/download", headers=headers)
        assert dl.status_code == 200
        if item["file_format"] == "stl":
            assert b"solid conveyoriq_assembly" in dl.content
        elif item["file_format"] == "dxf":
            assert b"AC1009" in dl.content
        elif item["file_format"] == "pdf":
            assert dl.content.startswith(b"%PDF-1.4")

    # 4. STEP export uses FreeCAD when installed, or fails honestly if absent
    step_res = client.post(
        f"/api/v1/cad/configurations/{cfg_id}/generate",
        headers=headers,
        json={"formats": ["step"]},
    )
    status_info = client.get("/api/v1/cad/status", headers=headers).json()
    if status_info["freecad"]["available"]:
        assert step_res.status_code == 200, step_res.text
        step_file = step_res.json()["generated"][0]
        assert step_file["file_format"] == "step"
        step_dl = client.get(f"/api/v1/cad/files/{step_file['id']}/download", headers=headers)
        assert step_dl.status_code == 200
        assert b"ISO-10303-21" in step_dl.content
    else:
        assert step_res.status_code == 400
        assert "FreeCADCmd.exe" in step_res.json()["detail"]

    # 5. Apply parameter patch with optimistic locking
    cur_ver = client.get(f"/api/v1/cad/configurations/{cfg_id}/preview", headers=headers).json()["configuration"]["version"]
    patched = client.post(
        f"/api/v1/cad/configurations/{cfg_id}/apply-parameters",
        headers=headers,
        json={"length_mm": 7500, "width_mm": 800, "side_guides": True, "version": cur_ver},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["measurements"]["inputs"]["length_mm"] == 7500.0
    assert patched.json()["measurements"]["geometry"]["overall_width_mm"] == 960.0

    stale = client.post(
        f"/api/v1/cad/configurations/{cfg_id}/apply-parameters",
        headers=headers,
        json={"length_mm": 8000, "version": cur_ver},
    )
    assert stale.status_code == 409


def test_cad_copilot_grounded_context_and_preview(client: TestClient, monkeypatch) -> None:
    tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    _, cfg_id = _create_project_with_belt_config(client, headers)

    captured_prompts: list[str] = []

    def fake_chat_json(self, *, system_prompt: str, user_prompt: str, history=None, model_override=None):
        captured_prompts.append(user_prompt)
        return {
            "model": "qwen3.5:2b",
            "message": {
                "content": json.dumps(
                    {
                        "reply": "Current conveyor is 5000 mm long x 600 mm wide. Switching to front view and previewing 7000 mm length.",
                        "active_view": "front",
                        "requested_export": None,
                        "parameter_updates": {"length_mm": 7000, "width_mm": 800},
                        "missing_parameters": [],
                        "clarification_questions": [],
                    }
                )
            },
        }

    from ai.ollama_client import OllamaClient

    monkeypatch.setattr(OllamaClient, "chat_json", fake_chat_json)

    res = client.post(
        "/api/v1/cad/copilot/chat",
        headers=headers,
        json={
            "configuration_id": cfg_id,
            "prompt": "Switch to front view and resize to 7000 mm long by 800 mm wide",
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["model"] == "qwen3.5:2b"
    assert body["active_view"] == "front"
    assert body["parameter_updates"] == {"length_mm": 7000, "width_mm": 800}
    assert body["preview_measurements"]["inputs"]["length_mm"] == 7000.0
    assert body["preview_measurements"]["geometry"]["support_count"] == 4
    assert "BELT-01" in captured_prompts[0]
    assert "drawing_views" in captured_prompts[0]
