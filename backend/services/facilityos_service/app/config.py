import os

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="FACILITYOS_", env_file=".env", extra="ignore")
    service_name: str = "facilityos_service"
    env: str = Field(default_factory=lambda: os.getenv("ENV", "development"))
    database_url: str = "postgresql+asyncpg://medapp:medapp@postgres:5432/medapp_facilityos_control"
    tenant_databases: dict[str, str] = Field(default_factory=dict, repr=False)
    jwt_secret: SecretStr = SecretStr("")
    jwt_audience: str = "medapp.platform"
    jwt_issuer: str = "medapp"
    max_tenant_pools: int = Field(16, ge=1, le=100)
    pool_idle_seconds: int = Field(300, ge=30)
    eligibility_public_keys: dict[str, str] = Field(default_factory=dict)
    eligibility_issuer: str = "medapp.provider-network"
    eligibility_max_age_seconds: int = Field(86400, ge=60, le=86400)
    signing_private_key_file: str | None = None
    signing_key_id: str = ""
    signing_approval_reference: str = ""
    amqp_url: SecretStr = SecretStr("amqp://guest:guest@rabbitmq/")
    otlp_endpoint: str | None = None
    log_level: str = "INFO"
    # MedAPP unified intelligence gateway (MIL; ADR 0032) for medicine identity
    # in the prescribing review. Empty = the review says `unavailable`.
    medical_intelligence_service_url: str = ""
    medication_identity_timeout_seconds: float = Field(5.0, gt=0, le=15)

    @model_validator(mode="after")
    def isolate_tenants(self):
        from sqlalchemy.engine import make_url

        urls = list(self.tenant_databases.values())
        databases = [
            (make_url(u).host, make_url(u).port, make_url(u).database)
            for u in [self.database_url, *urls]
        ]
        if len(databases) != len(set(databases)):
            raise ValueError("Each clinical authority requires a separate tenant database")
        if self.env.lower() in {"prod", "production"}:
            if self.signing_approval_reference.upper().startswith(("SYNTHETIC", "DEMO", "TEST")):
                raise ValueError("Synthetic signing approval cannot be used in production")
            if not self.tenant_databases:
                raise ValueError("No clinical tenants configured")
            if any(
                make_url(u).drivername != "postgresql+asyncpg" for u in [self.database_url, *urls]
            ):
                raise ValueError("Production FacilityOS requires PostgreSQL asyncpg")
            if not self.jwt_audience or not self.jwt_issuer:
                raise ValueError("JWT audience and issuer are required")
            users = [make_url(u).username for u in [self.database_url, *urls]]
            if not all(users) or len(users) != len(set(users)):
                raise ValueError(
                    "Control and each clinical tenant require distinct database credentials"
                )
        return self
