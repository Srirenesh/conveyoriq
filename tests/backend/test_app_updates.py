import hashlib
import json
import os
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import get_settings


def test_updates_latest_and_download_verified(client: TestClient, tmp_path: Path) -> None:
    releases_dir = tmp_path / "releases"
    releases_dir.mkdir(parents=True, exist_ok=True)
    apk_bytes = b"PK\x03\x04fake-conveyoriq-apk-payload"
    apk_sha = hashlib.sha256(apk_bytes).hexdigest()
    (releases_dir / "ConveyorIQ-mobile-0.9.0.apk").write_bytes(apk_bytes)
    (releases_dir / "latest.json").write_text(
        json.dumps(
            {
                "version": "0.9.0",
                "version_code": 9,
                "release_notes": ["Added in-app updater"],
                "apk_file": "ConveyorIQ-mobile-0.9.0.apk",
                "apk_sha256": apk_sha,
            }
        ),
        encoding="utf-8",
    )

    prev = os.environ.get("RELEASES_DIR")
    os.environ["RELEASES_DIR"] = str(releases_dir)
    get_settings.cache_clear()
    try:
        latest = client.get("/api/v1/updates/latest")
        assert latest.status_code == 200, latest.text
        data = latest.json()
        assert data["version"] == "0.9.0"
        assert data["version_code"] == 9
        assert data["android"]["available"] is True
        assert data["android"]["sha256"] == apk_sha
        assert data["android"]["size_bytes"] == len(apk_bytes)
        assert data["release_notes"] == ["Added in-app updater"]

        dl = client.get("/api/v1/updates/android/download")
        assert dl.status_code == 200
        assert dl.content == apk_bytes
        assert dl.headers.get("x-sha256") == apk_sha
        assert dl.headers.get("x-content-type-options") == "nosniff"
    finally:
        if prev is None:
            os.environ.pop("RELEASES_DIR", None)
        else:
            os.environ["RELEASES_DIR"] = prev
        get_settings.cache_clear()
