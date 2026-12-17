"""Deterministic company-approved component configuration suggestions and engineering KB."""

from __future__ import annotations

from typing import Any


def suggest_approved_components(
    conveyor_type_code: str,
    measurements: dict[str, Any],
) -> list[dict[str, str]]:
    """Map deterministic engineering outputs to standard approved component classes."""
    eng = measurements["engineering"]
    geom = measurements["geometry"]
    inp = measurements["inputs"]

    motor_kw = float(eng["selected_motor_kw"])
    pulley_d = float(geom["pulley_diameter_mm"])
    roller_d = float(geom["roller_diameter_mm"])
    frame_d = float(geom["frame_depth_mm"])
    width_mm = float(geom["nominal_width_mm"])

    frame_profile = f"ISMC {int(frame_d)} / Folded 4mm Mild Steel C-Channel"
    if motor_kw <= 1.5:
        drive_unit = f"IEC 80/90 Frame Geared Motor ({motor_kw} kW, Helical Bevel, IP55)"
    elif motor_kw <= 4.0:
        drive_unit = f"IEC 100/112 Frame Geared Motor ({motor_kw} kW, Helical Bevel, IP55)"
    else:
        drive_unit = f"IEC 132+ Heavy Geared Motor ({motor_kw} kW, Foot/Shaft Mounted, IP55)"

    suggestions: list[dict[str, str]] = [
        {
            "subsystem": "Drive Motor & Gearbox",
            "recommended_spec": drive_unit,
            "sizing_basis": f"Required {eng['required_motor_kw']} kW -> {motor_kw} kW standard, {eng['drive_torque_nm']} Nm @ {eng['drive_rpm']} RPM",
        },
        {
            "subsystem": "Structural Frame",
            "recommended_spec": frame_profile,
            "sizing_basis": f"Width {int(width_mm)} mm, {geom['support_count']} stands @ {geom['support_spacing_mm']} mm span",
        },
    ]

    if conveyor_type_code in {"belt", "assembly-line", "custom", "integrated-system"}:
        suggestions.append(
            {
                "subsystem": "Carrying Surface & Pulleys",
                "recommended_spec": f"2-Ply / 3-Ply EP PVC/PU Belt ({int(width_mm)} mm W, {geom['belt_loop_length_mm']} mm loop), Head/Tail Pulleys Ø{int(pulley_d)} mm",
                "sizing_basis": f"Effective belt pull {eng['effective_tension_n']} N",
            }
        )
        suggestions.append(
            {
                "subsystem": "Idler / Return Rollers",
                "recommended_spec": f"Precision ERW Steel Rollers Ø{int(roller_d)} mm x {geom['roller_count']} pcs",
                "sizing_basis": f"Pitch {geom['roller_pitch_mm']} mm across {int(geom['length_mm'])} mm",
            }
        )
    elif conveyor_type_code == "roller":
        suggestions.append(
            {
                "subsystem": "Conveyor Rollers",
                "recommended_spec": f"Zinc-Plated / SS Rollers Ø{int(roller_d)} mm @ {geom['roller_pitch_mm']} mm pitch ({geom['roller_count']} pcs)",
                "sizing_basis": f"Load {inp['load_per_meter_kg']} kg/m across {int(width_mm)} mm width",
            }
        )
    elif conveyor_type_code == "screw":
        suggestions.append(
            {
                "subsystem": "Helical Screw Flight & Trough",
                "recommended_spec": f"Ø{int(geom.get('screw_diameter_mm') or 250)} mm Flighting @ {int(geom.get('screw_pitch_mm') or 200)} mm pitch in U-Trough",
                "sizing_basis": f"Continuous bulk handling, torque {eng['drive_torque_nm']} Nm",
            }
        )
    elif conveyor_type_code == "chain":
        suggestions.append(
            {
                "subsystem": "Chain & Sprockets",
                "recommended_spec": f"{geom.get('chain_strands') or 2}-Strand Heavy Conveyor Chain with Hardened Drive Sprockets",
                "sizing_basis": f"Effective pull {eng['effective_tension_n']} N",
            }
        )
    elif conveyor_type_code == "modular":
        suggestions.append(
            {
                "subsystem": "Modular Plastic Belt & Sprockets",
                "recommended_spec": f"POM / PP Modular Belt ({int(width_mm)} mm W) with UHMW-PE Wear Strips",
                "sizing_basis": f"Loop {geom['belt_loop_length_mm']} mm, speed {inp['speed_m_per_min']} m/min",
            }
        )

    if inp.get("side_guides"):
        suggestions.append(
            {
                "subsystem": "Product Containment",
                "recommended_spec": "Adjustable UHMW-PE / SS Side Guide Rails (Both Sides)",
                "sizing_basis": "Included per requirement (+60 mm overall width allowance)",
            }
        )

    return suggestions
