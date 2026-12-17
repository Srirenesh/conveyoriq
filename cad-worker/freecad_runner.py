"""Headless FreeCAD runner for STEP / FCStd export when FreeCADCmd.exe is installed."""

from __future__ import annotations

import glob
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from typing import Any


def find_freecad_executable(configured_path: str | None = None) -> str | None:
    candidates: list[str] = []
    if configured_path:
        candidates.append(configured_path)
    for name in ("FreeCADCmd.exe", "freecadcmd.exe", "FreeCADCmd", "freecadcmd"):
        found = shutil.which(name)
        if found:
            candidates.append(found)

    local_app = os.environ.get("LOCALAPPDATA", "")
    patterns = [
        os.path.join(local_app, "Programs", "FreeCAD*", "bin", "freecadcmd.exe") if local_app else "",
        r"C:\Program Files\FreeCAD*\bin\freecadcmd.exe",
        r"C:\Program Files (x86)\FreeCAD*\bin\freecadcmd.exe",
    ]
    for pattern in patterns:
        if pattern:
            candidates.extend(sorted(glob.glob(pattern), reverse=True))

    for candidate in candidates:
        if candidate and os.path.exists(candidate):
            return candidate
    return None


FREECAD_SCRIPT_TEMPLATE = '''
import json
import sys
import FreeCAD
import Part

spec_path = sys.argv[-2]
out_step = sys.argv[-1]

with open(spec_path, "r", encoding="utf-8") as fh:
    scene = json.load(fh)

doc = FreeCAD.newDocument("ConveyorIQ")
shapes = []
for part in scene.get("parts_3d", []):
    cx, cy, cz = part["center"]
    if part["kind"] == "box":
        dx, dy, dz = part["size"]
        box = Part.makeBox(dx, dz, dy)
        box.translate(FreeCAD.Vector(cx - dx / 2.0, cz - dz / 2.0, cy - dy / 2.0))
        shapes.append(box)
    elif part["kind"] == "cylinder":
        r = float(part["radius"])
        h = float(part["height"])
        axis = part.get("axis", "z")
        if axis == "x":
            cyl = Part.makeCylinder(r, h, FreeCAD.Vector(cx - h / 2.0, cz, cy), FreeCAD.Vector(1, 0, 0))
        elif axis == "y":
            cyl = Part.makeCylinder(r, h, FreeCAD.Vector(cx, cz, cy - h / 2.0), FreeCAD.Vector(0, 0, 1))
        else:
            cyl = Part.makeCylinder(r, h, FreeCAD.Vector(cx, cz - h / 2.0, cy), FreeCAD.Vector(0, 1, 0))
        shapes.append(cyl)

compound = Part.makeCompound(shapes)
obj = doc.addObject("Part::Feature", "ConveyorAssembly")
obj.Shape = compound
Part.export([obj], out_step)
'''


def export_step_with_freecad(
    scene: dict[str, Any],
    output_path: Path,
    configured_freecad_path: str | None = None,
) -> dict[str, Any]:
    exe = find_freecad_executable(configured_freecad_path)
    if not exe:
        raise RuntimeError(
            "FreeCADCmd.exe is not installed on this machine/server; STEP export requires FreeCAD."
        )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        spec_file = tmp / "scene.json"
        script_file = tmp / "build_step.py"
        spec_file.write_text(json.dumps(scene), encoding="utf-8")
        script_file.write_text(FREECAD_SCRIPT_TEMPLATE, encoding="utf-8")

        proc = subprocess.run(
            [exe, str(script_file), str(spec_file), str(output_path)],
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )
        if proc.returncode != 0 or not output_path.exists() or output_path.stat().st_size == 0:
            detail = (proc.stderr.strip() or proc.stdout.strip() or "no output").splitlines()[-1]
            raise RuntimeError(
                f"FreeCAD STEP generation failed (exit {proc.returncode}): {detail}"
            )

    data = output_path.read_bytes()
    return {
        "format": "step",
        "file_path": str(output_path),
        "size_bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "verified": True,
        "engine": f"freecad ({exe})",
    }
