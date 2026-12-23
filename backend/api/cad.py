import copy
import importlib.util
from pathlib import Path
import sys
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ai.cad_copilot import ask_cad_copilot, build_cad_context_summary
from ai.ollama_client import OllamaClient
from app.config import get_settings
from app.database import get_db
from app.dependencies import get_current_user, require_roles
from engineering.measurements import compute_conveyor_measurements
from models.cad import CadFile, CadRevision, EngineeringCalculation
from models.conveyor_type import ConveyorType
from models.project import DesignConfiguration, Project
from models.user import User
from schemas.cad import (
    CadCopilotRequest,
    CadCopilotResponse,
    CadFileOut,
    CadGenerateRequest,
    CadParameterPatch,
)
from services.audit_service import record_audit_log
from services.storage_service import resolve_stored_file

router = APIRouter(prefix="/cad", tags=["cad"])


def _load_cad_worker_module(module_name: str):
    candidates = [
        Path("/cad-worker") / f"{module_name}.py",
        Path(__file__).resolve().parents[2] / "cad-worker" / f"{module_name}.py",
    ]
    for path in candidates:
        if path.exists():
            spec = importlib.util.spec_from_file_location(f"cad_worker_{module_name}", path)
            if spec and spec.loader:
                mod = importlib.util.module_from_spec(spec)
                sys.modules[spec.name] = mod
                spec.loader.exec_module(mod)
                return mod
    raise RuntimeError(f"cad-worker/{module_name}.py not found.")


def _get_config_and_project(db: Session, config_id: str) -> tuple[DesignConfiguration, Project]:
    cfg = db.get(DesignConfiguration, config_id)
    if cfg is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Design configuration not found.",
        )
    project = db.get(Project, cfg.project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parent project not found.")
    return cfg, project


def _apply_patch_to_specs(
    conveyor_type_code: str,
    specs: dict[str, Any],
    patch: dict[str, Any],
) -> tuple[str, dict[str, Any]]:
    next_type = str(patch.get("conveyor_type_code") or conveyor_type_code)
    next_specs = copy.deepcopy(specs or {})
    dims = next_specs.setdefault("dimensions", {})
    spd = next_specs.setdefault("speed", {})
    cap = next_specs.setdefault("capacity_requirements", {})
    special = next_specs.setdefault("special_requirements", {})

    for dim_key in ("length_mm", "width_mm", "height_mm", "incline_deg"):
        if patch.get(dim_key) is not None:
            dims[dim_key] = float(patch[dim_key])
    if patch.get("speed_m_per_min") is not None:
        spd["speed_m_per_min"] = float(patch["speed_m_per_min"])
    if patch.get("load_per_meter_kg") is not None:
        cap["load_per_meter_kg"] = float(patch["load_per_meter_kg"])
    if patch.get("side_guides") is not None:
        special["side_guides"] = bool(patch["side_guides"])
    if patch.get("safety_guards") is not None:
        special["safety_guards"] = bool(patch["safety_guards"])
    return next_type, next_specs


@router.get("/status")
def cad_studio_status(
    ollama_url: str | None = None,
    model: str | None = None,
    _: User = Depends(get_current_user),
) -> dict[str, Any]:
    settings = get_settings()
    ollama = OllamaClient(base_url=ollama_url, model=model).status()
    freecad_runner = _load_cad_worker_module("freecad_runner")
    fc_exe = freecad_runner.find_freecad_executable(settings.freecad_executable or None)
    return {
        "ollama": ollama,
        "freecad": {
            "available": bool(fc_exe),
            "executable": fc_exe,
        },
    }


@router.get("/configurations/{config_id}/preview")
def get_cad_preview(
    config_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    cfg, project = _get_config_and_project(db, config_id)
    ct_code = cfg.conveyor_type.code if cfg.conveyor_type else "belt"
    measurements = compute_conveyor_measurements(ct_code, cfg.specifications or {})
    generator = _load_cad_worker_module("generator")
    scene = generator.build_cad_scene(
        measurements,
        meta={
            "project_code": project.project_code,
            "project_name": project.name,
            "tag_number": cfg.tag_number or cfg.name,
            "revision_number": project.revision_number,
        },
    )
    files = db.scalars(
        select(CadFile)
        .where(CadFile.configuration_id == cfg.id)
        .order_by(CadFile.created_at.desc())
    ).all()

    return {
        "configuration": {
            "id": cfg.id,
            "project_id": project.id,
            "project_code": project.project_code,
            "project_name": project.name,
            "name": cfg.name,
            "tag_number": cfg.tag_number,
            "conveyor_type_code": ct_code,
            "status": cfg.status,
            "version": cfg.version,
            "revision_number": project.revision_number,
        },
        "measurements": measurements,
        "scene": scene,
        "files": [CadFileOut.model_validate(f).model_dump(mode="json") for f in files],
    }


@router.post("/configurations/{config_id}/calculate")
def run_engineering_calculation(
    config_id: str,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Management")
    ),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    cfg, _ = _get_config_and_project(db, config_id)
    ct_code = cfg.conveyor_type.code if cfg.conveyor_type else "belt"
    measurements = compute_conveyor_measurements(ct_code, cfg.specifications or {})

    calc = EngineeringCalculation(
        configuration_id=cfg.id,
        conveyor_type_code=ct_code,
        validation_status=measurements["validation_status"],
        inputs=measurements["inputs"],
        results=measurements,
        warnings=measurements["warnings"],
        calculated_by_id=actor.id,
        calculated_by_username=actor.username,
    )
    db.add(calc)
    if cfg.status == "draft":
        cfg.status = "calculated"
        cfg.version += 1

    record_audit_log(
        db,
        action="engineering.calculated",
        entity_type="design_configuration",
        entity_id=cfg.id,
        actor=actor,
        details={
            "conveyor_type": ct_code,
            "selected_motor_kw": measurements["engineering"]["selected_motor_kw"],
            "validation_status": measurements["validation_status"],
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {"calculation_id": calc.id, "measurements": measurements}


@router.post("/configurations/{config_id}/apply-parameters")
def apply_cad_parameters(
    config_id: str,
    payload: CadParameterPatch,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Sales Executive", "Management")
    ),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    cfg, project = _get_config_and_project(db, config_id)
    if payload.version != cfg.version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Version conflict: client sent v{payload.version}, server is at v{cfg.version}.",
        )

    ct_code = cfg.conveyor_type.code if cfg.conveyor_type else "belt"
    patch_dict = payload.model_dump(exclude_unset=True, exclude={"version"})
    next_type, next_specs = _apply_patch_to_specs(ct_code, cfg.specifications or {}, patch_dict)

    if next_type != ct_code:
        ct = db.scalar(select(ConveyorType).where(ConveyorType.code == next_type))
        if ct is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown conveyor type '{next_type}'.",
            )
        cfg.conveyor_type_id = ct.id

    cfg.specifications = next_specs
    cfg.version += 1

    record_audit_log(
        db,
        action="cad.parameters_updated",
        entity_type="design_configuration",
        entity_id=cfg.id,
        actor=actor,
        details={"patch": patch_dict, "version": cfg.version},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(cfg)

    return get_cad_preview(config_id=cfg.id, _=actor, db=db)


@router.post("/configurations/{config_id}/generate")
def generate_cad_outputs(
    config_id: str,
    payload: CadGenerateRequest,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Management")
    ),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    cfg, project = _get_config_and_project(db, config_id)
    ct_code = cfg.conveyor_type.code if cfg.conveyor_type else "belt"
    measurements = compute_conveyor_measurements(ct_code, cfg.specifications or {})

    generator = _load_cad_worker_module("generator")
    freecad_runner = _load_cad_worker_module("freecad_runner")

    scene = generator.build_cad_scene(
        measurements,
        meta={
            "project_code": project.project_code,
            "project_name": project.name,
            "tag_number": cfg.tag_number or cfg.name,
            "revision_number": project.revision_number,
        },
    )

    storage_root = Path(settings.central_storage_dir).resolve()
    rel_dir = Path("cad") / cfg.id
    out_dir = storage_root / rel_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    current_rev = (
        db.scalar(
            select(func.max(CadFile.revision_number)).where(CadFile.configuration_id == cfg.id)
        )
        or 0
    ) + 1

    created_files: list[CadFile] = []
    errors: list[dict[str, str]] = []
    safe_tag = (cfg.tag_number or cfg.id[:8]).replace(" ", "_")

    for fmt in payload.formats:
        filename = f"{project.project_code}_{safe_tag}_R{current_rev}_{uuid4().hex[:6]}.{fmt}"
        out_path = out_dir / filename
        try:
            if fmt == "stl":
                result = generator.export_stl(scene, out_path)
            elif fmt == "dxf":
                result = generator.export_dxf(scene, out_path)
            elif fmt == "pdf":
                result = generator.export_pdf(scene, out_path)
            elif fmt == "step":
                result = freecad_runner.export_step_with_freecad(
                    scene,
                    out_path,
                    configured_freecad_path=settings.freecad_executable or None,
                )
            else:
                continue

            cad_file = CadFile(
                configuration_id=cfg.id,
                file_format=fmt,
                filename=filename,
                storage_relpath=(rel_dir / filename).as_posix(),
                size_bytes=int(result["size_bytes"]),
                sha256_hash=str(result["sha256"]),
                engine=str(result["engine"]),
                verified=bool(result["verified"]),
                revision_number=current_rev,
                created_by_id=actor.id,
                created_by_username=actor.username,
            )
            db.add(cad_file)
            db.flush()

            db.add(
                CadRevision(
                    cad_file_id=cad_file.id,
                    configuration_id=cfg.id,
                    revision_number=current_rev,
                    file_format=fmt,
                    sha256_hash=cad_file.sha256_hash,
                    scene_snapshot={"measurements": measurements, "views_2d": scene["views_2d"]},
                    created_by_username=actor.username,
                )
            )
            created_files.append(cad_file)
        except Exception as exc:
            errors.append({"format": fmt, "error": str(exc)})

    if created_files:
        record_audit_log(
            db,
            action="cad.generated",
            entity_type="design_configuration",
            entity_id=cfg.id,
            actor=actor,
            details={
                "revision": current_rev,
                "formats": [f.file_format for f in created_files],
                "errors": errors,
            },
            ip_address=request.client.host if request.client else None,
        )
        db.commit()
    else:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=errors[0]["error"] if errors else "CAD generation failed.",
        )

    return {
        "revision_number": current_rev,
        "generated": [CadFileOut.model_validate(f).model_dump(mode="json") for f in created_files],
        "errors": errors,
    }


@router.get("/files/{file_id}/download")
def download_cad_file(
    file_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    record = db.get(CadFile, file_id)
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="CAD file not found.")
    path = resolve_stored_file(record.storage_relpath)
    return FileResponse(path=path, filename=record.filename, media_type="application/octet-stream")


@router.post("/configurations/{config_id}/upload-step")
def upload_verified_local_step(
    config_id: str,
    request: Request,
    file: UploadFile = File(...),
    actor: User = Depends(require_roles("Administrator", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    import hashlib

    settings = get_settings()
    cfg, project = _get_config_and_project(db, config_id)
    content = file.file.read(50 * 1024 * 1024 + 1)
    if len(content) > 50 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="STEP file exceeds 50 MB limit.",
        )
    if not content or b"ISO-10303-21" not in content[:512]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid STEP artifact: missing ISO-10303-21 header.",
        )

    storage_root = Path(settings.central_storage_dir).resolve()
    rel_dir = Path("cad") / cfg.id
    out_dir = storage_root / rel_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    current_rev = (
        db.scalar(
            select(func.max(CadFile.revision_number)).where(CadFile.configuration_id == cfg.id)
        )
        or 0
    ) + 1
    safe_tag = (cfg.tag_number or cfg.id[:8]).replace(" ", "_")
    filename = f"{project.project_code}_{safe_tag}_R{current_rev}_{uuid4().hex[:6]}.step"
    (out_dir / filename).write_bytes(content)

    sha256_hex = hashlib.sha256(content).hexdigest()
    cad_file = CadFile(
        configuration_id=cfg.id,
        file_format="step",
        filename=filename,
        storage_relpath=(rel_dir / filename).as_posix(),
        size_bytes=len(content),
        sha256_hash=sha256_hex,
        engine="freecad-local-desktop",
        verified=True,
        revision_number=current_rev,
        created_by_id=actor.id,
        created_by_username=actor.username,
    )
    db.add(cad_file)
    db.flush()

    ct_code = cfg.conveyor_type.code if cfg.conveyor_type else "belt"
    measurements = compute_conveyor_measurements(ct_code, cfg.specifications or {})
    db.add(
        CadRevision(
            cad_file_id=cad_file.id,
            configuration_id=cfg.id,
            revision_number=current_rev,
            file_format="step",
            sha256_hash=sha256_hex,
            scene_snapshot={"measurements": measurements},
            created_by_username=actor.username,
        )
    )
    record_audit_log(
        db,
        action="cad.step_uploaded",
        entity_type="design_configuration",
        entity_id=cfg.id,
        actor=actor,
        details={"filename": filename, "sha256": sha256_hex},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(cad_file)
    return {
        "revision_number": current_rev,
        "generated": [CadFileOut.model_validate(cad_file).model_dump(mode="json")],
        "errors": [],
    }


@router.delete("/files/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_cad_file(
    file_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> None:
    record = db.get(CadFile, file_id)
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="CAD file not found.")
    try:
        path = resolve_stored_file(record.storage_relpath)
        path.unlink(missing_ok=True)
    except HTTPException:
        pass

    fname = record.filename
    db.delete(record)
    record_audit_log(
        db,
        action="cad.file_deleted",
        entity_type="cad_file",
        entity_id=file_id,
        actor=actor,
        details={"filename": fname},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()


@router.post("/copilot/chat", response_model=CadCopilotResponse)
def cad_copilot_chat(
    payload: CadCopilotRequest,
    request: Request,
    actor: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CadCopilotResponse:
    settings = get_settings()
    cfg, project = _get_config_and_project(db, payload.configuration_id)
    ct_code = cfg.conveyor_type.code if cfg.conveyor_type else "belt"
    measurements = compute_conveyor_measurements(ct_code, cfg.specifications or {})

    generator = _load_cad_worker_module("generator")
    freecad_runner = _load_cad_worker_module("freecad_runner")
    scene = generator.build_cad_scene(
        measurements,
        meta={
            "project_code": project.project_code,
            "project_name": project.name,
            "tag_number": cfg.tag_number or cfg.name,
            "revision_number": project.revision_number,
        },
    )

    files = db.scalars(
        select(CadFile)
        .where(CadFile.configuration_id == cfg.id)
        .order_by(CadFile.created_at.desc())
        .limit(12)
    ).all()
    files_meta = [
        {
            "id": f.id,
            "format": f.file_format,
            "filename": f.filename,
            "size_bytes": f.size_bytes,
            "revision_number": f.revision_number,
            "verified": f.verified,
        }
        for f in files
    ]
    freecad_available = bool(
        freecad_runner.find_freecad_executable(settings.freecad_executable or None)
    )

    context_json = build_cad_context_summary(
        project_code=project.project_code,
        project_name=project.name,
        config_name=cfg.name,
        tag_number=cfg.tag_number,
        measurements=measurements,
        scene=scene,
        cad_files=files_meta,
        freecad_available=freecad_available,
    )

    try:
        ai_res = ask_cad_copilot(
            prompt=payload.prompt,
            context_json=context_json,
            history=[m.model_dump() for m in payload.history],
            ollama_url=payload.ollama_url,
            model=payload.model,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Ollama local LLM error: {exc}",
        ) from exc

    preview_measurements = None
    if ai_res["parameter_updates"]:
        next_type, next_specs = _apply_patch_to_specs(
            ct_code, cfg.specifications or {}, ai_res["parameter_updates"]
        )
        preview_measurements = compute_conveyor_measurements(next_type, next_specs)

    record_audit_log(
        db,
        action="cad.copilot_query",
        entity_type="design_configuration",
        entity_id=cfg.id,
        actor=actor,
        details={
            "model": ai_res["model"],
            "has_updates": bool(ai_res["parameter_updates"]),
            "active_view": ai_res["active_view"],
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()

    return CadCopilotResponse(
        model=ai_res["model"],
        reply=ai_res["reply"],
        active_view=ai_res["active_view"],
        requested_export=ai_res["requested_export"],
        parameter_updates=ai_res["parameter_updates"],
        preview_measurements=preview_measurements,
        missing_parameters=ai_res["missing_parameters"],
        clarification_questions=ai_res["clarification_questions"],
    )
