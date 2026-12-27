"""Application configuration loaded from environment variables."""

import json
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, ClassVar, Literal, Self

from pydantic import Field, SecretStr, computed_field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict
from sqlalchemy.engine import URL

PLACEHOLDER_SECRET = "CHANGE_ME"
POST_MAX_LENGTH = 2000
COMMENT_MAX_LENGTH = 2000
POST_MAX_IMAGES = 4

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_REPO_ROOT_ENV = _BACKEND_DIR.parent / ".env"
_BACKEND_ENV = _BACKEND_DIR / ".env"

_INSECURE_EXACT_SECRETS = (
    "",
    "aiconnect",
    "change_me",
    "changeme",
    "example",
    "password",
    "postgres",
    "postgres_password",
    "secret",
)
_INSECURE_SECRET_PREFIXES = (
    "change_me",
    "changeme",
    "replace_me",
    "your_",
)

# Which settings field holds the provider-specific key; AI_API_KEY is the fallback for all.
_AI_PROVIDER_KEY_FIELDS: dict[str, str] = {
    "openai": "AI_OPENAI_API_KEY",
    "nvidia": "AI_OPENAI_API_KEY",
    "anthropic": "AI_ANTHROPIC_API_KEY",
    "google": "AI_GOOGLE_API_KEY",
    "gemini": "AI_GOOGLE_API_KEY",
}


def _is_placeholder_secret(value: str) -> bool:
    """Return True for empty values and the placeholders shipped in .env.example."""
    normalized = value.strip().lower()
    return normalized in _INSECURE_EXACT_SECRETS or any(
        normalized.startswith(prefix) for prefix in _INSECURE_SECRET_PREFIXES
    )


def _plain_secret(value: SecretStr | str | None) -> str:
    """Unwrap a SecretStr (or a raw string from model_construct) and strip whitespace."""
    if isinstance(value, SecretStr):
        return value.get_secret_value().strip()
    return (value or "").strip()


class Settings(BaseSettings):
    """Typed runtime settings shared across the backend and Alembic."""

    model_config = SettingsConfigDict(
        env_file=(str(_REPO_ROOT_ENV), str(_BACKEND_ENV), ".env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        hide_input_in_errors=True,
    )

    _SECRET_FIELDS: ClassVar[tuple[str, ...]] = (
        "POSTGRES_PASSWORD",
        "JWT_SECRET_KEY",
        "MINIO_SECRET_KEY",
    )

    ENVIRONMENT: Literal["local", "test", "production"] = "local"
    LOG_LEVEL: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    APP_TITLE: str = "AI Connect API"
    APP_VERSION: str = "0.1.0"
    API_V1_PREFIX: str = "/api/v1"
    CORS_ORIGINS: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"],
    )

    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = Field(default=5432, ge=1, le=65535)
    POSTGRES_USER: str = "aiconnect"
    POSTGRES_PASSWORD: str = PLACEHOLDER_SECRET
    POSTGRES_DB: str = "aiconnect"

    JWT_SECRET_KEY: str = Field(
        default="CHANGE_ME_use_a_random_secret_of_at_least_32_bytes", repr=False
    )
    JWT_ALGORITHM: Literal["HS256"] = "HS256"
    ACCESS_TOKEN_MINUTES: int = Field(default=15, gt=0)
    REFRESH_TOKEN_DAYS: int = Field(default=7, gt=0)

    # Session store, rate limits, and feed cache (TC-03, TC-05, WBS-4.1b, WBS-5.4b)
    REDIS_HOST: str = "localhost"
    REDIS_PORT: int = Field(default=6379, ge=1, le=65535)
    REDIS_DB: int = Field(default=0, ge=0)
    FEED_CACHE_TTL_SECONDS: int = Field(default=300, ge=1)
    FEED_CACHE_SIZE: int = Field(default=200, ge=1)
    # NFR-07, provisional: 5 sign-in attempts per 15 minutes, per client IP and per identifier.
    LOGIN_RATE_LIMIT_ATTEMPTS: int = Field(default=5, ge=1)
    LOGIN_RATE_LIMIT_WINDOW_SECONDS: int = Field(default=900, ge=1)

    # Object storage (TC-06, WBS-5.1). MINIO_SECRET_KEY is in _SECRET_FIELDS above.
    MINIO_ENDPOINT: str = "minio:9000"  # in-cluster host:port, used for put/delete
    # Host the browser reaches; presigned URLs are signed for this origin.
    MINIO_PUBLIC_URL: str = "http://localhost:9000"
    MINIO_ACCESS_KEY: str = "aiconnect"
    MINIO_SECRET_KEY: str = PLACEHOLDER_SECRET
    MINIO_BUCKET: str = "aiconnect-media"
    MINIO_REGION: str = "us-east-1"  # set so presigning needs no network round-trip
    MEDIA_URL_TTL_SECONDS: int = Field(default=900, ge=1)
    MEDIA_IMAGE_MAX_BYTES: int = Field(default=10 * 1024 * 1024, ge=1)  # 10 MiB
    MEDIA_VIDEO_MAX_BYTES: int = Field(default=100 * 1024 * 1024, ge=1)  # 100 MiB
    MEDIA_ALLOWED_KINDS: ClassVar[frozenset[str]] = frozenset({"image", "video"})
    AVATAR_MAX_BYTES: int = Field(default=5 * 1024 * 1024, ge=1)  # 5 MiB (WBS-4.3)
    AVATAR_ALLOWED_KINDS: ClassVar[frozenset[str]] = frozenset({"image"})
    POST_MAX_LENGTH: int = Field(default=POST_MAX_LENGTH, ge=1)
    COMMENT_MAX_LENGTH: int = Field(default=COMMENT_MAX_LENGTH, ge=1)
    ARTICLE_TITLE_MAX_LENGTH: int = Field(default=200, ge=1, le=200)
    ARTICLE_BODY_MAX_LENGTH: int = Field(default=50000, ge=1)
    ARTICLE_MAX_TAGS: int = Field(default=5, ge=1)
    ARTICLE_MAX_IMAGES: int = Field(default=20, ge=1)  # uploaded images per article
    ISSUE_MAX_IMAGES: int = Field(default=20, ge=1)  # uploaded images per issue
    ARTICLE_EXCERPT_LENGTH: int = Field(default=200, ge=1)
    # Issue text limits (WBS-7.1); issues.title is varchar(200).
    ISSUE_TITLE_MAX_LENGTH: int = Field(default=200, ge=1, le=200)
    ISSUE_BODY_MAX_LENGTH: int = Field(default=50000, ge=1)
    ISSUE_SOLUTION_MAX_LENGTH: int = Field(default=20000, ge=1)
    ISSUE_REPLY_MAX_LENGTH: int = Field(default=10000, ge=1)
    ISSUE_MAX_TAGS: int = Field(default=5, ge=1)
    # Most attachments on one post: images and at most one video, mixed in any order (FR-11).
    POST_MAX_IMAGES: int = Field(default=POST_MAX_IMAGES, ge=1)
    # Recommendation interaction lookback window in days (WBS-9.3a, FR-54, Req. Spec Sec. 1.4).
    RECOMMENDATION_INTERACTION_DAYS: int = Field(default=30, ge=1)

    @model_validator(mode="after")
    def _validate_token_lifetimes(self) -> Self:
        if self.ACCESS_TOKEN_MINUTES >= self.REFRESH_TOKEN_DAYS * 24 * 60:
            raise ValueError("Access tokens must expire before refresh tokens.")
        return self

    # External model provider settings (WBS-10.1a)
    AI_PROVIDER: Literal["mock", "openai", "nvidia", "anthropic", "google", "gemini"] = "mock"
    AI_MOCK_MODE: Literal["succeed", "fail", "slow"] = "succeed"
    AI_MOCK_DELAY_SECONDS: float = Field(default=0.0, ge=0.0)
    AI_TIMEOUT_SECONDS: float = Field(default=60.0, gt=0.0)
    AI_MAX_RETRIES: int = Field(default=2, ge=0, le=10)
    AI_REQUESTS_PER_MINUTE: int = Field(default=40, ge=1)
    AI_MODEL_NAME: str = "nvidia/nemotron-3-ultra-550b-a55b"
    AI_BASE_URL: str = "https://integrate.api.nvidia.com/v1"
    AI_OPENAI_DEFAULT_MODEL: str = "gpt-6-luna"
    AI_ANTHROPIC_DEFAULT_MODEL: str = "claude-haiku-5-5"
    AI_GOOGLE_DEFAULT_MODEL: str = "gemini-3.5-flash-lite"
    AI_OPENAI_DEFAULT_IMAGE_MODEL: str = "gpt-image-2.5-flare-2026-09-08"
    AI_GOOGLE_DEFAULT_IMAGE_MODEL: str = "gemini-3.1-flash-lite-image"
    AI_DEFAULT_VIDEO_MODEL: str = "gemini-omni-1.2-flash"
    AI_MODELS_CONFIG_PATH: str = ""
    # Secrets (NFR-06): SecretStr keeps the keys out of repr(), logs and error messages.
    AI_API_KEY: SecretStr = SecretStr("")
    AI_OPENAI_API_KEY: SecretStr = SecretStr("")
    AI_ANTHROPIC_API_KEY: SecretStr = SecretStr("")
    AI_GOOGLE_API_KEY: SecretStr = SecretStr("")
    # Cost log prices in USD per 1,000 tokens (WBS-10.1, R-10); 0 for a free tier.
    AI_PRICE_PER_1K_INPUT_TOKENS: Decimal = Field(default=Decimal("0"), ge=0)
    AI_PRICE_PER_1K_OUTPUT_TOKENS: Decimal = Field(default=Decimal("0"), ge=0)

    # AI request admission (WBS-10.2a): per-member quota, media and prompt limits
    # (FR-57, FR-60, FR-69, NFR-07).
    AI_USER_REQUEST_LIMIT: int = Field(default=10, ge=1)
    AI_USER_REQUEST_WINDOW_SECONDS: int = Field(default=3600, ge=1)
    AI_MAX_MEDIA_PER_REQUEST: int = Field(default=4, ge=1)
    AI_MAX_VIDEOS_PER_REQUEST: int = Field(default=1, ge=1)
    # Smaller than MEDIA_VIDEO_MAX_BYTES (100 MiB) because video is sent inline
    # (base64 +33%) to external model APIs (20 MB total inline request cap).
    AI_VIDEO_MAX_BYTES: int = Field(default=10 * 1024 * 1024, ge=1)  # 10 MiB
    AI_PROMPT_MAX_LENGTH: int = Field(default=2000, ge=1)
    AI_NOTICE_TEXT: str = (
        "AI features send the content you choose to an external model provider. "
        "Nothing is published without your review and approval."
    )

    # Kafka event broker & AI background worker (TC-08, WBS-10.2b, WBS-9.1)
    KAFKA_BOOTSTRAP_SERVERS: str = "localhost:9092"
    KAFKA_PUBLISH_TIMEOUT_SECONDS: float = Field(default=5.0, gt=0.0)
    AI_REQUEST_TOPIC: str = "ai.requests"
    AI_WORKER_STALE_SECONDS: int = Field(default=120, ge=1)
    AI_QUEUE_STALE_SECONDS: int = Field(default=300, ge=1)
    AI_WORKER_HEARTBEAT_PATH: str = "/tmp/ai_worker_heartbeat"
    CONTENT_EVENTS_TOPIC: str = "content.events"
    OUTBOX_RELAY_BATCH_SIZE: int = Field(default=100, ge=1)
    OUTBOX_RELAY_POLL_INTERVAL_SECONDS: float = Field(default=0.5, gt=0.0)
    OUTBOX_RELAY_MAX_BACKOFF_SECONDS: float = Field(default=10.0, gt=0.0)
    OUTBOX_RELAY_HEARTBEAT_PATH: str = "/tmp/event_relay_heartbeat"

    # Elasticsearch search index and its Kafka indexer (TC-07, WBS-9.1)
    ELASTICSEARCH_URL: str = "http://localhost:9200"
    ELASTICSEARCH_TIMEOUT_SECONDS: float = Field(default=10.0, gt=0.0)
    # Index names are "<prefix>-posts", "<prefix>-articles", ...; tests use their own prefix.
    SEARCH_INDEX_PREFIX: str = Field(default="aiconnect", pattern=r"^[a-z0-9][a-z0-9_-]*$")
    SEARCH_INDEXER_MAX_ATTEMPTS: int = Field(default=5, ge=1)
    SEARCH_INDEXER_RETRY_BASE_SECONDS: float = Field(default=0.5, gt=0.0)
    SEARCH_INDEXER_MAX_BACKOFF_SECONDS: float = Field(default=10.0, gt=0.0)
    SEARCH_INDEXER_HEARTBEAT_PATH: str = "/tmp/search_indexer_heartbeat"
    # Keyword search API (FR-51, FR-52, NFR-10, WBS-9.2a).
    SEARCH_QUERY_MAX_LENGTH: int = Field(default=200, ge=1, le=1000)
    # Deepest result a page may reach (page x size). Elasticsearch's own limit is 10 000.
    SEARCH_MAX_RESULT_WINDOW: int = Field(default=1000, ge=50, le=10000)
    # A search call that takes longer is reported as unavailable (503), not left hanging.
    SEARCH_REQUEST_TIMEOUT_SECONDS: float = Field(default=2.0, gt=0.0)
    SEARCH_HIGHLIGHT_FRAGMENT_SIZE: int = Field(default=150, ge=20, le=1000)
    SEARCH_HIGHLIGHT_FRAGMENTS: int = Field(default=3, ge=1, le=10)

    @field_validator(
        "AI_API_KEY",
        "AI_OPENAI_API_KEY",
        "AI_ANTHROPIC_API_KEY",
        "AI_GOOGLE_API_KEY",
        mode="before",
    )
    @classmethod
    def _normalize_ai_api_keys(cls, value: Any) -> Any:
        if isinstance(value, SecretStr):
            return SecretStr(value.get_secret_value().strip())
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("AI_PROVIDER", mode="before")
    @classmethod
    def _normalize_ai_provider(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("AI_MOCK_MODE", mode="before")
    @classmethod
    def _normalize_ai_mock_mode(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("ENVIRONMENT", mode="before")
    @classmethod
    def _normalize_environment(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("LOG_LEVEL", mode="before")
    @classmethod
    def _normalize_log_level(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().upper()
        return value

    @field_validator("API_V1_PREFIX", mode="before")
    @classmethod
    def _normalize_api_prefix(cls, value: Any) -> Any:
        if isinstance(value, str):
            cleaned = value.strip()
            if not cleaned:
                return "/api/v1"
            if not cleaned.startswith("/"):
                cleaned = f"/{cleaned}"
            return cleaned.rstrip("/")
        return value

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def _parse_cors_origins(cls, value: Any) -> list[str]:
        if isinstance(value, list):
            return [str(origin).strip() for origin in value if str(origin).strip()]
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                parsed = json.loads(raw)
                if not isinstance(parsed, list):
                    msg = "CORS_ORIGINS JSON value must be a list of origin strings."
                    raise ValueError(msg)
                return [str(origin).strip() for origin in parsed if str(origin).strip()]
            return [origin.strip() for origin in raw.split(",") if origin.strip()]
        msg = "CORS_ORIGINS must be a comma-separated string or list of strings."
        raise ValueError(msg)

    @model_validator(mode="after")
    def _validate_production_secrets(self) -> Self:
        if self.ENVIRONMENT != "production":
            return self

        normalized_user = self.POSTGRES_USER.strip().lower()
        for field_name in self._SECRET_FIELDS:
            raw_value = str(getattr(self, field_name, "")).strip()
            if _is_placeholder_secret(raw_value) or raw_value.lower() == normalized_user:
                msg = (
                    f"Refusing to start with ENVIRONMENT=production because {field_name} "
                    "is still set to a placeholder or insecure default value. "
                    f"Provide a strong secret for {field_name}."
                )
                raise ValueError(msg)
        if len(self.JWT_SECRET_KEY.encode("utf-8")) < 32:
            raise ValueError("JWT_SECRET_KEY must contain at least 32 bytes in production.")
        if self.AI_PROVIDER != "mock" and self.ai_api_key() is None:
            key_field = _AI_PROVIDER_KEY_FIELDS[self.AI_PROVIDER]
            msg = (
                "Refusing to start with ENVIRONMENT=production because "
                f"AI_PROVIDER={self.AI_PROVIDER} has no API key, or only a placeholder. "
                f"Set {key_field} or AI_API_KEY, or use AI_PROVIDER=mock."
            )
            raise ValueError(msg)
        return self

    def ai_api_key(self) -> SecretStr | None:
        """Return the API key for AI_PROVIDER, or None when it is missing or a placeholder.

        The provider-specific key wins over AI_API_KEY. The mock provider needs no key.
        """
        key_field = _AI_PROVIDER_KEY_FIELDS.get(self.AI_PROVIDER)
        if key_field is None:
            return None
        for candidate in (getattr(self, key_field, None), self.AI_API_KEY):
            plain = _plain_secret(candidate)
            if plain and not _is_placeholder_secret(plain):
                return SecretStr(plain)
        return None

    @computed_field  # type: ignore[prop-decorator]
    @property
    def database_url(self) -> str:
        """Build the SQLAlchemy PostgreSQL connection URL."""
        return URL.create(
            drivername="postgresql+psycopg2",
            username=self.POSTGRES_USER,
            password=self.POSTGRES_PASSWORD,
            host=self.POSTGRES_HOST,
            port=self.POSTGRES_PORT,
            database=self.POSTGRES_DB,
        ).render_as_string(hide_password=False)

    @property
    def test_database_name(self) -> str:
        """Return the isolated test database name (<POSTGRES_DB>_test)."""
        if self.POSTGRES_DB.endswith("_test"):
            return self.POSTGRES_DB
        return f"{self.POSTGRES_DB}_test"

    @property
    def test_database_url(self) -> str:
        """Build the SQLAlchemy PostgreSQL connection URL for automated tests."""
        return URL.create(
            drivername="postgresql+psycopg2",
            username=self.POSTGRES_USER,
            password=self.POSTGRES_PASSWORD,
            host=self.POSTGRES_HOST,
            port=self.POSTGRES_PORT,
            database=self.test_database_name,
        ).render_as_string(hide_password=False)


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
