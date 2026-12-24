# Architecture Overview (`v0.4.0`)

Blackwire separates **local orchestration and computation** (Docker Compose on Windows 11, zero hosting cost) from **cloud storage and public presentation** (Supabase + Vercel free tiers, online 24/7).

## High-Level Topology

```text
+-------------------------------------------------------------------+
|               LOCAL MACHINE (Docker Compose, CPU Only)            |
|                                                                   |
|  [ n8n Orchestrator (:5678) ]                                     |
|     |-- every 15m --> GET /health -> POST /pipeline/run-cycle     |
|     |-- daily     --> POST /grade/run-48h                         |
|     (uses internal DNS http://worker:8000 + optional x-api-key)   |
|                                                                   |
|  [ FastAPI Worker (:8000, v0.4.0) ]                               |
|     - Rate-limited HTTP clients (IODA, RIPEstat, USGS, GDELT)     |
|     - Bronze -> Silver -> Gold pipeline & audit logging           |
|     - 7-day same-time-of-day MAD Z-score + gap-aware detector     |
|     - 5 read-only forensic tool endpoints (/tools/*)              |
|     - Bounded agent runner (LLM or deterministic fallback)        |
+-------------------------------|-----------------------------------+
                                | Service Role Key (HTTPS)
                                v
+-------------------------------------------------------------------+
|                  SUPABASE (Postgres + PostGIS)                    |
|   raw.*   (append-only payloads + pipeline_runs)   [Private]      |
|   clean.* (5m series, quakes, 715 cables, 1930 LPs)[Private]      |
|   gold.*  (incidents, case_files, scorecard)       [Read-only RLS]|
+-------------------------------|-----------------------------------+
                                | Anon Key (HTTPS, Read-only)
                                v
+-------------------------------------------------------------------+
|                  VERCEL (Next.js 15 + MapLibre GL)                |
|   - Light-theme Swiss cartography map + /api/cables proxy         |
|   - Incident queue, plain status line, search & map filters       |
|   - Case dossier tabs (Overview, Hypotheses, Tool Trace)          |
|   - 60s auto-refresh + shareable #incident_id links               |
+-------------------------------------------------------------------+
```

## Active Orchestration Workflows

| Workflow File | Schedule | Target Endpoint | Observed Runtime |
| :--- | :--- | :--- | :--- |
| `01_poll_worker_health_and_ioda.json` | Every 15 min | `GET /health` → `POST /pipeline/run-cycle` | ~1m 53s (`8` countries, `40,344` buckets) |
| `02_daily_grading_48h.json` | Daily | `POST /grade/run-48h` | ~326ms when queue is empty |

## Failure Modes & Safeguards

1. **Docker paused / laptop closed:** Vercel and Supabase stay live 24/7 showing the latest synced data. Reopening Docker restarts both containers (`restart: unless-stopped`), and the next poll pulls a 7-day window to catch up.
2. **External API failure:** Ingestion failures log cleanly without corrupting `clean.*` or `gold.*`. Failed 48h grading checks defer and retry on the next daily cycle rather than permanently marking an incident `graded`.
3. **Missing `LLM_API_KEY`:** Worker skips external LLM calls and produces a deterministic fault-tree verdict grounded in the 5 tool checks.
4. **Missing / delayed telemetry:** Unpublished buckets stay `NULL` (never coerced to `0`). Missing data paired with a corroborating drop on another signal opens an incident as a telemetry gap.
5. **Flapping outages:** 6-hour cooldown dedup prevents duplicate incident rows; healthy signals across all checked feeds automatically resolve open real incidents.
