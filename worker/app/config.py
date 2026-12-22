from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    supabase_url: str = ""
    supabase_service_role_key: str = ""

    ioda_base_url: str = "https://api.ioda.inetintel.cc.gatech.edu"
    ioda_min_spacing_seconds: float = 2.0

    ripestat_base_url: str = "https://stat.ripe.net/data"
    ripestat_sourceapp: str = "blackwire"

    agent_daily_cap: int = 10
    http_timeout_seconds: float = 30.0


settings = Settings()
