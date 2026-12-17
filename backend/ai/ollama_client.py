"""Ollama HTTP client for local LLM inference (qwen3.5:2b)."""

from __future__ import annotations

from typing import Any
import httpx

from app.config import get_settings


class OllamaClient:
    def __init__(self, base_url: str | None = None, model: str | None = None) -> None:
        settings = get_settings()
        self.base_url = (base_url or settings.ollama_base_url).rstrip("/")
        self.model = model or settings.ollama_model

    def status(self) -> dict[str, Any]:
        try:
            with httpx.Client(timeout=3.0) as client:
                resp = client.get(f"{self.base_url}/api/tags")
                resp.raise_for_status()
                data = resp.json()
            models = [m.get("name", "") for m in data.get("models", [])]
            has_model = any(
                m == self.model or m.split(":")[0] == self.model.split(":")[0] and m == self.model
                for m in models
            )
            return {
                "available": True,
                "base_url": self.base_url,
                "configured_model": self.model,
                "model_installed": has_model,
                "installed_models": models,
            }
        except Exception as exc:
            return {
                "available": False,
                "base_url": self.base_url,
                "configured_model": self.model,
                "model_installed": False,
                "installed_models": [],
                "error": str(exc),
            }

    def chat_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        history: list[dict[str, str]] | None = None,
        model_override: str | None = None,
    ) -> dict[str, Any]:
        target_model = model_override or self.model
        messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
        if history:
            for item in history[-6:]:
                if item.get("role") in {"user", "assistant"} and item.get("content"):
                    messages.append({"role": item["role"], "content": item["content"]})
        messages.append({"role": "user", "content": user_prompt})

        payload: dict[str, Any] = {
            "model": target_model,
            "messages": messages,
            "stream": False,
            "think": False,
            "format": "json",
            "keep_alive": "10m",
            "options": {"temperature": 0.1, "num_ctx": 4096, "num_predict": 512},
        }
        with httpx.Client(timeout=180.0) as client:
            resp = client.post(f"{self.base_url}/api/chat", json=payload)
            resp.raise_for_status()
            return resp.json()
