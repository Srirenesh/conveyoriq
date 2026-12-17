from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def test_end_to_end_engineering_bom_inventory_costing_quotation_production(client: TestClient) -> None:
    tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    # 1. Customer & Project with Belt Conveyor
    cust = client.post(
        "/api/v1/customers",
        headers=headers,
        json={"company_name": "Metro Foods Pvt Ltd", "contact_person": "N. Rao"},
    ).json()
    proj = client.post(
        "/api/v1/projects",
        headers=headers,
        json={
            "customer_id": cust["id"],
            "name": "Packaging Line Conveyor",
            "initial_configurations": [
                {
                    "conveyor_type_code": "belt",
                    "name": "Belt Line A",
                    "tag_number": "BELT-A1",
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
    cfg_id = proj["configurations"][0]["id"]

    # 2. Production release MUST be blocked before Engineering Approval
    blocked_prod = client.post(
        "/api/v1/production/orders",
        headers=headers,
        json={"project_id": proj_id},
    )
    assert blocked_prod.status_code == 400

    # 3. Engineering standards, preview, and approval
    stds = client.get("/api/v1/engineering/standards", headers=headers)
    assert stds.status_code == 200
    assert len(stds.json()["conveyor_families"]) == 8

    eng_app = client.post(f"/api/v1/engineering/configurations/{cfg_id}/approve", headers=headers)
    assert eng_app.status_code == 200, eng_app.text
    assert eng_app.json()["status"] == "approved"

    # 4. Supplier, Component Catalogue, Transactional Inventory & Purchase Requisition
    sup = client.post(
        "/api/v1/suppliers",
        headers=headers,
        json={"name": "Nord Drives India", "lead_time_days_default": 5},
    ).json()
    comp = client.post(
        "/api/v1/components",
        headers=headers,
        json={
            "part_number": "STD-MTR-0P37KW",
            "description": "IEC Geared Drive Motor 0.37 kW",
            "category": "purchased",
            "supplier_id": sup["id"],
            "purchase_price": 18500.0,
            "initial_stock": 4,
            "reorder_level": 2,
        },
    ).json()
    inv_list = client.get("/api/v1/inventory", headers=headers).json()
    inv_id = inv_list[0]["id"]

    rsv_ok = client.post(
        "/api/v1/inventory/transactions",
        headers=headers,
        json={"inventory_id": inv_id, "tx_type": "reserve", "quantity": 1},
    )
    assert rsv_ok.status_code == 200
    assert rsv_ok.json()["available_qty"] == 3.0

    rsv_fail = client.post(
        "/api/v1/inventory/transactions",
        headers=headers,
        json={"inventory_id": inv_id, "tx_type": "reserve", "quantity": 10},
    )
    assert rsv_fail.status_code == 400

    pr = client.post(
        "/api/v1/purchase-requisitions",
        headers=headers,
        json={"component_id": comp["id"], "requested_qty": 5},
    )
    assert pr.status_code == 201

    # 5. BOM Generation, Approval & Excel/PDF Exports
    bom_res = client.post(f"/api/v1/bom/configurations/{cfg_id}/generate", headers=headers)
    assert bom_res.status_code == 201, bom_res.text
    bom = bom_res.json()
    assert bom["total_material_cost"] >= 18500.0

    assert client.post(f"/api/v1/bom/{bom['id']}/approve", headers=headers).status_code == 200
    xlsx = client.get(f"/api/v1/bom/{bom['id']}/export?format=xlsx", headers=headers)
    assert xlsx.status_code == 200
    assert xlsx.content[:2] == b"PK"

    bom_pdf = client.get(f"/api/v1/bom/{bom['id']}/export?format=pdf", headers=headers)
    assert bom_pdf.status_code == 200
    assert bom_pdf.content.startswith(b"%PDF-1.4")

    # 6. Configurable Cost Rates & Cost Estimate
    rate_upd = client.patch(
        "/api/v1/costing/rates/profit_pct",
        headers=headers,
        json={"rate_value": 20.0},
    )
    assert rate_upd.status_code == 200

    est = client.post(
        "/api/v1/costing/estimates",
        headers=headers,
        json={"project_id": proj_id, "bom_id": bom["id"], "raw_material_kg": 200},
    )
    assert est.status_code == 201
    est_id = est.json()["id"]

    # 7. Quotation -> Request Approval -> Approve -> Issue -> PDF
    qt = client.post(
        "/api/v1/quotations",
        headers=headers,
        json={"project_id": proj_id, "cost_estimate_id": est_id},
    ).json()
    # Issuing unapproved quotation must fail
    assert client.post(f"/api/v1/quotations/{qt['id']}/issue", headers=headers).status_code == 400

    req_app = client.post(f"/api/v1/quotations/{qt['id']}/request-approval", headers=headers).json()
    dec = client.post(
        f"/api/v1/approvals/{req_app['approval_id']}/decide",
        headers=headers,
        json={"decision": "approved", "decision_notes": "Margin verified"},
    )
    assert dec.status_code == 200

    issued = client.post(f"/api/v1/quotations/{qt['id']}/issue", headers=headers)
    assert issued.status_code == 200
    assert issued.json()["status"] == "issued"

    qt_pdf = client.get(f"/api/v1/quotations/{qt['id']}/pdf", headers=headers)
    assert qt_pdf.status_code == 200
    assert qt_pdf.content.startswith(b"%PDF-1.4")

    revised = client.post(f"/api/v1/quotations/{qt['id']}/revise", headers=headers)
    assert revised.status_code == 200
    assert revised.json()["revision_number"] == 2
    assert revised.json()["status"] == "draft"

    # 8. Production Order Release & Stage Update + Reports Summary
    wo = client.post(
        "/api/v1/production/orders",
        headers=headers,
        json={"project_id": proj_id, "quotation_id": qt["id"]},
    )
    assert wo.status_code == 201
    wo_id = wo.json()["id"]

    upd_wo = client.patch(
        f"/api/v1/production/orders/{wo_id}",
        headers=headers,
        json={"stage": "cutting_welding", "progress_pct": 38, "version": 1},
    )
    assert upd_wo.status_code == 200
    assert upd_wo.json()["progress_pct"] == 38

    rep = client.get("/api/v1/reports/summary", headers=headers)
    assert rep.status_code == 200
    assert rep.json()["counts"]["production_orders"] == 1
    assert rep.json()["counts"]["quotations"] == 1
