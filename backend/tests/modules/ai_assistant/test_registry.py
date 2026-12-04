"""Tests for AI Assistant model registry, modality validation, and router endpoints (R6).

Verifies strict alignment with configured model catalog and vendor endpoints:
- Anthropic: claude-fable-5-2, claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5
- OpenAI:
    * Text: gpt-6-astra, gpt-6.1-sol, gpt-6.1-terra, gpt-6-luna
    * Image: gpt-image-2.6-flare, gpt-image-2.5-flare-2026-09-08,
             gpt-image-2.5-sunburst-2026-09-08, gpt-image-2.6-sunburst
- Google:
    * Text: gemini-4-carbon, gemini-4-argon, gemini-3.8-flash,
            gemini-3.5-flash-lite, gemini-3.1-pro-preview
    * Image: gemini-nano-banana-2.1, gemini-3.1-flash-image,
             gemini-3.1-flash-lite-image, gemini-3-pro-image
    * Video: gemini-omni-1.2-flash, gemini-omni-1.1-flash
- NVIDIA NIM (OpenAI endpoint compatible):
    * Text: nvidia/nemotron-3.5-super-vl-120b-a12b, nvidia/nemotron-3-ultra-550b-a55b,
            z-ai/glm-5.3-flash, deepseek-ai/deepseek-v4.1-flash, openai/gpt-oss-20b
"""

import json
import uuid
from pathlib import Path
from typing import Final

import pytest
from fastapi import status
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.modules.account import get_current_user
from app.modules.account.schemas import UserResponse
from app.modules.ai_assistant.registry import (
    AIModality,
    InvalidModelModalityError,
    find_model,
    get_model_registry,
    get_models_by_modality,
    load_models_from_config,
    reload_model_registry,
    validate_model_for_modality,
)
from app.modules.ai_assistant.service import (
    get_selectable_models,
    validate_model_selection,
)

# Canonical benchmark of official API identifiers expected from vendor documentation & config
OFFICIAL_MODEL_SPECS: Final[dict[str, dict[str, object]]] = {
    # Anthropic
    "claude-fable-5-2": {
        "name": "claude fable 5.2",
        "provider": "anthropic",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "claude-opus-5-5": {
        "name": "claude opus 5.5",
        "provider": "anthropic",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "claude-sonnet-5-5": {
        "name": "claude sonnet 5.5",
        "provider": "anthropic",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "claude-haiku-5-5": {
        "name": "claude haiku 5.5",
        "provider": "anthropic",
        "modality": AIModality.TEXT,
        "is_default": True,
    },
    # OpenAI (Text)
    "gpt-6-astra": {
        "name": "gpt 6 astra",
        "provider": "openai",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "gpt-6.1-sol": {
        "name": "gpt 6.1 sol",
        "provider": "openai",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "gpt-6.1-terra": {
        "name": "gpt 6.1 terra",
        "provider": "openai",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "gpt-6-luna": {
        "name": "gpt 6 luna",
        "provider": "openai",
        "modality": AIModality.TEXT,
        "is_default": True,
    },
    # OpenAI (Image)
    "gpt-image-2.6-flare": {
        "name": "gpt image 2.6 flare",
        "provider": "openai",
        "modality": AIModality.IMAGE,
        "is_default": False,
    },
    "gpt-image-2.5-flare-2026-09-08": {
        "name": "gpt image 2.5 flare (2026-09-08)",
        "provider": "openai",
        "modality": AIModality.IMAGE,
        "is_default": True,
    },
    "gpt-image-2.5-sunburst-2026-09-08": {
        "name": "gpt image 2.5 sunburst (2026-09-08)",
        "provider": "openai",
        "modality": AIModality.IMAGE,
        "is_default": False,
    },
    "gpt-image-2.6-sunburst": {
        "name": "gpt image 2.6 sunburst",
        "provider": "openai",
        "modality": AIModality.IMAGE,
        "is_default": False,
    },
    # Google (Text)
    "gemini-4-carbon": {
        "name": "gemini 4 carbon",
        "provider": "google",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "gemini-4-argon": {
        "name": "gemini 4 argon",
        "provider": "google",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "gemini-3.8-flash": {
        "name": "gemini 3.8 flash",
        "provider": "google",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "gemini-3.5-flash-lite": {
        "name": "gemini 3.5 flash lite",
        "provider": "google",
        "modality": AIModality.TEXT,
        "is_default": True,
    },
    "gemini-3.1-pro-preview": {
        "name": "gemini 3.1 pro preview",
        "provider": "google",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    # Google (Image)
    "gemini-nano-banana-2.1": {
        "name": "gemini nano banana 2.1",
        "provider": "google",
        "modality": AIModality.IMAGE,
        "is_default": False,
    },
    "gemini-3.1-flash-image": {
        "name": "gemini 3.1 flash image",
        "provider": "google",
        "modality": AIModality.IMAGE,
        "is_default": False,
    },
    "gemini-3.1-flash-lite-image": {
        "name": "gemini 3.1 flash lite image",
        "provider": "google",
        "modality": AIModality.IMAGE,
        "is_default": True,
    },
    "gemini-3-pro-image": {
        "name": "gemini 3 pro image",
        "provider": "google",
        "modality": AIModality.IMAGE,
        "is_default": False,
    },
    # Google (Video)
    "gemini-omni-1.2-flash": {
        "name": "gemini omni 1.2 flash",
        "provider": "google",
        "modality": AIModality.VIDEO,
        "is_default": True,
    },
    "gemini-omni-1.1-flash": {
        "name": "gemini omni 1.1 flash",
        "provider": "google",
        "modality": AIModality.VIDEO,
        "is_default": False,
    },
    # NVIDIA NIM (Text, OpenAI-compatible)
    "nvidia/nemotron-3.5-super-vl-120b-a12b": {
        "name": "nemotron-3.5-super-vl",
        "provider": "nvidia",
        "modality": AIModality.TEXT,
        "is_default": True,
    },
    "nvidia/nemotron-3-ultra-550b-a55b": {
        "name": "nemotron-3-ultra-550b",
        "provider": "nvidia",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "z-ai/glm-5.3-flash": {
        "name": "glm-5.3-flash",
        "provider": "nvidia",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "deepseek-ai/deepseek-v4.1-flash": {
        "name": "deepseek-v4.1-flash",
        "provider": "nvidia",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
    "openai/gpt-oss-20b": {
        "name": "gpt-oss-20b",
        "provider": "nvidia",
        "modality": AIModality.TEXT,
        "is_default": False,
    },
}


@pytest.fixture
def client() -> TestClient:
    """Registry/router tests use a member; real bearer checks live in Account tests."""
    application = create_app()
    application.dependency_overrides[get_current_user] = lambda: UserResponse(
        id=uuid.uuid4(),
        username="Alperen_KARA",
        email="alperen@example.com",
        display_name="Alperen KARA",
        role="member",
    )
    return TestClient(application)


# ---------------------------------------------------------------------------
# 1. Registry Invariants & Official Vendor Documentation Alignment
# ---------------------------------------------------------------------------


def test_registry_contains_official_vendor_model_ids() -> None:
    """Every model in MODEL_REGISTRY has its canonical identifier from official catalog."""
    registry_by_id = {m.id: m for m in get_model_registry()}

    # Strict bijection: registry must contain exactly the official models and no others
    assert set(registry_by_id.keys()) == set(OFFICIAL_MODEL_SPECS.keys())

    for official_id, expected in OFFICIAL_MODEL_SPECS.items():
        spec = registry_by_id[official_id]
        assert spec.provider == expected["provider"]
        assert spec.modality == expected["modality"]
        assert spec.is_default == expected["is_default"]
        assert spec.name.lower() == str(expected["name"]).lower()


def test_claude_3_5_sonnet_deprecated_and_removed() -> None:
    """claude-3-5-sonnet-20241022 is deprecated and must not exist in MODEL_REGISTRY."""
    actual_ids = {m.id for m in get_model_registry()}
    assert "claude-3-5-sonnet-20241022" not in actual_ids
    assert find_model("claude-3-5-sonnet-20241022") is None

    with pytest.raises(ValueError, match="Unknown model identifier"):
        validate_model_for_modality("claude-3-5-sonnet-20241022", AIModality.TEXT)


def test_models_configurable_from_external_config_file(tmp_path: Path) -> None:
    """Models are not hard-coded and can be loaded from an arbitrary config file."""
    custom_config = [
        {
            "id": "custom-provider/custom-test-model-v1",
            "name": "custom test model",
            "provider": "custom",
            "modality": "text",
            "is_default": True,
            "description": "Custom model loaded from file",
        },
    ]
    config_file = tmp_path / "custom_models.json"
    config_file.write_text(json.dumps(custom_config), encoding="utf-8")

    loaded_specs = load_models_from_config(config_file)
    assert len(loaded_specs) == 1
    assert loaded_specs[0].id == "custom-provider/custom-test-model-v1"
    assert loaded_specs[0].provider == "custom"
    assert loaded_specs[0].modality == AIModality.TEXT

    # Reload active registry and verify
    reload_model_registry(config_file)
    assert len(get_model_registry()) == 1
    assert find_model("custom-provider/custom-test-model-v1") is not None

    # Reset back to default catalog
    reload_model_registry()
    assert len(get_model_registry()) == len(OFFICIAL_MODEL_SPECS)


def test_models_config_file_not_found(tmp_path: Path) -> None:
    """Missing configuration file raises FileNotFoundError."""
    missing_file = tmp_path / "does_not_exist.json"
    with pytest.raises(FileNotFoundError, match="Model configuration file not found"):
        load_models_from_config(missing_file)


def test_models_config_duplicate_ids_rejected(tmp_path: Path) -> None:
    """Duplicate model IDs in config file raise ValueError."""
    dup_config = [
        {"id": "test-dup-1", "name": "dup 1", "provider": "openai", "modality": "text"},
        {"id": "test-dup-1", "name": "dup 1 copy", "provider": "openai", "modality": "text"},
    ]
    f = tmp_path / "dup.json"
    f.write_text(json.dumps(dup_config), encoding="utf-8")
    with pytest.raises(ValueError, match="Duplicate model ID in configuration"):
        load_models_from_config(f)


def test_models_config_empty_id_rejected(tmp_path: Path) -> None:
    """Empty model ID in config file raises ValueError."""
    bad_config = [{"id": "   ", "name": "bad", "provider": "openai", "modality": "text"}]
    f = tmp_path / "empty_id.json"
    f.write_text(json.dumps(bad_config), encoding="utf-8")
    with pytest.raises(ValueError, match="Model 'id' must be a non-empty string"):
        load_models_from_config(f)


def test_models_config_yaml_loading(tmp_path: Path) -> None:
    """Valid YAML config file loads model specifications properly."""
    yaml_content = """
- id: yaml-test-model-1
  name: yaml test model
  provider: custom
  modality: text
  is_default: false
  description: Loaded from yaml
"""
    yaml_file = tmp_path / "models.yaml"
    yaml_file.write_text(yaml_content, encoding="utf-8")

    specs = load_models_from_config(yaml_file)
    assert len(specs) == 1
    assert specs[0].id == "yaml-test-model-1"
    assert specs[0].name == "yaml test model"
    assert specs[0].provider == "custom"
    assert specs[0].modality == AIModality.TEXT


def test_models_config_malformed_syntax_raises_descriptive_error(tmp_path: Path) -> None:
    """Malformed JSON/YAML configuration file raises descriptive ValueError."""
    bad_file = tmp_path / "bad.json"
    bad_file.write_text("{this is not json", encoding="utf-8")
    with pytest.raises(ValueError, match="Failed to parse JSON configuration"):
        load_models_from_config(bad_file)


def test_find_model_rejects_bogus_names() -> None:
    """find_model returns None for bogus, non-existent, or partial substring identifiers."""
    bogus_identifiers = [
        "nemotron-3-ultra-550b-a55b-xyz-nonexistent-garbage",
        "deepseek",
        "openai",
        "gpt",
        "gemini",
        "haiku",
        "nonexistent-model-xyz",
        "",
        "   ",
    ]
    for identifier in bogus_identifiers:
        assert find_model(identifier) is None, f"Identifier '{identifier}' unexpectedly resolved"


def test_registry_default_models_per_modality_and_provider() -> None:
    """Default models for all modalities match the official vendor identifiers."""
    defaults = {m.id: m for m in get_model_registry() if m.is_default}
    assert len(defaults) == 7

    assert "claude-haiku-5-5" in defaults
    assert defaults["claude-haiku-5-5"].modality == AIModality.TEXT
    assert defaults["claude-haiku-5-5"].provider == "anthropic"

    assert "gpt-6-luna" in defaults
    assert defaults["gpt-6-luna"].modality == AIModality.TEXT
    assert defaults["gpt-6-luna"].provider == "openai"

    assert "gemini-3.5-flash-lite" in defaults
    assert defaults["gemini-3.5-flash-lite"].modality == AIModality.TEXT
    assert defaults["gemini-3.5-flash-lite"].provider == "google"

    assert "nvidia/nemotron-3.5-super-vl-120b-a12b" in defaults
    assert defaults["nvidia/nemotron-3.5-super-vl-120b-a12b"].modality == AIModality.TEXT
    assert defaults["nvidia/nemotron-3.5-super-vl-120b-a12b"].provider == "nvidia"

    assert "gpt-image-2.5-flare-2026-09-08" in defaults
    assert defaults["gpt-image-2.5-flare-2026-09-08"].modality == AIModality.IMAGE
    assert defaults["gpt-image-2.5-flare-2026-09-08"].provider == "openai"

    assert "gemini-3.1-flash-lite-image" in defaults
    assert defaults["gemini-3.1-flash-lite-image"].modality == AIModality.IMAGE
    assert defaults["gemini-3.1-flash-lite-image"].provider == "google"

    assert "gemini-omni-1.2-flash" in defaults
    assert defaults["gemini-omni-1.2-flash"].modality == AIModality.VIDEO
    assert defaults["gemini-omni-1.2-flash"].provider == "google"


def test_registry_defaults_integrity() -> None:
    """Every provider-modality pair has at most one default model."""
    defaults = {m.id: m for m in get_model_registry() if m.is_default}
    provider_modality_pairs = {(m.provider, m.modality) for m in defaults.values()}
    assert len(provider_modality_pairs) == len(defaults)


def test_find_model_resolves_official_ids_and_display_names() -> None:
    """find_model resolves official canonical IDs, display names, and normalized slugs."""
    test_cases = [
        # Anthropic
        ("claude-haiku-5-5", "claude-haiku-5-5"),
        ("claude-haiku-5.5", "claude-haiku-5-5"),
        ("haiku 5.5", "claude-haiku-5-5"),
        ("claude-fable-5-2", "claude-fable-5-2"),
        ("claude-opus-5-5", "claude-opus-5-5"),
        ("claude-sonnet-5-5", "claude-sonnet-5-5"),
        # OpenAI
        ("gpt-6-astra", "gpt-6-astra"),
        ("gpt 6 astra", "gpt-6-astra"),
        ("gpt-6.1-sol", "gpt-6.1-sol"),
        ("gpt-image-2.6-flare", "gpt-image-2.6-flare"),
        ("gpt image 2.6 flare", "gpt-image-2.6-flare"),
        ("gpt-image-2.5-flare-2026-09-08", "gpt-image-2.5-flare-2026-09-08"),
        ("gpt-image-2.5-flare", "gpt-image-2.5-flare-2026-09-08"),
        # Google
        ("gemini-3.5-flash-lite", "gemini-3.5-flash-lite"),
        ("gemini 3.5 flash lite", "gemini-3.5-flash-lite"),
        ("gemini-4-carbon", "gemini-4-carbon"),
        ("gemini-nano-banana-2.1", "gemini-nano-banana-2.1"),
        ("gemini-3.1-flash-lite-image", "gemini-3.1-flash-lite-image"),
        ("gemini-omni-1.2-flash", "gemini-omni-1.2-flash"),
        ("gemini omni 1.2 flash", "gemini-omni-1.2-flash"),
        # NVIDIA NIM
        ("nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-super-vl-120b-a12b"),
        ("nemotron-3.5-super-vl", "nvidia/nemotron-3.5-super-vl-120b-a12b"),
        ("nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-super-vl-120b-a12b"),
        ("nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3-ultra-550b-a55b"),
        ("nemotron-3-ultra-550b", "nvidia/nemotron-3-ultra-550b-a55b"),
        ("nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3-ultra-550b-a55b"),
        ("z-ai/glm-5.3-flash", "z-ai/glm-5.3-flash"),
        ("deepseek-ai/deepseek-v4.1-flash", "deepseek-ai/deepseek-v4.1-flash"),
        ("openai/gpt-oss-20b", "openai/gpt-oss-20b"),
    ]

    for identifier, expected_id in test_cases:
        spec = find_model(identifier)
        assert spec is not None, f"Failed to find model for identifier: {identifier}"
        assert (
            spec.id == expected_id
        ), f"Identifier '{identifier}' resolved to '{spec.id}', expected '{expected_id}'"


def test_get_models_by_modality_filters() -> None:
    """get_models_by_modality filters by modality and provider correctly."""
    all_text = get_models_by_modality(modality=AIModality.TEXT)
    assert all(m.modality == AIModality.TEXT for m in all_text)
    assert len(all_text) == 18  # 4 anthropic + 4 openai + 5 google + 5 nvidia

    anthropic_text = get_models_by_modality(modality=AIModality.TEXT, provider="anthropic")
    assert len(anthropic_text) == 4

    openai_text = get_models_by_modality(modality=AIModality.TEXT, provider="openai")
    assert len(openai_text) == 4

    google_text = get_models_by_modality(modality=AIModality.TEXT, provider="google")
    assert len(google_text) == 5

    nvidia_text = get_models_by_modality(modality=AIModality.TEXT, provider="nvidia")
    assert len(nvidia_text) == 5

    openai_image = get_models_by_modality(modality=AIModality.IMAGE, provider="openai")
    assert len(openai_image) == 4

    google_image = get_models_by_modality(modality=AIModality.IMAGE, provider="google")
    assert len(google_image) == 4

    google_video = get_models_by_modality(modality=AIModality.VIDEO, provider="google")
    assert len(google_video) == 2


# ---------------------------------------------------------------------------
# 2. Config Default Alignment Tests
# ---------------------------------------------------------------------------


def test_settings_defaults_match_official_model_identifiers() -> None:
    """Settings default values must strictly use the official API model identifiers."""
    settings = Settings(_env_file=None)
    assert settings.AI_OPENAI_DEFAULT_MODEL == "gpt-6-luna"
    assert settings.AI_ANTHROPIC_DEFAULT_MODEL == "claude-haiku-5-5"
    assert settings.AI_GOOGLE_DEFAULT_MODEL == "gemini-3.5-flash-lite"
    assert settings.AI_OPENAI_DEFAULT_IMAGE_MODEL == "gpt-image-2.5-flare-2026-09-08"
    assert settings.AI_GOOGLE_DEFAULT_IMAGE_MODEL == "gemini-3.1-flash-lite-image"
    assert settings.AI_DEFAULT_VIDEO_MODEL == "gemini-omni-1.2-flash"
    assert settings.AI_MODEL_NAME == "nvidia/nemotron-3-ultra-550b-a55b"


# ---------------------------------------------------------------------------
# 3. Strict Modality Validation Tests
# ---------------------------------------------------------------------------


def test_validate_model_for_modality_compatible_cases() -> None:
    """Compatible model and modality pairs validate cleanly using official IDs."""
    spec_text = validate_model_for_modality("claude-haiku-5-5", AIModality.TEXT)
    assert spec_text.id == "claude-haiku-5-5"
    assert spec_text.modality == AIModality.TEXT

    spec_gemini = validate_model_for_modality("gemini-3.5-flash-lite", "text")
    assert spec_gemini.id == "gemini-3.5-flash-lite"
    assert spec_gemini.modality == AIModality.TEXT

    spec_img = validate_model_for_modality("gpt-image-2.6-flare", AIModality.IMAGE)
    assert spec_img.id == "gpt-image-2.6-flare"
    assert spec_img.modality == AIModality.IMAGE

    spec_img_google = validate_model_for_modality("gemini-nano-banana-2.1", AIModality.IMAGE)
    assert spec_img_google.id == "gemini-nano-banana-2.1"
    assert spec_img_google.modality == AIModality.IMAGE

    spec_vid = validate_model_for_modality("gemini-omni-1.2-flash", AIModality.VIDEO)
    assert spec_vid.id == "gemini-omni-1.2-flash"
    assert spec_vid.modality == AIModality.VIDEO


def test_validate_model_for_modality_rejects_cross_modality_misuse() -> None:
    """Incompatible modalities are strictly rejected with InvalidModelModalityError."""
    # Video model used for text
    with pytest.raises(InvalidModelModalityError) as exc_vid:
        validate_model_for_modality("gemini-omni-1.2-flash", AIModality.TEXT)
    assert "video" in str(exc_vid.value)
    assert "text" in str(exc_vid.value)

    # Text model used for image
    with pytest.raises(InvalidModelModalityError) as exc_txt:
        validate_model_for_modality("claude-haiku-5-5", AIModality.IMAGE)
    assert "text" in str(exc_txt.value)
    assert "image" in str(exc_txt.value)

    # Image model used for text
    with pytest.raises(InvalidModelModalityError) as exc_img:
        validate_model_for_modality("gpt-image-2.6-flare", AIModality.TEXT)
    assert "image" in str(exc_img.value)
    assert "text" in str(exc_img.value)


def test_validate_model_for_modality_unknown_model() -> None:
    """Unknown model raises ValueError."""
    with pytest.raises(ValueError, match="Unknown model identifier"):
        validate_model_for_modality("unknown-super-model-2099", AIModality.TEXT)


def test_service_validate_selection_provider_mismatch() -> None:
    """Service validation raises ValueError when model provider does not match expected."""
    with pytest.raises(ValueError, match="does not match requested provider"):
        validate_model_selection(
            model_id="claude-haiku-5-5",
            expected_modality=AIModality.TEXT,
            provider="google",
        )


def test_service_validate_selection_openai_nvidia_interoperable() -> None:
    """NVIDIA NIM models route through OpenAI endpoint and are valid with either provider tag."""
    res_nvidia = validate_model_selection(
        model_id="nvidia/nemotron-3-ultra-550b-a55b",
        expected_modality=AIModality.TEXT,
        provider="nvidia",
    )
    assert res_nvidia.valid is True

    res_openai = validate_model_selection(
        model_id="nvidia/nemotron-3-ultra-550b-a55b",
        expected_modality=AIModality.TEXT,
        provider="openai",
    )
    assert res_openai.valid is True


def test_service_get_selectable_models() -> None:
    """Service returns ModalityModelsResponse with all official models populated."""
    catalog = get_selectable_models()
    text_ids = [m.id for m in catalog.text]
    image_ids = [m.id for m in catalog.image]
    video_ids = [m.id for m in catalog.video]

    assert "claude-haiku-5-5" in text_ids
    assert "gemini-3.5-flash-lite" in text_ids
    assert "gpt-6-astra" in text_ids
    assert "nvidia/nemotron-3-ultra-550b-a55b" in text_ids
    assert "gpt-image-2.6-flare" in image_ids
    assert "gemini-nano-banana-2.1" in image_ids
    assert "gemini-omni-1.2-flash" in video_ids


# ---------------------------------------------------------------------------
# 4. Router HTTP Endpoint Tests
# ---------------------------------------------------------------------------


def test_get_models_endpoint(client: TestClient) -> None:
    """GET /api/v1/ai/models returns official model identifiers in response."""
    response = client.get("/api/v1/ai/models")
    assert response.status_code == status.HTTP_200_OK

    data = response.json()
    assert "text" in data
    assert "image" in data
    assert "video" in data

    text_ids = [m["id"] for m in data["text"]]
    assert "claude-haiku-5-5" in text_ids
    assert "gemini-3.5-flash-lite" in text_ids
    assert "gpt-6-astra" in text_ids
    assert "nvidia/nemotron-3.5-super-vl-120b-a12b" in text_ids
    assert "nvidia/nemotron-3-ultra-550b-a55b" in text_ids

    image_ids = [m["id"] for m in data["image"]]
    assert "gpt-image-2.6-flare" in image_ids
    assert "gemini-nano-banana-2.1" in image_ids

    video_ids = [m["id"] for m in data["video"]]
    assert "gemini-omni-1.2-flash" in video_ids


def test_get_models_endpoint_with_filters(client: TestClient) -> None:
    """GET /api/v1/ai/models filters by modality and provider."""
    # Filter by modality=text
    res_text = client.get("/api/v1/ai/models?modality=text")
    assert res_text.status_code == status.HTTP_200_OK
    data_text = res_text.json()
    assert len(data_text["text"]) > 0
    assert len(data_text["image"]) == 0
    assert len(data_text["video"]) == 0

    # Filter by provider=anthropic
    res_anthropic = client.get("/api/v1/ai/models?provider=anthropic")
    assert res_anthropic.status_code == status.HTTP_200_OK
    data_anthropic = res_anthropic.json()
    for m in data_anthropic["text"]:
        assert m["provider"] == "anthropic"

    # Filter by provider=nvidia
    res_nvidia = client.get("/api/v1/ai/models?provider=nvidia")
    assert res_nvidia.status_code == status.HTTP_200_OK
    data_nvidia = res_nvidia.json()
    for m in data_nvidia["text"]:
        assert m["provider"] == "nvidia"


def test_validate_model_endpoint_success(client: TestClient) -> None:
    """POST /api/v1/ai/models/validate returns 200 for compatible selection using official ID."""
    payload = {
        "model_id": "claude-haiku-5-5",
        "expected_modality": "text",
    }
    response = client.post("/api/v1/ai/models/validate", json=payload)
    assert response.status_code == status.HTTP_200_OK

    data = response.json()
    assert data["valid"] is True
    assert data["model"]["id"] == "claude-haiku-5-5"
    assert data["model"]["name"] == "claude haiku 5.5"
    assert data["model"]["modality"] == "text"


def test_validate_model_endpoint_resolves_display_names(client: TestClient) -> None:
    """POST /api/v1/ai/models/validate resolves display names and aliases to official IDs."""
    test_cases = [
        ("haiku 5.5", "text", "claude-haiku-5-5"),
        ("gemini 3.5 flash lite", "text", "gemini-3.5-flash-lite"),
        ("gpt image 2.6 flare", "image", "gpt-image-2.6-flare"),
        ("gemini nano banana 2.1", "image", "gemini-nano-banana-2.1"),
        ("gemini omni 1.2 flash", "video", "gemini-omni-1.2-flash"),
        ("nemotron-3.5-super-vl", "text", "nvidia/nemotron-3.5-super-vl-120b-a12b"),
        ("nemotron-3-ultra-550b", "text", "nvidia/nemotron-3-ultra-550b-a55b"),
    ]
    for model_name, modality, expected_id in test_cases:
        payload = {
            "model_id": model_name,
            "expected_modality": modality,
        }
        response = client.post("/api/v1/ai/models/validate", json=payload)
        assert response.status_code == status.HTTP_200_OK
        data = response.json()
        assert data["valid"] is True
        assert data["model"]["id"] == expected_id


def test_validate_model_endpoint_rejects_incompatible_modality(client: TestClient) -> None:
    """POST /api/v1/ai/models/validate returns a 422 field error for cross-modality misuse."""
    payload = {
        "model_id": "gemini-omni-1.2-flash",
        "expected_modality": "text",
    }
    response = client.post("/api/v1/ai/models/validate", json=payload)
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT

    data = response.json()
    assert data["code"] == "validation_error"
    assert data["errors"][0]["field"] == "model_id"
    assert "video" in data["detail"]
    assert "text" in data["detail"]


def test_validate_model_endpoint_rejects_unknown_model(client: TestClient) -> None:
    """POST /api/v1/ai/models/validate returns a 422 field error for unknown model."""
    payload = {
        "model_id": "unknown-model-xyz",
        "expected_modality": "text",
    }
    response = client.post("/api/v1/ai/models/validate", json=payload)
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    data = response.json()
    assert data["code"] == "validation_error"
    assert data["errors"][0]["field"] == "model_id"
    assert "Unknown model identifier" in data["detail"]


def test_validate_model_endpoint_rejects_provider_mismatch(client: TestClient) -> None:
    """POST /api/v1/ai/models/validate returns a 422 field error for provider mismatch."""
    payload = {
        "model_id": "claude-haiku-5-5",
        "expected_modality": "text",
        "provider": "google",
    }
    response = client.post("/api/v1/ai/models/validate", json=payload)
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    data = response.json()
    assert data["code"] == "validation_error"
    assert data["errors"][0]["field"] == "model_id"
    assert "does not match requested provider" in data["detail"]
