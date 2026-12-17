from fastapi.testclient import TestClient


def _login(client: TestClient, username: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def test_customer_enquiry_project_multi_conveyor_and_revisions(client: TestClient) -> None:
    admin_tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    headers = {"Authorization": f"Bearer {admin_tokens['access_token']}"}

    # 1. Create Customer
    cust_res = client.post(
        "/api/v1/customers",
        headers=headers,
        json={
            "company_name": "Apex Packaging Systems",
            "contact_person": "Vikram Mehta",
            "email": "vikram@apexpack.com",
            "industry": "Packaging",
        },
    )
    assert cust_res.status_code == 201, cust_res.text
    cust = cust_res.json()
    assert cust["code"] == "CUST-0001"

    # Optimistic conflict on customer update
    ok_patch = client.patch(
        f"/api/v1/customers/{cust['id']}",
        headers=headers,
        json={"phone": "+91 9800011122", "version": 1},
    )
    assert ok_patch.status_code == 200
    assert ok_patch.json()["version"] == 2

    stale_patch = client.patch(
        f"/api/v1/customers/{cust['id']}",
        headers=headers,
        json={"phone": "+91 9999999999", "version": 1},
    )
    assert stale_patch.status_code == 409

    # 2. Create Enquiry with structured specs
    enq_res = client.post(
        "/api/v1/enquiries",
        headers=headers,
        json={
            "customer_id": cust["id"],
            "title": "5m Belt Conveyor Line",
            "conveyor_type_code": "belt",
            "priority": "high",
            "status": "submitted",
            "specifications": {
                "dimensions": {"length_mm": 5000, "width_mm": 600, "height_mm": 900},
                "capacity_requirements": {"load_per_meter_kg": 100},
                "speed": {"speed_m_per_min": 20},
            },
        },
    )
    assert enq_res.status_code == 201, enq_res.text
    enq = enq_res.json()
    assert enq["enquiry_number"].startswith("ENQ-")

    # 3. Upload & download reference CAD attachment; reject .exe
    bad_upload = client.post(
        f"/api/v1/attachments/enquiry/{enq['id']}",
        headers=headers,
        data={"category": "reference_cad"},
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
    )
    assert bad_upload.status_code == 400

    step_bytes = b"ISO-10303-21;\nHEADER;\nENDSEC;\n"
    good_upload = client.post(
        f"/api/v1/attachments/enquiry/{enq['id']}",
        headers=headers,
        data={"category": "reference_cad"},
        files={"file": ("layout_ref.step", step_bytes, "application/step")},
    )
    assert good_upload.status_code == 201, good_upload.text
    att_id = good_upload.json()["id"]

    dl_res = client.get(f"/api/v1/attachments/file/{att_id}/download", headers=headers)
    assert dl_res.status_code == 200
    assert dl_res.content == step_bytes

    # 4. Convert Enquiry -> Project
    conv_res = client.post(
        f"/api/v1/enquiries/{enq['id']}/convert-to-project",
        headers=headers,
    )
    assert conv_res.status_code == 201, conv_res.text
    project = conv_res.json()
    assert project["project_code"].startswith("PRJ-")
    assert len(project["configurations"]) == 1
    assert project["revision_number"] == 1

    # Duplicate conversion returns 409
    dup_conv = client.post(
        f"/api/v1/enquiries/{enq['id']}/convert-to-project",
        headers=headers,
    )
    assert dup_conv.status_code == 409

    # 5. Add a second conveyor configuration (Roller Conveyor) to the same project
    add_cfg = client.post(
        f"/api/v1/projects/{project['id']}/configurations",
        headers=headers,
        json={
            "conveyor_type_code": "roller",
            "name": "Outfeed Accumulation Roller",
            "tag_number": "CONV-02",
            "quantity": 2,
            "specifications": {
                "dimensions": {"length_mm": 4000, "width_mm": 600, "height_mm": 900, "roller_pitch_mm": 100}
            },
        },
    )
    assert add_cfg.status_code == 201, add_cfg.text
    cfg2 = add_cfg.json()

    # Stale update on configuration returns 409
    cfg_patch_ok = client.patch(
        f"/api/v1/projects/{project['id']}/configurations/{cfg2['id']}",
        headers=headers,
        json={"quantity": 3, "version": 1},
    )
    assert cfg_patch_ok.status_code == 200
    assert cfg_patch_ok.json()["quantity"] == 3
    assert cfg_patch_ok.json()["version"] == 2

    cfg_patch_stale = client.patch(
        f"/api/v1/projects/{project['id']}/configurations/{cfg2['id']}",
        headers=headers,
        json={"quantity": 4, "version": 1},
    )
    assert cfg_patch_stale.status_code == 409

    # 6. Create Revision R2
    rev_res = client.post(
        f"/api/v1/projects/{project['id']}/revisions",
        headers=headers,
        json={"change_summary": "Added outfeed roller conveyor CONV-02 qty 3"},
    )
    assert rev_res.status_code == 201, rev_res.text
    assert rev_res.json()["revision_number"] == 2

    revs_list = client.get(f"/api/v1/projects/{project['id']}/revisions", headers=headers)
    assert revs_list.status_code == 200
    assert [r["revision_number"] for r in revs_list.json()] == [2, 1]


def test_rbac_blocks_inventory_manager_from_project_creation(client: TestClient) -> None:
    admin_tokens = _login(client, "admin", "ChangeMe!ConveyorIQ1")
    admin_headers = {"Authorization": f"Bearer {admin_tokens['access_token']}"}

    client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "username": "inv.mgr",
            "email": "inv@conveyoriq.com",
            "full_name": "Inventory Lead",
            "password": "StrongPassword!123",
            "role": "Inventory Manager",
        },
    )

    inv_tokens = _login(client, "inv.mgr", "StrongPassword!123")
    inv_headers = {"Authorization": f"Bearer {inv_tokens['access_token']}"}

    denied = client.post(
        "/api/v1/customers",
        headers=inv_headers,
        json={"company_name": "Blocked Corp", "contact_person": "Test"},
    )
    assert denied.status_code == 403
