"""AI Design Assistant powered by Ollama (qwen3.5:2b) with deterministic engineering handoff."""

from __future__ import annotations

import json
import re
from typing import Any

from ai.knowledge_base import suggest_approved_components
from ai.ollama_client import OllamaClient
from engineering.measurements import compute_conveyor_measurements
from schemas.project import TechnicalSpecsSchema

VALID_FAMILIES = {
    "belt",
    "roller",
    "screw",
    "chain",
    "modular",
    "assembly-line",
    "custom",
    "integrated-system",
}

DESIGN_ASSISTANT_SYSTEM_PROMPT = """You are ConveyorIQ AI Design Assistant (Ollama qwen3.5:2b).
Extract customer conveyor requirements into compact JSON. Convert metres to mm (5 m = 5000).
NEVER invent unstated numeric values; omit them or use null. NEVER approve designs.
Allowed conveyor_type_code: belt, roller, screw, chain, modular, assembly-line, custom, integrated-system.

Respond ONLY with JSON:
{
  "conveyor_type_code": "belt",
  "project_title_suggestion": "short title",
  "extracted_specs": {
    "material_details": {"material_name": ""},
    "capacity_requirements": {"load_per_meter_kg": null, "throughput_tph": null},
    "dimensions": {"length_mm": null, "width_mm": null, "height_mm": null, "incline_deg": null},
    "speed": {"speed_m_per_min": null},
    "environmental_requirements": {"environment": "indoor"},
    "special_requirements": {"side_guides": false, "notes": ""}
  },
  "missing_parameters": ["list of missing critical parameters"],
  "clarification_questions": ["short questions for missing parameters"],
  "explanation": "1-2 sentence rationale"
}"""


def _parse_json_safe(raw_text: str) -> dict[str, Any]:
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
    return {}


def _sanitize_specs(raw_specs: dict[str, Any]) -> dict[str, Any]:
    """Validate and normalize extracted specs with TechnicalSpecsSchema without crashing on partial LLM fields."""
    if not isinstance(raw_specs, dict):
        raw_specs = {}
    defaults = TechnicalSpecsSchema().model_dump()
    for section_key, section_defaults in defaults.items():
        incoming = raw_specs.get(section_key)
        if isinstance(incoming, dict):
            for field_key, default_val in section_defaults.items():
                val = incoming.get(field_key)
                if val is not None:
                    section_defaults[field_key] = val
    try:
        validated = TechnicalSpecsSchema.model_validate(defaults)
        return validated.model_dump()
    except Exception:
        return TechnicalSpecsSchema().model_dump()


def _detect_missing_parameters(specs: dict[str, Any]) -> list[str]:
    missing: list[str] = []
    dims = specs.get("dimensions") or {}
    spd = specs.get("speed") or {}
    cap = specs.get("capacity_requirements") or {}
    mat = specs.get("material_details") or {}

    if not dims.get("length_mm"):
        missing.append("Conveyor length (mm)")
    if not dims.get("width_mm"):
        missing.append("Conveyor width (mm)")
    if not dims.get("height_mm"):
        missing.append("Working height (mm)")
    if dims.get("incline_deg") is None:
        missing.append("Incline angle (deg)")
    if not spd.get("speed_m_per_min"):
        missing.append("Operating speed (m/min)")
    if not cap.get("load_per_meter_kg") and not cap.get("throughput_tph"):
        missing.append("Load per metre (kg/m) or throughput (TPH)")
    if not (mat.get("material_name") or "").strip():
        missing.append("Handled material description")
    return missing


def interpret_design_requirements(
    *,
    prompt: str,
    history: list[dict[str, str]] | None = None,
    ollama_url: str | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    client = OllamaClient(base_url=ollama_url, model=model)
    raw = client.chat_json(
        system_prompt=DESIGN_ASSISTANT_SYSTEM_PROMPT,
        user_prompt=f"CUSTOMER / ENGINEER REQUIREMENT:\n{prompt}",
        history=history,
    )
    content = (raw.get("message") or {}).get("content", "")
    parsed = _parse_json_safe(content)

    family = str(parsed.get("conveyor_type_code") or "belt").lower().strip()
    if family not in VALID_FAMILIES:
        family = "belt"

    specs = _sanitize_specs(parsed.get("extracted_specs") or {})
    deterministic_missing = _detect_missing_parameters(specs)
    llm_missing = [str(x) for x in (parsed.get("missing_parameters") or []) if x]
    merged_missing = list(dict.fromkeys(deterministic_missing + llm_missing))

    clarifications = [str(q) for q in (parsed.get("clarification_questions") or []) if q]
    if not clarifications and merged_missing:
        clarifications = [
            f"Please specify {item} so the engineering calculation can be finalized."
            for item in merged_missing[:4]
        ]

    # Always compute deterministic engineering values — never use AI for numbers!
    measurements = compute_conveyor_measurements(family, specs)
    component_suggestions = suggest_approved_components(family, measurements)

    return {
        "model": raw.get("model") or client.model,
        "conveyor_type_code": family,
        "project_title_suggestion": str(
            parsed.get("project_title_suggestion") or f"{family.title()} Conveyor Configuration"
        ),
        "extracted_specs": specs,
        "missing_parameters": merged_missing,
        "clarification_questions": clarifications,
        "explanation": str(
            parsed.get("explanation")
            or f"Interpreted requirements as a {family} conveyor and passed extracted inputs to the deterministic engineering calculation engine."
        ),
        "engineering_preview": measurements,
        "recommended_components": component_suggestions,
        "approval_required": True,
    }
