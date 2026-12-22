# Operational Runbook

## 1. Local Environment (Windows 11)

- **RAM / GPU:** Runs comfortably on 16 GB RAM, CPU only (no discrete GPU required).
- **Recommended tools:** Docker Desktop (or `npx n8n`), Python 3.11+ with `uv`, Git Bash / Windows Terminal (CMD or PowerShell 5.1).

## 2. First-Time Setup

1. Create a free Supabase project and enable the **PostGIS** extension under *Database -> Extensions*.
2. Open the Supabase SQL Editor and run `sql/001_init_schema.sql`.
3. Copy `.env.example` to `.env` and populate:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY` (keep strictly local; never commit or put in Vercel)
   - `LLM_API_KEY` (or local Ollama endpoint)
   - `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` (optional)
4. Start local services:
   ```powershell
   docker compose up -d
   ```
5. Open n8n at `http://localhost:5678` and import workflows from `n8n/workflows/`.

## 3. Daily Health Checks

Query `raw.pipeline_runs` to confirm scheduled polls are succeeding:

```sql
SELECT source, status, count(*) AS runs, max(finished_at) AS last_run
FROM raw.pipeline_runs
WHERE started_at > now() - interval '24 hours'
GROUP BY source, status
ORDER BY source, status;
```

## 4. Common Issues & Fixes

| Symptom | Likely Cause | Fix |
| :--- | :--- | :--- |
| False outages every night | Missing buckets coerced to `0` | Verify Silver transform keeps missing telemetry as `NULL` |
| IODA HTTP 429 / timeouts | Concurrent calls or < 2s gap | Ensure n8n `Split In Batches` = 1 and sleep >= 2s |
| Duplicate case files for one event | Flapping network crossing threshold | Verify 6-hour cooldown query in detector before insert |
| Agent stops running | Daily 10-call cap hit | Normal guardrail; inspect pending queue sorted by `severity_score` |
| Vercel shows stale timestamps | Laptop asleep / n8n paused | Expected; start Docker and let catch-up job backfill missed window |
| `git apply` fails with whitespace | Windows CRLF mismatch | Apply patches using `git apply --ignore-whitespace` |

## 5. Safe Full Reprocess

Because `raw.*` is append-only, you can truncate `clean.fct_signals_5m` and re-run the Silver/Gold transform endpoint without re-querying IODA or RIPEstat.
