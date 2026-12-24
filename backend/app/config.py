from functools import lru_cache
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "ConveyorIQ Central Server"
    app_version: str = "0.3.2"
    environment: str = Field(default="development", alias="CONVEYORIQ_ENV")
    debug: bool = Field(default=False, alias="CONVEYORIQ_DEBUG")

    database_url: str = Field(
        default="postgresql+psycopg://conveyoriq:conveyoriq_dev@localhost:5432/conveyoriq",
        alias="DATABASE_URL",
    )
    db_pool_size: int = Field(default=15, alias="DB_POOL_SIZE")
    db_max_overflow: int = Field(default=25, alias="DB_MAX_OVERFLOW")
    db_pool_timeout: int = Field(default=30, alias="DB_POOL_TIMEOUT")
    db_pool_recycle: int = Field(default=1800, alias="DB_POOL_RECYCLE")
    redis_url: str = Field(
        default="redis://localhost:6379/0",
        alias="REDIS_URL",
    )
    run_db_init_on_startup: bool = Field(default=True, alias="RUN_DB_INIT_ON_STARTUP")

    jwt_secret_key: str = Field(
        default="dev-only-change-me-in-production-32bytes-min",
        alias="JWT_SECRET_KEY",
    )
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7

    cors_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "app://conveyoriq",
            "null",
        ],
        alias="CORS_ORIGINS",
    )

    bootstrap_admin_username: str = Field(default="admin", alias="BOOTSTRAP_ADMIN_USERNAME")
    bootstrap_admin_email: str = Field(default="admin@conveyoriq.com", alias="BOOTSTRAP_ADMIN_EMAIL")
    bootstrap_admin_password: str = Field(default="ChangeMe!ConveyorIQ1", alias="BOOTSTRAP_ADMIN_PASSWORD")
    central_storage_dir: str = Field(default="./storage", alias="CENTRAL_STORAGE_DIR")
    releases_dir: str = Field(default="./releases", alias="RELEASES_DIR")

    ollama_base_url: str = Field(default="http://localhost:11434", alias="OLLAMA_BASE_URL")
    ollama_model: str = Field(default="qwen3.5:2b", alias="OLLAMA_MODEL")
    freecad_executable: str = Field(default="", alias="FREECAD_EXECUTABLE")


@lru_cache
def get_settings() -> Settings:
    return Settings()
