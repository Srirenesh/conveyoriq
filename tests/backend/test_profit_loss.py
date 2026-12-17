from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def test_profit_and_loss_report_tracks_cost_revenue_and_margins(client: TestClient) -> None:
    tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    cust = client.post(
        "/api/v1/customers",
        headers=headers,
        json={"company_name": "P&L Test Corp", "contact_person": "S. Iyer"},
    ).json()

    proj = client.post(
        "/api/v1/projects",
        headers=headers,
        json={
            "customer_id": cust["id"],
            "name": "P&L Conveyor Project",
            "initial_configurations": [
                {
                    "conveyor_type_code": "belt",
                    "name": "Belt P&L",
                    "tag_number": "PL-01",
                    "quantity": 1,
                    "specifications": {
                        "dimensions": {"length_mm": 5000, "width_mm": 600, "height_mm": 900},
                        "capacity_requirements": {"load_per_meter_kg": 100},
                    },
                }
            ],
        },
    ).json()
    proj_id = proj["id"]

    # 1. Estimate without quotation -> appears in 'all' as loss/unquoted, absent from 'realized'
    est = client.post(
        "/api/v1/costing/estimates",
        headers=headers,
        json={
            "project_id": proj_id,
            "raw_material_kg": 200,
            "fabrication_hours": 10,
            "welding_hours": 5,
        },
    )
    assert est.status_code == 201, est.text
    est_id = est.json()["id"]

    pnl_unquoted = client.get("/api/v1/reports/profit-loss?scope=all", headers=headers).json()
    assert len(pnl_unquoted["items"]) == 1
    assert pnl_unquoted["items"][0]["status"] == "unquoted"
    assert pnl_unquoted["items"][0]["net_profit"] < 0
    assert pnl_unquoted["items"][0]["outcome"] == "loss"
    assert client.get("/api/v1/reports/profit-loss?scope=realized", headers=headers).json()["items"] == []

    # 2. Quotation created (draft) -> Profit matches planned margin, still absent from 'realized'
    qt = client.post(
        "/api/v1/quotations",
        headers=headers,
        json={"project_id": proj_id, "cost_estimate_id": est_id},
    ).json()

    pnl_draft = client.get("/api/v1/reports/profit-loss?scope=all", headers=headers).json()
    assert len(pnl_draft["items"]) == 1
    row = pnl_draft["items"][0]
    assert row["revenue_pre_tax"] > row["total_cost"]
    assert row["net_profit"] == round(row["revenue_pre_tax"] - row["total_cost"], 2)
    assert row["outcome"] == "profit"
    assert pnl_draft["summary"]["net_profit"] > 0
    assert pnl_draft["summary"]["profitable_count"] == 1
    assert client.get("/api/v1/reports/profit-loss?scope=realized", headers=headers).json()["items"] == []

    # 3. Approve & issue quotation -> appears in 'realized'
    app_req = client.post(f"/api/v1/quotations/{qt['id']}/request-approval", headers=headers).json()
    assert (
        client.post(
            f"/api/v1/approvals/{app_req['approval_id']}/decide",
            headers=headers,
            json={"decision": "approved"},
        ).status_code
        == 200
    )
    assert client.post(f"/api/v1/quotations/{qt['id']}/issue", headers=headers).status_code == 200

    pnl_realized = client.get("/api/v1/reports/profit-loss?scope=realized", headers=headers).json()
    assert len(pnl_realized["items"]) == 1
    assert pnl_realized["summary"]["total_revenue_pre_tax"] == row["revenue_pre_tax"]
    assert pnl_realized["summary"]["net_profit"] == row["net_profit"]
    assert pnl_realized["summary"]["net_margin_pct"] > 0


def test_materials_master_and_cost_estimate_with_added_materials(client: TestClient) -> None:
    tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    # 1. Create & list material in master table
    mat_res = client.post(
        "/api/v1/materials",
        headers=headers,
        json={"name": "SS 304 Sheet", "grade": "304-2B", "unit": "kg", "unit_cost": 260.0},
    )
    assert mat_res.status_code == 201, mat_res.text
    mat = mat_res.json()
    assert mat["code"].startswith("MAT-")

    mats = client.get("/api/v1/materials", headers=headers).json()
    assert any(m["id"] == mat["id"] for m in mats)

    # 2. Project + Cost estimate with both saved material and custom inline material
    cust = client.post(
        "/api/v1/customers",
        headers=headers,
        json={"company_name": "Mat Cost Corp", "contact_person": "P. Shah"},
    ).json()
    proj = client.post(
        "/api/v1/projects",
        headers=headers,
        json={"customer_id": cust["id"], "name": "Stainless Line"},
    ).json()

    est = client.post(
        "/api/v1/costing/estimates",
        headers=headers,
        json={
            "project_id": proj["id"],
            "raw_material_kg": 0,
            "fabrication_hours": 0,
            "welding_hours": 0,
            "machining_hours": 0,
            "painting_sqm": 0,
            "assembly_hours": 0,
            "labour_hours": 0,
            "engineering_hours": 0,
            "materials": [
                {"material_id": mat["id"], "name": mat["name"], "grade": mat["grade"], "quantity": 50, "unit": "kg", "unit_cost": 0},
                {"name": "PU Belt 600mm", "grade": "2-Ply", "quantity": 10, "unit": "m", "unit_cost": 950.0},
            ],
        },
    )
    assert est.status_code == 201, est.text
    body = est.json()
    # 50 * 260 + 10 * 950 = 13000 + 9500 = 22500
    assert body["raw_material_cost"] == 22500.0
    assert len(body["materials"]) == 2

    saved_list = client.get("/api/v1/costing/estimates", headers=headers).json()
    saved_item = [e for e in saved_list if e["id"] == body["id"]][0]
    assert saved_item["raw_material_cost"] == 22500.0
    assert len(saved_item["materials"]) == 2

    # 3. Delete saved material
    assert client.delete(f"/api/v1/materials/{mat['id']}", headers=headers).status_code == 204

