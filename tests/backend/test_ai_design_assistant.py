import json
from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def test_ai_design_assistant_interpret_and_create_project(client: TestClient, monkeypatch) -> None:
    tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    from ai.ollama_client import OllamaClient

    def fake_chat_json(self, *, system_prompt: str, user_prompt: str, history=None, model_override=None):
        return {
            "model": "qwen3.5:2b",
            "message": {
                "content": json.dumps(
                    {
                        "conveyor_type_code": "belt",
                        "project_title_suggestion": "5m Belt Conveyor (600mm W)",
                        "extracted_specs": {
                            "dimensions": {"length_mm": 5000, "width_mm": 600, "height_mm": 900, "incline_deg": 0},
                            "capacity_requirements": {"load_per_meter_kg": 100},
                            "speed": {"speed_m_per_min": None},
                            "material_details": {"material_name": ""},
                        },
                        "missing_parameters": ["Operating speed (m/min)", "Handled material"],
                        "clarification_questions": [
                            "What belt speed (m/min) is required?",
                            "What material or unit packages will be conveyed?",
                        ],
                        "explanation": "Identified as a flat belt conveyor based on 5 m length, 600 mm width, and 100 kg/m load.",
                    }
                )
            },
        }

    monkeypatch.setattr(OllamaClient, "chat_json", fake_chat_json)

    # 1. Interpret NL requirement
    resp = client.post(
        "/api/v1/ai/interpret-requirements",
        headers=headers,
        json={
            "prompt": "Design a 5-metre belt conveyor, 600 mm width, 900 mm working height, carrying 100 kg per metre."
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["model"] == "qwen3.5:2b"
    assert data["conveyor_type_code"] == "belt"
    assert data["extracted_specs"]["dimensions"]["length_mm"] == 5000.0
    assert data["extracted_specs"]["dimensions"]["width_mm"] == 600.0
    assert data["extracted_specs"]["dimensions"]["height_mm"] == 900.0
    assert data["extracted_specs"]["capacity_requirements"]["load_per_meter_kg"] == 100.0
    assert data["approval_required"] is True
    assert len(data["missing_parameters"]) >= 2
    assert len(data["clarification_questions"]) >= 2
    assert data["engineering_preview"]["engineering"]["selected_motor_kw"] >= 0.37
    assert len(data["recommended_components"]) >= 3

    # 2. Create project from interpreted design and open in CAD Studio preview
    cust = client.post(
        "/api/v1/customers",
        headers=headers,
        json={"company_name": "AI Intake Client", "contact_person": "S. Buyer"},
    ).json()

    created = client.post(
        "/api/v1/ai/create-project-from-design",
        headers=headers,
        json={
            "customer_id": cust["id"],
            "project_name": data["project_title_suggestion"],
            "conveyor_type_code": data["conveyor_type_code"],
            "configuration_name": "Belt Line 1",
            "tag_number": "BELT-AI-01",
            "specifications": data["extracted_specs"],
        },
    )
    assert created.status_code == 201, created.text
    project = created.json()
    assert project["status"] == "active"
    cfg_id = project["configurations"][0]["id"]

    cad_preview = client.get(f"/api/v1/cad/configurations/{cfg_id}/preview", headers=headers)
    assert cad_preview.status_code == 200
    assert cad_preview.json()["measurements"]["inputs"]["length_mm"] == 5000.0
