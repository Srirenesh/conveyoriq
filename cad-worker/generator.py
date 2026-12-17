"""Parametric 3D/2D conveyor CAD scene builder and verified STL / DXF / PDF exporters."""

from __future__ import annotations

import hashlib
import math
from pathlib import Path
from typing import Any


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def build_cad_scene(
    measurements: dict[str, Any],
    meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build deterministic 3D assembly parts and 2D orthographic view geometry (all units in mm)."""
    g = measurements["geometry"]
    inp = measurements["inputs"]
    eng = measurements["engineering"]
    conveyor_type = measurements["conveyor_type_code"]

    length = float(g["length_mm"])
    horiz_run = float(g["horizontal_run_mm"])
    width = float(g["nominal_width_mm"])
    overall_width = float(g["overall_width_mm"])
    h_in = float(g["infeed_height_mm"])
    h_out = float(g["discharge_height_mm"])
    frame_depth = float(g["frame_depth_mm"])
    flange = float(g["frame_flange_mm"])
    pulley_d = float(g["pulley_diameter_mm"])
    roller_d = float(g["roller_diameter_mm"])
    roller_count = int(g["roller_count"])
    support_count = int(g["support_count"])
    incline_deg = float(inp["incline_deg"])
    side_guides = bool(inp.get("side_guides"))

    parts_3d: list[dict[str, Any]] = []

    def add_box(
        name: str,
        category: str,
        cx: float,
        cy: float,
        cz: float,
        dx: float,
        dy: float,
        dz: float,
        color: str,
        rot_z_deg: float = 0.0,
    ) -> None:
        parts_3d.append(
            {
                "kind": "box",
                "name": name,
                "category": category,
                "center": [round(cx, 2), round(cy, 2), round(cz, 2)],
                "size": [round(dx, 2), round(dy, 2), round(dz, 2)],
                "rotation_deg": [0.0, 0.0, round(rot_z_deg, 2)],
                "color": color,
            }
        )

    def add_cylinder(
        name: str,
        category: str,
        cx: float,
        cy: float,
        cz: float,
        radius: float,
        height: float,
        color: str,
        axis: str = "z",
    ) -> None:
        parts_3d.append(
            {
                "kind": "cylinder",
                "name": name,
                "category": category,
                "center": [round(cx, 2), round(cy, 2), round(cz, 2)],
                "radius": round(radius, 2),
                "height": round(height, 2),
                "axis": axis,
                "color": color,
            }
        )

    # Coordinate convention (mm): X = along conveyor (0..horiz_run), Y = vertical up (0 = floor), Z = width (-w/2..+w/2)
    mid_x = horiz_run / 2.0
    mid_y = (h_in + h_out) / 2.0 - (frame_depth / 2.0)

    # Side frame channels (Left & Right)
    rail_z = (width / 2.0) + (flange / 2.0)
    add_box("Frame Channel Left", "frame", mid_x, mid_y, -rail_z, length, frame_depth, flange, "#334155", incline_deg)
    add_box("Frame Channel Right", "frame", mid_x, mid_y, rail_z, length, frame_depth, flange, "#334155", incline_deg)

    # Carrying surface (Belt / Modular / Chain / Screw trough)
    if conveyor_type in {"belt", "modular", "assembly-line", "custom", "integrated-system"}:
        belt_y = (h_in + h_out) / 2.0
        add_box("Conveyor Belt Surface", "belt", mid_x, belt_y + 10.0, 0.0, length, 16.0, width, "#1E293B", incline_deg)
    elif conveyor_type == "chain":
        for i in range(int(g.get("chain_strands") or 2)):
            z_pos = -width / 3.0 if i == 0 else (width / 3.0 if i == 1 else 0.0)
            add_box(f"Chain Strand {i+1}", "chain", mid_x, (h_in + h_out) / 2.0 + 10.0, z_pos, length, 24.0, 60.0, "#475569", incline_deg)
    elif conveyor_type == "screw":
        screw_d = float(g.get("screw_diameter_mm") or 250.0)
        add_box("Screw U-Trough", "frame", mid_x, mid_y, 0.0, length, screw_d + 40.0, screw_d + 40.0, "#64748B", incline_deg)
        add_cylinder("Screw Shaft", "screw", mid_x, (h_in + h_out) / 2.0, 0.0, screw_d * 0.18, length, "#94A3B8", axis="x")

    # Head & tail pulleys / end rollers
    add_cylinder("Tail Pulley", "pulley", 0.0, h_in - pulley_d / 2.0, 0.0, pulley_d / 2.0, width + 20.0, "#0F172A", axis="z")
    add_cylinder("Drive Head Pulley", "pulley", horiz_run, h_out - pulley_d / 2.0, 0.0, pulley_d / 2.0, width + 40.0, "#2563EB", axis="z")

    # Intermediate rollers (capped in 3D preview to keep rendering fast while reporting exact roller_count)
    preview_rollers = min(roller_count, 36)
    for idx in range(1, preview_rollers - 1):
        t = idx / max(1, preview_rollers - 1)
        rx = t * horiz_run
        ry = h_in + t * (h_out - h_in) - (roller_d / 2.0)
        add_cylinder(f"Roller {idx}", "roller", rx, ry, 0.0, roller_d / 2.0, width - 10.0, "#94A3B8", axis="z")

    # Support leg stands (from floor Y=0 up to underside of frame)
    for idx in range(support_count):
        t = 0.05 if support_count == 1 else (0.04 + 0.92 * (idx / (support_count - 1)))
        sx = t * horiz_run
        frame_bottom_y = max(100.0, h_in + t * (h_out - h_in) - frame_depth)
        leg_h = frame_bottom_y
        add_box(f"Support Leg L{idx+1}", "support", sx, leg_h / 2.0, -rail_z, 60.0, leg_h, 60.0, "#475569")
        add_box(f"Support Leg R{idx+1}", "support", sx, leg_h / 2.0, rail_z, 60.0, leg_h, 60.0, "#475569")
        add_box(f"Cross Brace {idx+1}", "support", sx, leg_h * 0.35, 0.0, 40.0, 40.0, width + flange, "#64748B")

    # Optional side guides
    if side_guides:
        guide_y = (h_in + h_out) / 2.0 + 75.0
        guide_z = (width / 2.0) + 15.0
        add_box("Side Guide Left", "guide", mid_x, guide_y, -guide_z, length - 40.0, 120.0, 12.0, "#F59E0B", incline_deg)
        add_box("Side Guide Right", "guide", mid_x, guide_y, guide_z, length - 40.0, 120.0, 12.0, "#F59E0B", incline_deg)

    # Drive motor + gearbox assembly mounted on head end (+Z side)
    motor_z = rail_z + 180.0
    add_box("Gearbox Housing", "drive", horiz_run - 40.0, h_out - pulley_d / 2.0, rail_z + 95.0, 180.0, 180.0, 140.0, "#1D4ED8")
    add_cylinder("Drive Motor", "drive", horiz_run - 220.0, h_out - pulley_d / 2.0, motor_z, 95.0, 260.0, "#2563EB", axis="x")

    # 2D Orthographic View Metadata & Dimensions
    views_2d = {
        "top": {
            "label": "TOP VIEW (PLAN)",
            "width_mm": round(horiz_run + 320.0, 1),
            "height_mm": round(overall_width + 360.0, 1),
            "dimensions": [
                {"label": f"L = {length:.0f} mm", "value_mm": length, "axis": "horizontal"},
                {"label": f"HORIZ RUN = {horiz_run:.0f} mm", "value_mm": horiz_run, "axis": "horizontal"},
                {"label": f"BELT / NOMINAL W = {width:.0f} mm", "value_mm": width, "axis": "vertical"},
                {"label": f"OVERALL W = {overall_width:.0f} mm", "value_mm": overall_width, "axis": "vertical"},
            ],
        },
        "front": {
            "label": "FRONT VIEW (ELEVATION)",
            "width_mm": round(horiz_run + 320.0, 1),
            "height_mm": round(max(h_in, h_out) + 250.0, 1),
            "dimensions": [
                {"label": f"INFEED H = {h_in:.0f} mm", "value_mm": h_in, "axis": "vertical"},
                {"label": f"DISCHARGE H = {h_out:.0f} mm", "value_mm": h_out, "axis": "vertical"},
                {"label": f"SUPPORT PITCH = {g['support_spacing_mm']:.0f} mm ({support_count} stands)", "value_mm": g["support_spacing_mm"], "axis": "horizontal"},
                {"label": f"INCLINE = {incline_deg:.1f} deg", "value_mm": incline_deg, "axis": "angle"},
            ],
        },
        "side": {
            "label": "SIDE VIEW (END PROFILE)",
            "width_mm": round(overall_width + 360.0, 1),
            "height_mm": round(max(h_in, h_out) + 250.0, 1),
            "dimensions": [
                {"label": f"OVERALL W = {overall_width:.0f} mm", "value_mm": overall_width, "axis": "horizontal"},
                {"label": f"FRAME DEPTH = {frame_depth:.0f} mm", "value_mm": frame_depth, "axis": "vertical"},
                {"label": f"WORKING H = {h_in:.0f} mm", "value_mm": h_in, "axis": "vertical"},
            ],
        },
    }

    return {
        "meta": meta or {},
        "conveyor_type_code": conveyor_type,
        "measurements": measurements,
        "parts_3d": parts_3d,
        "views_2d": views_2d,
        "summary_callouts": [
            f"Overall Length: {g['overall_length_mm']} mm (Center-to-Center: {length:.0f} mm)",
            f"Nominal Width: {width:.0f} mm (Overall Frame Width: {overall_width:.0f} mm)",
            f"Working Height: {h_in:.0f} mm -> Discharge: {h_out:.0f} mm",
            f"Support Stands: {support_count} @ {g['support_spacing_mm']} mm spacing",
            f"Rollers / Pitch Elements: {roller_count} (Dia {roller_d:.0f} mm, Drive Pulley Dia {pulley_d:.0f} mm)",
            f"Drive Selection: {eng['selected_motor_kw']} kW Motor, {eng['drive_torque_nm']} Nm @ {eng['drive_rpm']} RPM",
        ],
    }


def _box_triangles(cx: float, cy: float, cz: float, dx: float, dy: float, dz: float, rot_z_deg: float) -> list[tuple[tuple[float, float, float], ...]]:
    hx, hy, hz = dx / 2.0, dy / 2.0, dz / 2.0
    local_verts = [
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
    ]
    rad = math.radians(rot_z_deg)
    c, s = math.cos(rad), math.sin(rad)
    verts = []
    for vx, vy, vz in local_verts:
        rx = vx * c - vy * s + cx
        ry = vx * s + vy * c + cy
        verts.append((rx, ry, vz + cz))

    faces = [
        (0, 2, 1), (0, 3, 2),
        (4, 5, 6), (4, 6, 7),
        (0, 1, 5), (0, 5, 4),
        (2, 3, 7), (2, 7, 6),
        (0, 4, 7), (0, 7, 3),
        (1, 2, 6), (1, 6, 5),
    ]
    return [(verts[a], verts[b], verts[c_i]) for a, b, c_i in faces]


def _normal(p1: tuple[float, float, float], p2: tuple[float, float, float], p3: tuple[float, float, float]) -> tuple[float, float, float]:
    ux, uy, uz = p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]
    vx, vy, vz = p3[0] - p1[0], p3[1] - p1[1], p3[2] - p1[2]
    nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
    mag = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
    return (nx / mag, ny / mag, nz / mag)


def export_stl(scene: dict[str, Any], output_path: Path) -> dict[str, Any]:
    """Export verified ASCII STL 3D mesh (all coordinates in mm)."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    lines = ["solid conveyoriq_assembly"]
    facet_count = 0

    for part in scene["parts_3d"]:
        cx, cy, cz = part["center"]
        if part["kind"] == "box":
            dx, dy, dz = part["size"]
            rot = part["rotation_deg"][2]
        else:
            r = float(part["radius"])
            h = float(part["height"])
            axis = part.get("axis", "z")
            dx, dy, dz = (h, 2 * r, 2 * r) if axis == "x" else (2 * r, 2 * r, h)
            rot = 0.0

        for p1, p2, p3 in _box_triangles(cx, cy, cz, dx, dy, dz, rot):
            nx, ny, nz = _normal(p1, p2, p3)
            lines.append(f"  facet normal {nx:.6f} {ny:.6f} {nz:.6f}")
            lines.append("    outer loop")
            lines.append(f"      vertex {p1[0]:.3f} {p1[2]:.3f} {p1[1]:.3f}")
            lines.append(f"      vertex {p2[0]:.3f} {p2[2]:.3f} {p2[1]:.3f}")
            lines.append(f"      vertex {p3[0]:.3f} {p3[2]:.3f} {p3[1]:.3f}")
            lines.append("    endloop")
            lines.append("  endfacet")
            facet_count += 1

    lines.append("endsolid conveyoriq_assembly")
    output_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    size_bytes = output_path.stat().st_size
    if size_bytes == 0 or facet_count == 0:
        raise RuntimeError("STL verification failed: empty mesh output.")

    return {
        "format": "stl",
        "file_path": str(output_path),
        "size_bytes": size_bytes,
        "sha256": _sha256_file(output_path),
        "verified": True,
        "engine": "conveyoriq-parametric-mesh",
        "facet_count": facet_count,
    }


def _dxf_line(layer: str, x1: float, y1: float, x2: float, y2: float) -> list[str]:
    return ["0", "LINE", "8", layer, "10", f"{x1:.2f}", "20", f"{y1:.2f}", "30", "0.0", "11", f"{x2:.2f}", "21", f"{y2:.2f}", "31", "0.0"]


def _dxf_rect(layer: str, x: float, y: float, w: float, h: float) -> list[str]:
    return (
        _dxf_line(layer, x, y, x + w, y)
        + _dxf_line(layer, x + w, y, x + w, y + h)
        + _dxf_line(layer, x + w, y + h, x, y + h)
        + _dxf_line(layer, x, y + h, x, y)
    )


def _dxf_text(layer: str, x: float, y: float, height: float, text: str) -> list[str]:
    return ["0", "TEXT", "8", layer, "10", f"{x:.2f}", "20", f"{y:.2f}", "30", "0.0", "40", f"{height:.2f}", "1", text]


def export_dxf(scene: dict[str, Any], output_path: Path) -> dict[str, Any]:
    """Export verified AutoCAD R12 DXF with Top, Front, and Side orthographic views."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    g = scene["measurements"]["geometry"]
    length = float(g["horizontal_run_mm"])
    width = float(g["nominal_width_mm"])
    overall_w = float(g["overall_width_mm"])
    h_in = float(g["infeed_height_mm"])
    h_out = float(g["discharge_height_mm"])
    frame_d = float(g["frame_depth_mm"])

    entities: list[str] = []

    # 1. FRONT VIEW at origin (0, 0)
    entities += _dxf_line("CENTERLINE", -150, 0, length + 200, 0)
    entities += _dxf_line("FRAME", 0, h_in - frame_d, length, h_out - frame_d)
    entities += _dxf_line("FRAME", 0, h_in, length, h_out)
    entities += _dxf_line("FRAME", 0, h_in - frame_d, 0, h_in)
    entities += _dxf_line("FRAME", length, h_out - frame_d, length, h_out)
    entities += _dxf_rect("COMPONENTS", length - 120, h_out - frame_d - 180, 220, 180)
    entities += _dxf_text("DIMENSIONS", length * 0.35, -160, 75, f"FRONT VIEW: L={length:.0f}mm, H_in={h_in:.0f}mm, H_out={h_out:.0f}mm")

    # 2. TOP VIEW offset above Front View
    top_y = max(h_in, h_out) + 600.0
    entities += _dxf_rect("FRAME", 0, top_y, length, overall_w)
    entities += _dxf_rect("COMPONENTS", 0, top_y + (overall_w - width) / 2.0, length, width)
    entities += _dxf_text("DIMENSIONS", length * 0.35, top_y + overall_w + 80, 75, f"TOP VIEW: NOMINAL W={width:.0f}mm, OVERALL W={overall_w:.0f}mm")

    # 3. SIDE VIEW offset to the right of Front View
    side_x = length + 700.0
    entities += _dxf_rect("FRAME", side_x, 0, overall_w, h_in)
    entities += _dxf_rect("COMPONENTS", side_x + (overall_w - width) / 2.0, h_in - frame_d, width, frame_d)
    entities += _dxf_text("DIMENSIONS", side_x, -160, 75, f"SIDE VIEW: W={overall_w:.0f}mm")

    dxf_content = [
        "0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1009", "0", "ENDSEC",
        "0", "SECTION", "2", "ENTITIES",
        *entities,
        "0", "ENDSEC", "0", "EOF",
    ]
    output_path.write_text("\n".join(dxf_content) + "\n", encoding="utf-8")

    text_check = output_path.read_text(encoding="utf-8")
    size_bytes = output_path.stat().st_size
    if size_bytes == 0 or "EOF" not in text_check:
        raise RuntimeError("DXF verification failed.")

    return {
        "format": "dxf",
        "file_path": str(output_path),
        "size_bytes": size_bytes,
        "sha256": _sha256_file(output_path),
        "verified": True,
        "engine": "conveyoriq-dxf-r12",
    }


def _pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def export_pdf(
    scene: dict[str, Any],
    output_path: Path,
) -> dict[str, Any]:
    """Export verified A3 landscape vector General Arrangement PDF drawing."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    m = scene["measurements"]
    g = m["geometry"]
    eng = m["engineering"]
    meta = scene.get("meta") or {}

    # A3 landscape points: 1190 x 842
    page_w, page_h = 1190.0, 842.0
    cmds: list[str] = []

    # Outer border & title block
    cmds.append("1.2 w 0.1 0.15 0.25 RG")
    cmds.append(f"24 24 {page_w - 48:.1f} {page_h - 48:.1f} re S")
    cmds.append("760 24 406 110 re S")
    cmds.append("760 78 406 0 m 1166 78 l S")

    def draw_text(x: float, y: float, size: float, txt: str, bold: bool = False) -> None:
        font = "/F2" if bold else "/F1"
        cmds.append(f"BT {font} {size:.1f} Tf 0.08 0.12 0.2 rg 1 0 0 1 {x:.1f} {y:.1f} Tm ({_pdf_escape(txt)}) Tj ET")

    draw_text(772, 112, 12, "CONVEYORIQ - GENERAL ARRANGEMENT DRAWING", bold=True)
    draw_text(772, 92, 9, f"Project: {meta.get('project_code', 'DRAFT')} | Tag: {meta.get('tag_number', 'CONV-01')} | Rev: R{meta.get('revision_number', 1)}")
    draw_text(772, 58, 9, f"Family: {m['conveyor_type_code'].upper()} | Scale: NTS | Units: mm")
    draw_text(772, 40, 8, f"Motor: {eng['selected_motor_kw']} kW | Torque: {eng['drive_torque_nm']} Nm | Stands: {g['support_count']}")

    # Scale helper for Top & Front views
    horiz = float(g["horizontal_run_mm"])
    overall_w = float(g["overall_width_mm"])
    h_max = max(float(g["infeed_height_mm"]), float(g["discharge_height_mm"]))
    scale = min(620.0 / max(1000.0, horiz), 210.0 / max(500.0, overall_w, h_max))

    # TOP VIEW (upper left)
    tx0, ty0 = 70.0, 560.0
    tw, th = horiz * scale, overall_w * scale
    cmds.append("0.9 w 0.15 0.25 0.45 RG")
    cmds.append(f"{tx0:.1f} {ty0:.1f} {tw:.1f} {th:.1f} re S")
    draw_text(tx0, ty0 + th + 16, 10, f"TOP VIEW  (L = {g['length_mm']:.0f} mm, Overall W = {overall_w:.0f} mm)", bold=True)

    # FRONT VIEW (lower left)
    fx0, fy0 = 70.0, 210.0
    fh_in = float(g["infeed_height_mm"]) * scale
    fh_out = float(g["discharge_height_mm"]) * scale
    f_depth = float(g["frame_depth_mm"]) * scale
    cmds.append(f"{fx0:.1f} {fy0:.1f} {fx0 + tw:.1f} {fy0:.1f} m S")  # floor line
    cmds.append(f"{fx0:.1f} {fy0 + fh_in:.1f} m {fx0 + tw:.1f} {fy0 + fh_out:.1f} l S")
    cmds.append(f"{fx0:.1f} {fy0 + fh_in - f_depth:.1f} m {fx0 + tw:.1f} {fy0 + fh_out - f_depth:.1f} l S")
    cmds.append(f"{fx0:.1f} {fy0:.1f} m {fx0:.1f} {fy0 + fh_in:.1f} l S")
    cmds.append(f"{fx0 + tw:.1f} {fy0:.1f} m {fx0 + tw:.1f} {fy0 + fh_out:.1f} l S")
    draw_text(fx0, fy0 + max(fh_in, fh_out) + 16, 10, f"FRONT VIEW  (Infeed H = {g['infeed_height_mm']:.0f} mm, Discharge H = {g['discharge_height_mm']:.0f} mm)", bold=True)

    # SIDE VIEW (upper right)
    sx0, sy0 = 800.0, 560.0
    sw = overall_w * scale
    cmds.append(f"{sx0:.1f} {sy0:.1f} {sw:.1f} {fh_in:.1f} re S")
    draw_text(sx0, sy0 + fh_in + 16, 10, f"SIDE VIEW (W = {overall_w:.0f} mm)", bold=True)

    # Engineering Summary Box (middle right)
    draw_text(772, 460, 10, "CALCULATED ENGINEERING & CAD MEASUREMENTS", bold=True)
    for idx, line in enumerate(scene["summary_callouts"]):
        draw_text(772, 435 - idx * 18, 8.5, line)

    stream_bytes = "\n".join(cmds).encode("latin-1", errors="replace")

    objects: list[bytes] = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        f"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 {page_w:.0f} {page_h:.0f}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj\n".encode("ascii"),
        b"4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n",
        f"6 0 obj << /Length {len(stream_bytes)} >> stream\n".encode("ascii") + stream_bytes + b"\nendstream endobj\n",
    ]

    pdf_parts = [b"%PDF-1.4\n"]
    offsets: list[int] = []
    pos = len(pdf_parts[0])
    for obj in objects:
        offsets.append(pos)
        pdf_parts.append(obj)
        pos += len(obj)

    xref_pos = pos
    xref_lines = [f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii")]
    for off in offsets:
        xref_lines.append(f"{off:010d} 00000 n \n".encode("ascii"))
    trailer = f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")

    output_path.write_bytes(b"".join(pdf_parts + xref_lines + [trailer]))

    raw = output_path.read_bytes()
    if not raw.startswith(b"%PDF-1.4") or b"%%EOF" not in raw:
        raise RuntimeError("PDF verification failed.")

    return {
        "format": "pdf",
        "file_path": str(output_path),
        "size_bytes": len(raw),
        "sha256": _sha256_file(output_path),
        "verified": True,
        "engine": "conveyoriq-vector-pdf",
    }
