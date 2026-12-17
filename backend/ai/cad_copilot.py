"""CAD Studio AI Copilot powered by Ollama (qwen3.5:2b) with full grounded drawing & measurement access."""

from __future__ import annotations

import json
import re
from typing import Any

from ai.ollama_client import OllamaClient

CAD_COPILOT_SYSTEM_PROMPT = """You are ConveyorIQ CAD Studio Assistant running locally via Ollama (qwen3.5:2b).
You have read-only access to the active conveyor project, configuration, deterministic engineering calculations, 3D assembly parts, 2D orthographic drawings (Top, Front, Side, General Arrangement), and generated CAD files.

STRICT ENGINEERING SAFETY RULES:
1. NEVER invent or override calculated engineering values (motor kW, torque, tension, support count, belt loop length). Always cite the exact values provided in the deterministic measurement context.
2. NEVER approve a design for manufacturing.
3. If the user asks to inspect a drawing, view, or measurement, answer clearly using exact millimeter/kW/Nm values from context.
4. If the user asks to change dimensions, speed, load, conveyor type, or add guards/side guides, place ONLY the requested parameter changes in `parameter_updates` using the allowed keys below. Leave unrequested fields as null.
5. If the user asks to switch views (`3d`, `top`, `front`, `side`, `ga`) or export (`stl`, `dxf`, `pdf`, `step`), set `active_view` or `requested_export`.

Respond ONLY with valid JSON matching this exact schema:
{
  "reply": "Concise, accurate engineering explanation referencing exact measurements/drawings.",
  "active_view": null | "3d" | "top" | "front" | "side" | "ga",
  "requested_export": null | "stl" | "dxf" | "pdf" | "step",
  "parameter_updates": {
    "conveyor_type_code": null | "belt" | "roller" | "screw" | "chain" | "modular" | "assembly-line" | "custom" | "integrated-system",
    "length_mm": null | number,
    "width_mm": null | number,
    "height_mm": null | number,
    "incline_deg": null | number,
    "speed_m_per_min": null | number,
    "load_per_meter_kg": null | number,
    "side_guides": null | boolean,
    "safety_guards": null | boolean
  },
  "missing_parameters": ["list of any missing engineering inputs if applicable"],
  "clarification_questions": ["list of short follow-up questions if user request is ambiguous"]
}"""


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    cleaned = re.sub(r"<think>.*?</think>", "", raw_text, flags=re.DOTALL).strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.DOTALL).strip()
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if match:
            try:
                parsed = json.loads(match.group(0))
                if isinstance(parsed, dict):
                    return parsed
            except json.JSONDecodeError:
                pass
    return {
        "reply": cleaned or "Unable to parse structured response from local model.",
        "active_view": None,
        "requested_export": None,
        "parameter_updates": {},
        "missing_parameters": [],
        "clarification_questions": [],
    }


def build_cad_context_summary(
    *,
    project_code: str,
    project_name: str,
    config_name: str,
    tag_number: str | None,
    measurements: dict[str, Any],
    scene: dict[str, Any],
    cad_files: list[dict[str, Any]],
    freecad_available: bool,
) -> str:
    context = {
        "project": {"code": project_code, "name": project_name},
        "configuration": {"name": config_name, "tag": tag_number},
        "measurements": {
            "conveyor_type_code": measurements["conveyor_type_code"],
            "validation_status": measurements["validation_status"],
            "warnings": measurements["warnings"],
            "inputs": measurements["inputs"],
            "geometry_mm": measurements["geometry"],
            "engineering": measurements["engineering"],
            "formulas": measurements["formulas"],
        },
        "drawing_views": scene["views_2d"],
        "summary_callouts": scene["summary_callouts"],
        "part_count_3d": len(scene["parts_3d"]),
        "cad_files": cad_files,
        "freecad_available": freecad_available,
    }
    return json.dumps(context, indent=2)


def ask_cad_copilot(
    *,
    prompt: str,
    context_json: str,
    history: list[dict[str, str]] | None = None,
    ollama_url: str | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    client = OllamaClient(base_url=ollama_url, model=model)
    user_message = (
        f"CURRENT CAD STUDIO CONTEXT (AUTHORITATIVE SERVER STATE):\n{context_json}\n\n"
        f"ENGINEER REQUEST:\n{prompt}"
    )
    raw = client.chat_json(
        system_prompt=CAD_COPILOT_SYSTEM_PROMPT,
        user_prompt=user_message,
        history=history,
    )
    content = (raw.get("message") or {}).get("content", "")
    parsed = _extract_json_object(content)

    raw_updates = parsed.get("parameter_updates") or {}
    clean_updates: dict[str, Any] = {}
    allowed_keys = {
        "conveyor_type_code",
        "length_mm",
        "width_mm",
        "height_mm",
        "incline_deg",
        "speed_m_per_min",
        "load_per_meter_kg",
        "side_guides",
        "safety_guards",
    }
    if isinstance(raw_updates, dict):
        for key in allowed_keys:
            val = raw_updates.get(key)
            if val is not None:
                clean_updates[key] = val

    active_view = parsed.get("active_view")
    if active_view not in {"3d", "top", "front", "side", "ga"}:
        active_view = None

    requested_export = parsed.get("requested_export")
    if requested_export not in {"stl", "dxf", "pdf", "step"}:
        requested_export = None

    return {
        "model": raw.get("model") or client.model,
        "reply": str(parsed.get("reply") or ""),
        "active_view": active_view,
        "requested_export": requested_export,
        "parameter_updates": clean_updates,
        "missing_parameters": list(parsed.get("missing_parameters") or []),
        "clarification_questions": list(parsed.get("clarification_questions") or []),
    }
