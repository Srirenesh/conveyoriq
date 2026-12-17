from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def test_delete_users_customers_enquiries_attachments_and_projects(client: TestClient) -> None:
    admin_tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    admin_headers = {"Authorization": f"Bearer {admin_tokens['access_token']}"}
    admin_id = admin_tokens["user"]["id"]

    # Self-delete stays blocked
    self_del = client.delete(f"/api/v1/users/{admin_id}", headers=admin_headers)
    assert self_del.status_code == 400

    # Create Sales user -> RBAC blocks them from deleting users -> admin deletes them
    sales_res = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "username": "s.exec",
            "email": "s.exec@conveyoriq.com",
            "full_name": "Sales Exec",
            "password": "StrongPassword!123",
            "role": "Sales Executive",
            "is_active": True,
        },
    )
    assert sales_res.status_code == 201, sales_res.text
    sales_id = sales_res.json()["id"]

    sales_tokens = _login(client, "s.exec", "StrongPassword!123")
    sales_headers = {"Authorization": f"Bearer {sales_tokens['access_token']}"}
    assert client.delete(f"/api/v1/users/{admin_id}", headers=sales_headers).status_code == 403

    assert client.delete(f"/api/v1/users/{sales_id}", headers=admin_headers).status_code == 204
    assert client.delete(f"/api/v1/users/{sales_id}", headers=admin_headers).status_code == 404

    # Customer -> Enquiry -> Attachment
    cust = client.post(
        "/api/v1/customers",
        headers=admin_headers,
        json={"company_name": "Delta Automation", "contact_person": "A. Sen"},
    ).json()

    enq = client.post(
        "/api/v1/enquiries",
        headers=admin_headers,
        json={
            "customer_id": cust["id"],
            "title": "Unconverted Roller Line",
            "conveyor_type_code": "roller",
            "priority": "normal",
            "status": "draft",
            "specifications": {"dimensions": {"length_mm": 3000, "width_mm": 500, "height_mm": 800}},
        },
    ).json()

    # Attachment upload & delete
    att = client.post(
        f"/api/v1/attachments/enquiry/{enq['id']}",
        headers=admin_headers,
        data={"category": "reference_cad"},
        files={"file": ("ref.step", b"ISO-10303-21;\n", "application/step")},
    )
    assert att.status_code == 201
    att_id = att.json()["id"]
    assert client.delete(f"/api/v1/attachments/file/{att_id}", headers=admin_headers).status_code == 204
    assert client.get(f"/api/v1/attachments/file/{att_id}/download", headers=admin_headers).status_code == 404

    # Delete unconverted enquiry
    assert client.delete(f"/api/v1/enquiries/{enq['id']}", headers=admin_headers).status_code == 204

    # Create + convert enquiry -> delete converted enquiry succeeds and unlinks project
    enq2 = client.post(
        "/api/v1/enquiries",
        headers=admin_headers,
        json={
            "customer_id": cust["id"],
            "title": "Converted Line",
            "conveyor_type_code": "belt",
            "priority": "high",
            "status": "submitted",
            "specifications": {"dimensions": {"length_mm": 4000, "width_mm": 600, "height_mm": 900}},
        },
    ).json()
    conv = client.post(
        f"/api/v1/enquiries/{enq2['id']}/convert-to-project",
        headers=admin_headers,
        json={"project_name": "Converted Project"},
    )
    assert conv.status_code == 201, conv.text
    proj = conv.json()
    cfg_id = proj["configurations"][0]["id"]

    # Project revision create & delete
    rev = client.post(
        f"/api/v1/projects/{proj['id']}/revisions",
        headers=admin_headers,
        json={"change_summary": "Initial test revision"},
    )
    assert rev.status_code == 201, rev.text
    assert client.delete(f"/api/v1/projects/{proj['id']}/revisions/{rev.json()['id']}", headers=admin_headers).status_code == 204

    assert client.delete(f"/api/v1/enquiries/{enq2['id']}", headers=admin_headers).status_code == 204
    assert client.delete(f"/api/v1/projects/{proj['id']}/configurations/{cfg_id}", headers=admin_headers).status_code == 204
    assert client.delete(f"/api/v1/projects/{proj['id']}", headers=admin_headers).status_code == 204
    assert client.delete(f"/api/v1/customers/{cust['id']}", headers=admin_headers).status_code == 204

    audit = client.get("/api/v1/audit-logs", headers=admin_headers).json()
    actions = {entry["action"] for entry in audit}
    assert {
        "user.deleted",
        "attachment.deleted",
        "enquiry.deleted",
        "project.revision_deleted",
        "configuration.deleted",
        "project.deleted",
        "customer.deleted",
    }.issubset(actions)


def test_delete_allowed_for_linked_approved_issued_and_dispatched_records(client: TestClient) -> None:
    tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    # Customer + Project + Approved Engineering -> allow deleting approved calculation
    cust = client.post(
        "/api/v1/customers",
        headers=headers,
        json={"company_name": "Gamma Logistics", "contact_person": "R. Verma"},
    ).json()
    proj = client.post(
        "/api/v1/projects",
        headers=headers,
        json={
            "customer_id": cust["id"],
            "name": "Gamma Belt Line",
            "initial_configurations": [
                {
                    "conveyor_type_code": "belt",
                    "name": "Belt 1",
                    "tag_number": "B-01",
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

    eng_app = client.post(f"/api/v1/engineering/configurations/{cfg_id}/approve", headers=headers).json()
    calc_id = eng_app["calculation_id"]
    assert client.delete(f"/api/v1/engineering/calculations/{calc_id}", headers=headers).status_code == 204

    # Supplier + Component + PR + Reserve + Stock Tx + Inventory + Component + Supplier all deletable
    sup = client.post("/api/v1/suppliers", headers=headers, json={"name": "Bonfiglioli", "lead_time_days_default": 7}).json()
    comp = client.post(
        "/api/v1/components",
        headers=headers,
        json={
            "part_number": "MTR-DEL-01",
            "description": "Test Motor",
            "category": "purchased",
            "supplier_id": sup["id"],
            "purchase_price": 12000.0,
            "initial_stock": 5,
            "reorder_level": 2,
        },
    ).json()

    pr = client.post(
        "/api/v1/purchase-requisitions",
        headers=headers,
        json={"component_id": comp["id"], "requested_qty": 3},
    ).json()
    inv_item = [x for x in client.get("/api/v1/inventory", headers=headers).json() if x["component_id"] == comp["id"]][0]
    assert inv_item["incoming_qty"] == 3.0

    # Delete PR restores incoming_qty
    assert client.delete(f"/api/v1/purchase-requisitions/{pr['id']}", headers=headers).status_code == 204
    inv_after_pr = [x for x in client.get("/api/v1/inventory", headers=headers).json() if x["component_id"] == comp["id"]][0]
    assert inv_after_pr["incoming_qty"] == 0.0

    # Reserve stock + delete stock transaction + delete supplier/component even while linked
    assert (
        client.post(
            "/api/v1/inventory/transactions",
            headers=headers,
            json={"inventory_id": inv_item["id"], "tx_type": "reserve", "quantity": 1},
        ).status_code
        == 200
    )
    txs = client.get("/api/v1/inventory/transactions", headers=headers).json()
    assert len(txs) >= 1
    assert client.delete(f"/api/v1/inventory/transactions/{txs[0]['id']}", headers=headers).status_code == 204
    assert client.delete(f"/api/v1/suppliers/{sup['id']}", headers=headers).status_code == 204
    assert client.delete(f"/api/v1/inventory/{inv_item['id']}", headers=headers).status_code == 204
    assert client.delete(f"/api/v1/components/{comp['id']}", headers=headers).status_code == 204

    # BOM -> Cost Estimate -> Issued Quotation -> Approval -> Dispatched Production Order all deletable
    bom = client.post(f"/api/v1/bom/configurations/{cfg_id}/generate", headers=headers).json()
    assert client.post(f"/api/v1/bom/{bom['id']}/approve", headers=headers).status_code == 200

    est = client.post(
        "/api/v1/costing/estimates",
        headers=headers,
        json={"project_id": proj_id, "bom_id": bom["id"], "raw_material_kg": 100},
    ).json()
    qt = client.post(
        "/api/v1/quotations",
        headers=headers,
        json={"project_id": proj_id, "cost_estimate_id": est["id"]},
    ).json()

    req_app = client.post(f"/api/v1/quotations/{qt['id']}/request-approval", headers=headers).json()
    assert (
        client.post(
            f"/api/v1/approvals/{req_app['approval_id']}/decide",
            headers=headers,
            json={"decision": "approved"},
        ).status_code
        == 200
    )
    assert client.post(f"/api/v1/quotations/{qt['id']}/issue", headers=headers).status_code == 200

    wo1 = client.post(
        "/api/v1/production/orders",
        headers=headers,
        json={"project_id": proj_id, "quotation_id": qt["id"]},
    ).json()
    assert (
        client.patch(
            f"/api/v1/production/orders/{wo1['id']}",
            headers=headers,
            json={"stage": "dispatched", "progress_pct": 100, "version": 1},
        ).status_code
        == 200
    )

    assert client.delete(f"/api/v1/bom/{bom['id']}", headers=headers).status_code == 204
    assert client.delete(f"/api/v1/costing/estimates/{est['id']}", headers=headers).status_code == 204
    assert client.delete(f"/api/v1/quotations/{qt['id']}", headers=headers).status_code == 204
    assert client.delete(f"/api/v1/production/orders/{wo1['id']}", headers=headers).status_code == 204

    # Customer cascade delete when project/enquiries/cost estimates/quotations exist
    est2 = client.post(
        "/api/v1/costing/estimates",
        headers=headers,
        json={"project_id": proj_id, "raw_material_kg": 50},
    ).json()
    qt_cust = client.post(
        "/api/v1/quotations",
        headers=headers,
        json={"project_id": proj_id, "cost_estimate_id": est2["id"]},
    ).json()
    assert qt_cust["id"]
    assert client.delete(f"/api/v1/customers/{cust['id']}", headers=headers).status_code == 204

    audit = client.get("/api/v1/audit-logs", headers=headers).json()
    actions = {entry["action"] for entry in audit}
    assert {
        "engineering.calculation_deleted",
        "stock_transaction.deleted",
        "purchase_requisition.deleted",
        "supplier.deleted",
        "inventory.deleted",
        "component.deleted",
        "bom.deleted",
        "cost_estimate.deleted",
        "quotation.deleted",
        "production_order.deleted",
        "customer.deleted",
    }.issubset(actions)
