from pathlib import Path

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

WORKER_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = WORKER_DIR.parent
ROOT_ENV = REPO_ROOT / ".env"
LOCAL_ENV = WORKER_DIR / ".env"

# Ensure os.getenv() callers (like LLM_API_KEY in agent.py) also see root .env
load_dotenv(ROOT_ENV)
load_dotenv(LOCAL_ENV, override=True)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(ROOT_ENV), str(LOCAL_ENV)),
        extra="ignore",
    )

    supabase_url: str = ""
    supabase_service_role_key: str = ""

    ioda_base_url: str = "https://api.ioda.inetintel.cc.gatech.edu"
    ioda_min_spacing_seconds: float = 2.0

    ripestat_base_url: str = "https://stat.ripe.net/data"
    ripestat_sourceapp: str = "blackwire"

    agent_daily_cap: int = 10
    http_timeout_seconds: float = 30.0


settings = Settings()
