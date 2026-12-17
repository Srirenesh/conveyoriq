import hashlib
from pathlib import Path
import re
from uuid import uuid4

from fastapi import HTTPException, UploadFile, status

from app.config import get_settings

ALLOWED_EXTENSIONS = {
    ".step",
    ".stp",
    ".dxf",
    ".dwg",
    ".stl",
    ".fcstd",
    ".pdf",
    ".xlsx",
    ".xls",
    ".csv",
    ".doc",
    ".docx",
    ".png",
    ".jpg",
    ".jpeg",
    ".txt",
}
MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB


def _safe_filename(raw_name: str) -> str:
    base = Path(raw_name).name
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "_", base)
    return cleaned or "attachment.bin"


def save_uploaded_file(
    upload: UploadFile,
    *,
    entity_type: str,
    entity_id: str,
) -> tuple[str, str, int, str]:
    settings = get_settings()
    root = Path(settings.central_storage_dir).resolve()
    safe_name = _safe_filename(upload.filename or "attachment.bin")
    ext = Path(safe_name).suffix.lower()

    if ext and ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported attachment file extension '{ext}'.",
        )

    content = upload.file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Attachment exceeds 50 MB limit.",
        )

    sha256_hex = hashlib.sha256(content).hexdigest()
    rel_dir = Path("attachments") / entity_type / entity_id
    target_dir = (root / rel_dir).resolve()
    if root not in target_dir.parents and target_dir != root:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid storage path.")

    target_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uuid4().hex}_{safe_name}"
    target_path = target_dir / stored_name
    target_path.write_bytes(content)

    rel_path = (rel_dir / stored_name).as_posix()
    return safe_name, rel_path, len(content), sha256_hex


def resolve_stored_file(storage_relpath: str) -> Path:
    root = Path(get_settings().central_storage_dir).resolve()
    candidate = (root / storage_relpath).resolve()
    if root not in candidate.parents:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid file path.")
    if not candidate.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file not found.")
    return candidate
