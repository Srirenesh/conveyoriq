"""Deterministic conveyor engineering & CAD parametric measurement engine."""

from __future__ import annotations

import math
from typing import Any


def _num(value: Any, default: float) -> float:
    if value is None:
        return default
    try:
        parsed = float(value)
        return parsed if math.isfinite(parsed) else default
    except (TypeError, ValueError):
        return default


def _int(value: Any, default: int) -> int:
    if value is None:
        return default
    try:
        return max(1, int(round(float(value))))
    except (TypeError, ValueError):
        return default


def compute_conveyor_measurements(
    conveyor_type_code: str,
    specifications: dict[str, Any],
) -> dict[str, Any]:
    """Compute documented, deterministic engineering and CAD geometry measurements."""
    dims = specifications.get("dimensions") or {}
    cap = specifications.get("capacity_requirements") or {}
    mat = specifications.get("material_details") or {}
    spd = specifications.get("speed") or {}
    special = specifications.get("special_requirements") or {}

    length_mm = max(500.0, _num(dims.get("length_mm"), 5000.0))
    width_mm = max(150.0, _num(dims.get("width_mm"), 600.0))
    height_mm = max(250.0, _num(dims.get("height_mm"), 900.0))
    incline_deg = max(-30.0, min(45.0, _num(dims.get("incline_deg"), 0.0)))
    speed_m_per_min = max(1.0, _num(spd.get("speed_m_per_min"), 18.0))
    load_per_meter_kg = max(1.0, _num(cap.get("load_per_meter_kg"), 50.0))

    length_m = length_mm / 1000.0
    width_m = width_mm / 1000.0
    incline_rad = math.radians(incline_deg)
    horizontal_run_mm = length_mm * math.cos(incline_rad)
    elevation_change_mm = length_mm * math.sin(incline_rad)
    discharge_height_mm = height_mm + elevation_change_mm

    # Frame & structural envelope
    frame_depth_mm = 150.0 if load_per_meter_kg <= 120 else 200.0
    frame_flange_mm = 50.0
    overall_width_mm = width_mm + (2.0 * frame_flange_mm) + (60.0 if special.get("side_guides") else 0.0)
    drive_overhang_mm = 260.0
    overall_length_mm = horizontal_run_mm + 220.0

    # Support stands (legs) spaced <= 2500 mm
    max_span_mm = 2200.0 if load_per_meter_kg > 100 else 2500.0
    bay_count = max(1, math.ceil(horizontal_run_mm / max_span_mm))
    support_count = bay_count + 1
    support_spacing_mm = round(horizontal_run_mm / bay_count, 1)

    # Family-specific internal elements
    roller_pitch_mm = _num(dims.get("roller_pitch_mm"), 100.0 if conveyor_type_code == "roller" else 500.0)
    screw_diameter_mm = _num(dims.get("screw_diameter_mm"), 250.0)
    screw_pitch_mm = _num(dims.get("pitch_mm"), 200.0)
    chain_strands = _int(dims.get("strands"), 2)
    stations = _int(dims.get("stations"), 6)

    if conveyor_type_code == "roller":
        roller_count = max(3, math.floor(length_mm / max(50.0, roller_pitch_mm)) + 1)
        roller_diameter_mm = 50.0 if load_per_meter_kg <= 100 else 60.0
        pulley_diameter_mm = roller_diameter_mm
    elif conveyor_type_code == "screw":
        roller_count = max(2, math.floor(length_mm / max(100.0, screw_pitch_mm)))
        roller_diameter_mm = screw_diameter_mm
        pulley_diameter_mm = screw_diameter_mm
    else:
        roller_count = max(2, math.floor(length_mm / 500.0) + 1)
        roller_diameter_mm = 60.0
        pulley_diameter_mm = 160.0 if load_per_meter_kg <= 150 else 219.0

    # Deterministic load, tension, power, torque (CEMA / ISO 5048 baseline)
    g = 9.81
    total_live_load_kg = load_per_meter_kg * length_m
    belt_or_chain_mass_kg = length_m * (width_m * 14.0)
    moving_mass_kg = total_live_load_kg + belt_or_chain_mass_kg

    friction_coeff = {
        "belt": 0.04,
        "roller": 0.03,
        "screw": 0.35,
        "chain": 0.12,
        "modular": 0.08,
        "assembly-line": 0.04,
        "custom": 0.06,
        "integrated-system": 0.05,
    }.get(conveyor_type_code, 0.05)

    horizontal_force_n = moving_mass_kg * g * friction_coeff * math.cos(incline_rad)
    lift_force_n = total_live_load_kg * g * math.sin(incline_rad)
    effective_tension_n = max(50.0, horizontal_force_n + lift_force_n)
    belt_speed_mps = speed_m_per_min / 60.0
    mechanical_power_kw = (effective_tension_n * belt_speed_mps) / 1000.0
    drive_efficiency = 0.82
    required_motor_kw = (mechanical_power_kw / drive_efficiency) * 1.25  # 1.25 service factor

    standard_motors_kw = [0.37, 0.55, 0.75, 1.1, 1.5, 2.2, 3.0, 4.0, 5.5, 7.5, 11.0, 15.0, 22.0]
    selected_motor_kw = next((m for m in standard_motors_kw if m >= required_motor_kw), standard_motors_kw[-1])

    drive_radius_m = (pulley_diameter_mm / 1000.0) / 2.0
    drive_torque_nm = effective_tension_n * drive_radius_m
    drive_rpm = (speed_m_per_min / (math.pi * (pulley_diameter_mm / 1000.0)))

    belt_loop_length_mm = round((2.0 * length_mm) + (math.pi * pulley_diameter_mm), 1)
    throughput_est_tph = round((load_per_meter_kg * speed_m_per_min * 60.0) / 1000.0, 2)

    warnings: list[str] = []
    if discharge_height_mm < 200.0:
        warnings.append("Discharge height is below 200 mm minimum clearance.")
    if incline_deg > 22.0 and conveyor_type_code == "belt":
        warnings.append("Belt incline exceeds 22 deg; cleated belt or chevron profile recommended.")
    if load_per_meter_kg > 250.0:
        warnings.append("Heavy load (>250 kg/m); verify structural channel deflection in FEA/FreeCAD.")
    if not mat.get("material_name"):
        warnings.append("Handled material name is unspecified; default friction coefficient applied.")

    return {
        "conveyor_type_code": conveyor_type_code,
        "validation_status": "warning" if warnings else "valid",
        "warnings": warnings,
        "inputs": {
            "length_mm": round(length_mm, 1),
            "width_mm": round(width_mm, 1),
            "infeed_height_mm": round(height_mm, 1),
            "incline_deg": round(incline_deg, 2),
            "speed_m_per_min": round(speed_m_per_min, 2),
            "load_per_meter_kg": round(load_per_meter_kg, 2),
            "side_guides": bool(special.get("side_guides")),
            "safety_guards": bool(special.get("safety_guards", True)),
        },
        "geometry": {
            "length_mm": round(length_mm, 1),
            "horizontal_run_mm": round(horizontal_run_mm, 1),
            "overall_length_mm": round(overall_length_mm, 1),
            "nominal_width_mm": round(width_mm, 1),
            "overall_width_mm": round(overall_width_mm, 1),
            "infeed_height_mm": round(height_mm, 1),
            "discharge_height_mm": round(discharge_height_mm, 1),
            "elevation_change_mm": round(elevation_change_mm, 1),
            "frame_depth_mm": frame_depth_mm,
            "frame_flange_mm": frame_flange_mm,
            "pulley_diameter_mm": pulley_diameter_mm,
            "roller_diameter_mm": roller_diameter_mm,
            "roller_pitch_mm": round(roller_pitch_mm, 1),
            "roller_count": roller_count,
            "support_count": support_count,
            "support_spacing_mm": support_spacing_mm,
            "belt_loop_length_mm": belt_loop_length_mm,
            "drive_overhang_mm": drive_overhang_mm,
            "screw_diameter_mm": screw_diameter_mm if conveyor_type_code == "screw" else None,
            "screw_pitch_mm": screw_pitch_mm if conveyor_type_code == "screw" else None,
            "chain_strands": chain_strands if conveyor_type_code == "chain" else None,
            "stations": stations if conveyor_type_code == "assembly-line" else None,
        },
        "engineering": {
            "total_live_load_kg": round(total_live_load_kg, 2),
            "moving_mass_kg": round(moving_mass_kg, 2),
            "friction_coefficient": friction_coeff,
            "effective_tension_n": round(effective_tension_n, 2),
            "mechanical_power_kw": round(mechanical_power_kw, 3),
            "required_motor_kw": round(required_motor_kw, 3),
            "selected_motor_kw": selected_motor_kw,
            "drive_torque_nm": round(drive_torque_nm, 2),
            "drive_rpm": round(drive_rpm, 2),
            "estimated_throughput_tph": throughput_est_tph,
        },
        "formulas": {
            "effective_tension": "F_eff = m_moving * g * mu * cos(theta) + m_live * g * sin(theta)",
            "motor_power": "P_motor = ((F_eff * v) / 1000 / eta) * SF (eta=0.82, SF=1.25)",
            "drive_torque": "T_drive = F_eff * (D_pulley / 2)",
            "support_spacing": "N_supports = ceil(L_horiz / max_span) + 1",
        },
        "assumptions": [
            f"Friction factor mu={friction_coeff} for '{conveyor_type_code}' conveyor family.",
            "Drive efficiency eta=0.82, service factor SF=1.25.",
            f"Maximum structural support bay span <= {max_span_mm} mm.",
        ],
        "references": [
            "CEMA Belt Conveyors for Bulk Materials (7th Ed.)",
            "ISO 5048 Continuous mechanical handling equipment",
        ],
    }
