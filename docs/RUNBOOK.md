# Operational Runbook (`v0.4.0`)

## 1. Local Environment (Windows 11)
- **Hardware:** Runs comfortably on 16 GB RAM, CPU only (no GPU required).
- **Tools:** Docker Desktop, Python 3.11+ with `uv`, Git, Windows CMD / Terminal.

## 2. First-Time Setup

1. Create a free Supabase project, enable **PostGIS**, and run `sql/001_init_schema.sql`.
2. In Supabase **Settings → API → Exposed schemas**, include `raw`, `clean`, and `gold`.
3. Copy `.env.example` to `.env` and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (leave `LLM_API_KEY=` blank unless using a real key).
4. Run unit tests and import subsea cables:
   ```cmd
   cd /d "%USERPROFILE%\Desktop\blackwire\worker"
   uv sync && uv run pytest
   uv run python ../scripts/import_cables.py
   cd ..
   ```
5. Start n8n + FastAPI worker via Docker Compose:
   ```cmd
   docker compose up --build -d
   docker compose ps
   curl http://127.0.0.1:8000/health
   ```
6. Open `http://localhost:5678`, finish owner setup, import both files from `n8n\workflows\`, click **Execute workflow** to verify green runs, and toggle **Active** ON.

## 3. Routine Control Commands

```cmd
docker compose logs -f worker   # tail live ETL / detection logs
docker compose logs -f n8n      # tail n8n scheduler logs
docker compose stop             # pause containers to free RAM (keeps workflows & data)
docker compose start            # resume polling later
docker compose up --build -d    # rebuild worker after pulling code updates
```

*(Never run `docker compose down -v` unless you intentionally want to wipe your n8n account and imported workflows.)*

## 4. Supabase SQL Health Checks

Check recent pipeline audit logs:

```sql
SELECT run_id, source, status, rows_in, rows_out, duration_ms, started_at
FROM raw.pipeline_runs
ORDER BY started_at DESC
LIMIT 10;
```

Check signal coverage per country:

```sql
SELECT entity_id, COUNT(*) AS buckets, MAX(bucket_ts) AS latest_bucket
FROM clean.fct_signals_5m
GROUP BY entity_id
ORDER BY entity_id;
```

Check landing-point `country_iso` mapping:

```sql
SELECT
  COUNT(*) AS total_points,
  COUNT(country_iso) AS mapped_points,
  COUNT(*) - COUNT(country_iso) AS missing_iso,
  COUNT(DISTINCT country_iso) AS countries
FROM clean.dim_landing_points;
```

## 5. Common Issues & Fixes

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `401 Invalid API key` from worker | `BLACKWIRE_API_KEY` set in `.env` without matching header | Ensure `n8n` container passes `x-api-key: ={{ $env.BLACKWIRE_API_KEY }}` |
| Worker calls OpenAI and logs `401` | Placeholder `LLM_API_KEY=your_llm_api_key` in `.env` | Set `LLM_API_KEY=` and `LLM_MODEL=` blank |
| `PGRST106: Invalid schema: raw` | `raw` schema not exposed in Supabase API | Add `raw` to Exposed schemas and wait ~10s |
| Port `8000` already in use | Standalone `uvicorn` still running | Stop local `uvicorn` (`Ctrl+C`) before `docker compose up` |
| `git apply` whitespace warning | Windows CRLF mismatch | Use `git apply --ignore-whitespace <patch>` |
