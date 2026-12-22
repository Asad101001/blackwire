# Architecture Overview

Blackwire separates **local orchestration and computation** (runs on your laptop when online, zero hosting cost) from **cloud storage and presentation** (runs 24/7 on Supabase and Vercel free tiers).

## High-Level Topology

```text
+-----------------------------------------------------------------+
|                    LOCAL MACHINE (Windows 11)                   |
|                                                                 |
|  [ n8n Scheduler ]                                              |
|     |-- every 15m  --> POST /etl/poll-ioda                      |
|     |-- every 60m  --> POST /etl/poll-radar-usgs                |
|     |-- weekly     --> POST /etl/refresh-topology               |
|     |-- daily      --> POST /grade/run-48h                      |
|     |-- on incident -> POST /agent/investigate -> Alert (TG)    |
|                                                                 |
|  [ Python FastAPI Worker (uv / Docker) ]                        |
|     - Rate-limited HTTP clients (httpx + tenacity)              |
|     - Bronze -> Silver -> Gold transforms                       |
|     - MAD Z-score + corroboration detector                      |
|     - 5 deterministic forensic tool endpoints                   |
|     - Bounded LLM agent runner                                  |
+------------------------------|----------------------------------+
                               | Service Role Key (HTTPS)
                               v
+-----------------------------------------------------------------+
|                 SUPABASE (Postgres + PostGIS)                   |
|   raw.*   (append-only JSON + pipeline_runs)   [Private]        |
|   clean.* (normalized 5m series + GIS cables)  [Private]        |
|   gold.*  (incidents, case_files, scorecard)   [Read-only RLS]  |
+------------------------------|----------------------------------+
                               | Anon Key (Read-only)
                               v
+-----------------------------------------------------------------+
|                    VERCEL (Next.js App Router)                  |
|   - Dark MapLibre GL world map + TeleGeography cables           |
|   - Pulsing incident pins + synchronized signal timelines       |
|   - Agent fault-tree viewer + supporting/contradicting clues    |
|   - Public accuracy scorecard + pipeline health banner          |
+-----------------------------------------------------------------+
```

## Polling Cadences & Backpressure

| Job | Schedule | Why This Interval |
| :--- | :--- | :--- |
| IODA signal poll | Every 15 min | Balances freshness against IODA's 2s pacing and lag |
| Cloudflare Radar + USGS | Every 60 min | Annotations and seismic summaries update slower than BGP |
| Topology refresh | Weekly (Sun 03:00 UTC) | Subsea cables and upstream AS relationships rarely shift hourly |
| 48-hour grading loop | Daily (04:00 UTC) | Gives Google Transparency Report (`gtr`) time to finalize |

## Failure Modes & Built-In Safeguards

1. **Laptop is closed / offline:** Vercel stays online serving the last synced `gold` tables and displays a subtle `Last synced X ago` indicator. When the laptop wakes up, n8n catches up the missed window from IODA (up to 31 days per backfill call).
2. **External API downtime:** Raw ingestion failures log into `raw.pipeline_runs` with `status='failed'` without corrupting `clean` or `gold`.
3. **LLM outage or quota exhaustion:** Incidents still open and appear on the map immediately with status `detected_pending_investigation`. Investigation retries on the next cycle.
4. **Telemetry lag mistaken for outage:** Detection cursor explicitly lags behind each source's publication delay and stores missing buckets as `NULL`.
5. **Flapping link spam:** 6-hour cooldown window merges repeated dips into one evolving incident.
