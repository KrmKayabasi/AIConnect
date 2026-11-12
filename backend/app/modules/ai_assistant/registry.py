"""Model registry and modality validation for external AI model providers (R6).

Loads model specifications dynamically from configuration files (e.g., models_config.json)
rather than hard-coding them in Python source.
"""

import json
from dataclasses import asdict, dataclass
from enum import StrEnum
from pathlib import Path
from typing import Any

DEFAULT_CONFIG_PATH = Path(__file__).parent / "models_config.json"


class AIModality(StrEnum):
    """Supported AI inference modalities."""

    TEXT = "text"
    IMAGE = "image"
    VIDEO = "video"


# Alias for convenience
Modality = AIModality


@dataclass(frozen=True, slots=True)
class ModelSpec:
    """Specification of an external AI model."""

    id: str
    name: str
    provider: str
    modality: AIModality
    is_default: bool = False
    description: str = ""

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ModelSpec":
        """Instantiate a ModelSpec from a raw dictionary (e.g. loaded from JSON or YAML)."""
        raw_modality = data.get("modality", "text")
        if isinstance(raw_modality, AIModality):
            modality = raw_modality
        elif isinstance(raw_modality, str):
            modality = AIModality(raw_modality.strip().lower())
        else:
            msg = f"Invalid modality specification: {raw_modality}"
            raise ValueError(msg)

        model_id = str(data.get("id", "")).strip()
        if not model_id:
            msg = "Model 'id' must be a non-empty string"
            raise ValueError(msg)

        return cls(
            id=model_id,
            name=str(data.get("name", model_id)).strip(),
            provider=str(data.get("provider", "openai")).strip().lower(),
            modality=modality,
            is_default=bool(data.get("is_default", False)),
            description=str(data.get("description", "")).strip(),
        )

    def to_dict(self) -> dict[str, Any]:
        """Convert this ModelSpec to a serializable dictionary."""
        d = asdict(self)
        d["modality"] = self.modality.value
        return d


def resolve_config_path(override_path: str | Path | None = None) -> Path:
    """Resolve active configuration path using override, Settings, or default path."""
    if override_path:
        return Path(override_path)

    try:
        from app.core.config import get_settings

        settings = get_settings()
        cfg_setting = getattr(settings, "AI_MODELS_CONFIG_PATH", "")
        if cfg_setting and str(cfg_setting).strip():
            candidate = Path(str(cfg_setting).strip())
            if candidate.is_absolute() or candidate.exists():
                return candidate
            backend_candidate = Path(__file__).resolve().parents[2] / candidate
            if backend_candidate.exists():
                return backend_candidate
            return candidate
    except Exception:
        pass

    return DEFAULT_CONFIG_PATH


def load_models_from_config(config_path: str | Path | None = None) -> tuple[ModelSpec, ...]:
    """Load model specifications from a JSON or YAML configuration file.

    Supports top-level arrays or dictionaries with a 'models' key.
    """
    path = resolve_config_path(config_path)
    if not path.exists():
        msg = f"Model configuration file not found at: {path}"
        raise FileNotFoundError(msg)

    content = path.read_text(encoding="utf-8")
    suffix = path.suffix.lower()

    raw_items: Any = None
    if suffix in {".yaml", ".yml"}:
        try:
            import yaml  # type: ignore[import-untyped]

            raw_items = yaml.safe_load(content)
        except ImportError:
            try:
                raw_items = json.loads(content)
            except Exception as json_exc:
                msg = (
                    f"Cannot parse YAML file '{path}': PyYAML is not installed. "
                    "Please install PyYAML or provide a valid JSON configuration."
                )
                raise RuntimeError(msg) from json_exc
        except Exception as exc:
            msg = f"Failed to parse YAML configuration at '{path}': {exc}"
            raise ValueError(msg) from exc
    else:
        try:
            raw_items = json.loads(content)
        except Exception as exc:
            msg = f"Failed to parse JSON configuration at '{path}': {exc}"
            raise ValueError(msg) from exc

    if isinstance(raw_items, dict):
        raw_items = raw_items.get("models", [])

    if not isinstance(raw_items, list):
        msg = (
            f"Invalid model configuration structure in {path}: expected list or dict with 'models'"
        )
        raise ValueError(msg)

    specs: list[ModelSpec] = []
    seen_ids: set[str] = set()
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        spec = ModelSpec.from_dict(item)
        if spec.id in seen_ids:
            msg = f"Duplicate model ID in configuration: '{spec.id}'"
            raise ValueError(msg)
        seen_ids.add(spec.id)
        specs.append(spec)

    return tuple(specs)


# Active in-memory registry loaded from config
MODEL_REGISTRY: tuple[ModelSpec, ...] = load_models_from_config()


def get_model_registry() -> tuple[ModelSpec, ...]:
    """Return the active model registry tuple."""
    return MODEL_REGISTRY


def reload_model_registry(config_path: str | Path | None = None) -> tuple[ModelSpec, ...]:
    """Reload the model registry from configuration file."""
    global MODEL_REGISTRY
    MODEL_REGISTRY = load_models_from_config(config_path)
    return MODEL_REGISTRY


class InvalidModelModalityError(ValueError):
    """Raised when an AI model is selected for an incompatible inference modality."""


def find_model(model_identifier: str | None) -> ModelSpec | None:
    """Find a model in the registry by canonical ID, display name, or normalized slug."""
    if not model_identifier or not isinstance(model_identifier, str):
        return None

    clean = model_identifier.strip().lower()
    if not clean:
        return None

    registry = get_model_registry()

    # 1. Exact match on ID or display name
    for spec in registry:
        if spec.id.lower() == clean or spec.name.lower() == clean:
            return spec

    # 2. Normalized matching (ignoring punctuation differences like '-' vs '.' vs ' ')
    clean_normalized = " ".join(clean.replace("-", " ").replace(".", " ").replace("/", " ").split())
    if not clean_normalized:
        return None

    for spec in registry:
        spec_id_norm = " ".join(
            spec.id.lower().replace("-", " ").replace(".", " ").replace("/", " ").split()
        )
        spec_name_norm = " ".join(
            spec.name.lower().replace("-", " ").replace(".", " ").replace("/", " ").split()
        )
        if spec_id_norm == clean_normalized or spec_name_norm == clean_normalized:
            return spec

    # 3. Match without namespace prefix (e.g., 'nemotron-3-ultra-550b-a55b'
    #    -> 'nvidia/nemotron-3-ultra-550b-a55b')
    for spec in registry:
        if "/" in spec.id:
            unprefixed = spec.id.split("/", 1)[1].lower()
            unprefixed_norm = " ".join(unprefixed.replace("-", " ").replace(".", " ").split())
            if unprefixed == clean or unprefixed_norm == clean_normalized:
                return spec

    # 4. Legacy / dated snapshot aliases
    alias_map: dict[str, str] = {
        "gpt-image-2.5-flare": "gpt-image-2.5-flare-2026-09-08",
        "gpt image 2.5 flare": "gpt-image-2.5-flare-2026-09-08",
        "claude-haiku-5.5": "claude-haiku-5-5",
        "haiku 5.5": "claude-haiku-5-5",
        "nano banana 2 lite": "gemini-3.1-flash-lite-image",
        "nano-banana-2-lite": "gemini-3.1-flash-lite-image",
        "gemini omni flash": "gemini-omni-1.2-flash",
        "gemini-omni-flash": "gemini-omni-1.2-flash",
    }
    if clean in alias_map:
        target_id = alias_map[clean]
        for spec in registry:
            if spec.id == target_id:
                return spec

    return None


def validate_model_for_modality(
    model_identifier: str,
    expected_modality: AIModality | str,
) -> ModelSpec:
    """Validate that model_identifier exists and supports expected_modality.

    Raises:
        ValueError: If model is not found in the registry.
        InvalidModelModalityError: If the model's modality does not match expected_modality.
    """
    spec = find_model(model_identifier)
    if spec is None:
        msg = f"Unknown model identifier: '{model_identifier}'"
        raise ValueError(msg)

    modality_val = (
        expected_modality.value
        if isinstance(expected_modality, AIModality)
        else str(expected_modality).strip().lower()
    )

    if spec.modality.value != modality_val:
        msg = (
            f"Model '{spec.name}' ({spec.id}) is configured for modality '{spec.modality.value}', "
            f"which cannot be used for '{modality_val}' inference."
        )
        raise InvalidModelModalityError(msg)

    return spec


def get_models_by_modality(
    modality: AIModality | str | None = None,
    provider: str | None = None,
) -> list[ModelSpec]:
    """Return model specs optionally filtered by modality and provider."""
    target_modality = (
        (modality.value if isinstance(modality, AIModality) else str(modality).strip().lower())
        if modality
        else None
    )
    target_provider = provider.strip().lower() if provider else None

    # Provider normalization: gemini -> google
    if target_provider == "gemini":
        target_provider = "google"

    results: list[ModelSpec] = []
    for spec in get_model_registry():
        if target_modality and spec.modality.value != target_modality:
            continue
        if target_provider and spec.provider != target_provider:
            continue
        results.append(spec)
    return results
