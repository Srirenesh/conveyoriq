import hashlib
import json
from pathlib import Path
import re
from typing import Any

from fastapi import APIRouter, HTTPException, status
from fastapi.responses import FileResponse

from app.config import get_settings

router = APIRouter(prefix="/updates", tags=["updates"])

_SEMVER_RE = re.compile(r"(\d+)\.(\d+)\.(\d+)")
_DEFAULT_NOTES = [
    "In-app update notifications with SHA-256 verified APK download and native Android installer launch.",
    "Manual Check for Updates card in Settings for mobile and desktop clients.",
]


def _parse_semver(value: str) -> tuple[int, int, int]:
    match = _SEMVER_RE.search(value or "")
    if not match:
        return (0, 0, 0)
    return (int(match.group(1)), int(match.group(2)), int(match.group(3)))


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _resolve_release_file(root: Path, filename: str) -> Path:
    if not filename or "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid release filename.")
    candidate = (root / filename).resolve()
    if root not in candidate.parents:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid release file path.")
    if not candidate.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Release artifact not found.")
    return candidate


def _read_manifest(root: Path) -> dict[str, Any]:
    manifest_path = root / "latest.json"
    if manifest_path.is_file():
        try:
            data = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
            if isinstance(data, dict):
                return data
        except (OSError, json.JSONDecodeError):
            pass
    return {}


def _find_latest_artifact(root: Path, pattern: str) -> Path | None:
    if not root.is_dir():
        return None
    matches = [p for p in root.glob(pattern) if p.is_file()]
    if not matches:
        return None
    matches.sort(key=lambda p: (_parse_semver(p.name), p.stat().st_mtime), reverse=True)
    return matches[0]


def _artifact_info(
    root: Path,
    file_path: Path | None,
    download_path: str,
    cached_sha256: str | None = None,
) -> dict[str, Any]:
    if file_path is None or not file_path.is_file():
        return {
            "available": False,
            "filename": None,
            "size_bytes": 0,
            "sha256": None,
            "download_path": download_path,
        }
    size_bytes = file_path.stat().st_size
    sha256 = (
        cached_sha256.strip().lower()
        if cached_sha256 and len(cached_sha256.strip()) == 64
        else _sha256_file(file_path)
    )
    return {
        "available": True,
        "filename": file_path.name,
        "size_bytes": size_bytes,
        "sha256": sha256,
        "download_path": download_path,
    }


def _build_latest_payload() -> dict[str, Any]:
    settings = get_settings()
    root = Path(settings.releases_dir).resolve()
    manifest = _read_manifest(root)

    apk_path: Path | None = None
    manifest_apk = manifest.get("apk_file")
    if isinstance(manifest_apk, str) and manifest_apk:
        candidate = root / Path(manifest_apk).name
        if candidate.is_file():
            apk_path = candidate
    if apk_path is None:
        apk_path = _find_latest_artifact(root, "ConveyorIQ-mobile-*.apk") or _find_latest_artifact(
            root, "ConveyorIQ-mobile.apk"
        )

    exe_path: Path | None = None
    manifest_exe = manifest.get("windows_file")
    if isinstance(manifest_exe, str) and manifest_exe:
        candidate = root / Path(manifest_exe).name
        if candidate.is_file():
            exe_path = candidate
    if exe_path is None:
        exe_path = _find_latest_artifact(root, "ConveyorIQ Setup *.exe")

    version = str(manifest.get("version") or "").strip()
    if not version:
        candidates = [settings.app_version]
        if apk_path and _parse_semver(apk_path.name) != (0, 0, 0):
            candidates.append(".".join(str(n) for n in _parse_semver(apk_path.name)))
        if exe_path and _parse_semver(exe_path.name) != (0, 0, 0):
            candidates.append(".".join(str(n) for n in _parse_semver(exe_path.name)))
        version = max(candidates, key=_parse_semver)

    raw_notes = manifest.get("release_notes")
    release_notes = (
        [str(item).strip() for item in raw_notes if str(item).strip()]
        if isinstance(raw_notes, list)
        else _DEFAULT_NOTES
    )

    cached_apk_sha = manifest.get("apk_sha256") if isinstance(manifest.get("apk_sha256"), str) else None
    cached_exe_sha = (
        manifest.get("windows_sha256") if isinstance(manifest.get("windows_sha256"), str) else None
    )

    return {
        "version": version,
        "version_code": int(manifest.get("version_code") or 0),
        "released_at": manifest.get("released_at"),
        "release_notes": release_notes,
        "android": _artifact_info(root, apk_path, "/api/v1/updates/android/download", cached_apk_sha),
        "windows": _artifact_info(root, exe_path, "/api/v1/updates/windows/download", cached_exe_sha),
    }


@router.get("/latest")
def get_latest_update() -> dict[str, Any]:
    return _build_latest_payload()


@router.get("/android/download")
def download_latest_android_apk() -> FileResponse:
    root = Path(get_settings().releases_dir).resolve()
    payload = _build_latest_payload()
    android = payload["android"]
    if not android["available"] or not android["filename"]:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No Android APK release is published on the server.",
        )
    file_path = _resolve_release_file(root, android["filename"])
    return FileResponse(
        path=file_path,
        filename=file_path.name,
        media_type="application/vnd.android.package-archive",
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
            "X-Update-Version": str(payload["version"]),
            "X-SHA256": str(android["sha256"] or ""),
        },
    )


@router.get("/windows/download")
def download_latest_windows_installer() -> FileResponse:
    root = Path(get_settings().releases_dir).resolve()
    payload = _build_latest_payload()
    windows = payload["windows"]
    if not windows["available"] or not windows["filename"]:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No Windows installer release is published on the server.",
        )
    file_path = _resolve_release_file(root, windows["filename"])
    return FileResponse(
        path=file_path,
        filename=file_path.name,
        media_type="application/octet-stream",
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
            "X-Update-Version": str(payload["version"]),
            "X-SHA256": str(windows["sha256"] or ""),
        },
    )
