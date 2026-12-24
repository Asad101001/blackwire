# Software Design Specification (SDS)

**System:** Blackwire  
**Version:** 1.1 (`v0.4.0`)  
**SQL Implementation:** [sql/001_init_schema.sql](../sql/001_init_schema.sql)

## 1. Component Design

| Component | Tech | Responsibility |
| :--- | :--- | :--- |
| **Orchestrator** | Local n8n | Cron schedules, retries, concurrency limits, Telegram alerts, 48h grading loop |
| **ETL & Math Worker** | Python 3.11 + FastAPI + `uv` | External API ingestion, Bronze->Silver->Gold transforms, MAD Z-score detection, 5 agent tool endpoints |
| **Agent Runner** | Python module inside worker | Bounded ReAct/function-calling loop (max 5 tool calls, 1 JSON verdict pass) |
| **Warehouse** | Supabase (Postgres + PostGIS) | Medallion storage, geospatial cable/quake joins, RLS-protected public views |
| **Public UI** | Next.js 15 (App Router) + MapLibre GL on Vercel | Light-theme Swiss cartography map, cable overlays, incident timelines, fault-tree cards, public scorecard |

## 2. Medallion Data Model

- **`raw` (Bronze):** Append-only API JSON payloads + ingestion audit log (`pipeline_runs`). Never mutated after insert.
- **`clean` (Silver):** Deduplicated, UTC-aligned relational + PostGIS tables (`dim_asn`, `dim_cables`, `dim_landing_points`, `fct_signals_5m`, `fct_quakes`).
- **`gold` (Presentation):** Incident records (`incidents`), agent case files (`case_files`), accuracy scorecard (`scorecard`), and read-only views exposed to Vercel via RLS.

## 3. Detection Algorithm (Zero LLM)

For each entity `e` and signal `s` at bucket `t`:

1. **Lag guard:** Exclude the newest incomplete interval (typically last 10-20 minutes depending on source).
2. **Same-hour-of-week baseline:** Collect values for `(e, s)` matching `(day_of_week(t), hour(t))` over the trailing 7-day window (168h live default; 14-day window planned) (fallback to trailing 24-hour median if < 4 historic samples exist during initial backfill).
3. **Modified Z-score (MAD):**
   ```text
   median_b = median(baseline)
   mad_b    = median(|x - median_b|)
   z_mod    = 0.6745 * (val - median_b) / max(mad_b, epsilon)
   ```
   Using MAD prevents a major prior outage from inflating variance and masking the next outage.
4. **Relative drop:**
   ```text
   pct_drop = (median_b - val) / max(median_b, epsilon)
   ```
5. **Corroboration Gate:**
   - **Rule A (Multi-signal):** >= 2 distinct signals (`bgp`, `ping-slash24`, `merit-nt`) simultaneously have `z_mod <= -3.5` AND `pct_drop >= 0.25` for 3 consecutive 5-minute buckets.
   - **Rule B (Severe single signal):** Country-level `bgp` or `ping-slash24` has `pct_drop >= 0.60` for 3 consecutive buckets.
6. **Severity Score (0-100):** Weighted blend of max `pct_drop`, duration buckets, number of corroborated signals, and estimated affected prefixes.

## 4. Upstream Blast-Radius Clustering

When multiple ASNs trigger within the same 15-minute window and country:
1. Query `clean.dim_asn` (populated weekly from RIPEstat `asn-neighbours`).
2. Compute intersection of upstream `left` (provider) ASNs across failing ASNs.
3. If >= 3 failing ASNs share one upstream provider whose own reachability also dropped, attach them as `child_asns[]` under one parent incident instead of emitting N redundant case files.

## 5. 6-Hour Deduplication & Cooldown

Before inserting a new row in `gold.incidents`:
- Check for any existing incident with matching `(entity_type, entity_id)` where `coalesce(end_ts, now()) >= new_start_ts - interval '6 hours'`.
- If found, extend `end_ts`, update `severity_score = greatest(...)`, and append new signal evidence instead of creating a duplicate.

## 6. PostGIS Geospatial Queries

- **Cable risk (`get_country_cable_risk`):** Join `clean.dim_landing_points` by ISO country code to `clean.dim_cables`. Compute `active_cable_count` and flag `single_point_of_failure = (active_cable_count <= 2)`.
- **Seismic proximity (`check_seismic_and_storm_hits`):**
  ```sql
  SELECT event_id, magnitude, place, event_ts,
         ST_Distance(geom::geography, lp.geom::geography) / 1000.0 AS dist_km
  FROM clean.fct_quakes q
  JOIN clean.dim_landing_points lp ON lp.country_iso = $1
  WHERE q.event_ts BETWEEN $2 - interval '6 hours' AND $2 + interval '1 hour'
    AND ST_DWithin(q.geom::geography, lp.geom::geography, 300000)
  ORDER BY dist_km ASC;
  ```

## 7. Security & RLS Design

- **Supabase `raw` and `clean` schemas:** Revoke all privileges from `anon` role. Accessible only to local worker via `SUPABASE_SERVICE_ROLE_KEY`.
- **Supabase `gold` schema:** Enable Row Level Security on `incidents`, `case_files`, and `scorecard` with `FOR SELECT USING (true)` for `anon`, and zero `INSERT/UPDATE/DELETE` policies for `anon`.
- **Vercel:** Receives only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

## 8. 48-Hour Grading Loop

Every 24 hours, n8n queries `gold.incidents` where `status = 'resolved'` (or `start_ts <= now() - interval '48 hours'`) and `id` not yet graded in `gold.scorecard`:
1. Fetch delayed IODA `gtr` signal for `[start_ts - 6h, end_ts + 6h]`.
2. Fetch Cloudflare Radar `VERIFIED` outage annotations overlapping the window and entity.
3. Record `confirmed_outage` (`true`/`false`/`unknown`), `cause_match` (`match`/`partial`/`mismatch`/`unverifiable`), and `notes` into `gold.scorecard`.
