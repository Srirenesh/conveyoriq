"""Local desktop Python worker for deterministic engineering checks and FreeCAD STEP export."""

from __future__ import annotations

import glob
import importlib.util
import json
import os
from pathlib import Path
import platform
import shutil
import sys
from typing import Any


def detect_freecad(configured_path: str | None = None) -> dict[str, Any]:
    candidates: list[str] = []
    if configured_path:
        candidates.append(configured_path)
    for name in ("FreeCADCmd.exe", "freecadcmd.exe", "FreeCADCmd", "freecadcmd"):
        found = shutil.which(name)
        if found:
            candidates.append(found)

    local_app = os.environ.get("LOCALAPPDATA", "")
    search_patterns = [
        os.path.join(local_app, "Programs", "FreeCAD*", "bin", "freecadcmd.exe") if local_app else "",
        r"C:\Program Files\FreeCAD*\bin\freecadcmd.exe",
        r"C:\Program Files (x86)\FreeCAD*\bin\freecadcmd.exe",
    ]
    for pattern in search_patterns:
        if pattern:
            candidates.extend(sorted(glob.glob(pattern), reverse=True))

    for candidate in candidates:
        if candidate and os.path.exists(candidate):
            return {"available": True, "executable": candidate}
    return {"available": False, "executable": None}


def _load_freecad_runner():
    runner_path = Path(__file__).resolve().parents[2] / "cad-worker" / "freecad_runner.py"
    spec = importlib.util.spec_from_file_location("cad_worker_freecad_runner", runner_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load {runner_path}")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


def handle_request(request: dict[str, Any]) -> dict[str, Any]:
    command = request.get("command")
    configured_fc = request.get("freecad_path") or None
    if command == "ping":
        return {
            "ok": True,
            "service": "conveyoriq-local-worker",
            "python_version": platform.python_version(),
            "platform": platform.platform(),
            "freecad": detect_freecad(configured_fc),
        }
    if command == "export_step":
        scene = request.get("scene")
        output_path = request.get("output_path")
        if not isinstance(scene, dict) or not output_path:
            return {"ok": False, "error": "Missing scene or output_path for STEP export."}
        runner = _load_freecad_runner()
        result = runner.export_step_with_freecad(
            scene,
            Path(output_path),
            configured_freecad_path=configured_fc,
        )
        return {"ok": True, "result": result}
    return {"ok": False, "error": f"Unknown command: {command}"}


def main() -> int:
    raw = sys.stdin.read().strip()
    if not raw:
        print(json.dumps(handle_request({"command": "ping"})))
        return 0
    try:
        req = json.loads(raw)
        resp = handle_request(req)
    except Exception as exc:  # pragma: no cover - defensive boundary
        resp = {"ok": False, "error": str(exc)}
    print(json.dumps(resp))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
