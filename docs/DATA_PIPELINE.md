# Data Pipeline & ETL Specification (`v0.4.0`)

Blackwire implements an append-only **Bronze (`raw`) → Silver (`clean`) → Gold (`gold`)** medallion pipeline. Every Silver and Gold table can be recomputed from Bronze payloads.

## 1. Ingestion Sources & Rules

### IODA API v2 (`api.ioda.inetintel.cc.gatech.edu`)
- **Pacing:** Sequential requests with retry logic for transient DNS/connection errors (`httpx.ConnectError`).
- **Lookback:** Default live poll uses `lookback_hours = 168` (7 days) so same-time-of-day baselines have multi-day history.
- **Signals tracked:** `bgp`, `ping-slash24`, `merit-nt` (default watchlist: `PK, EG, SD, NG, IR, TO, VN, LB`).
- **Missing data:** Preserved as `NULL` (`is_missing = true`) in `clean.fct_signals_5m` — never coerced to `0`.

### TeleGeography Submarine Cable Map (`scripts/import_cables.py`)
- Loads `cable-geo.json` (`715` unique cables merged into `MultiLineString`) and `landing-point-geo.json` (`1,930` unique points) into PostGIS (`SRID 4326`).
- Maps landing-point `country_iso` using `pycountry` plus explicit `ALIASES` (`1,889 / 1,930` mapped across `177` countries; 41 small territories remain `NULL`).

### USGS Earthquakes (`POST /etl/sync-quakes`)
- Polls M4.5+ GeoJSON feed (default trailing 7 days).
- Archives raw feed in `raw.raw_usgs_events` and upserts PostGIS Point GeoJSON rows into `clean.fct_quakes`.

### RIPEstat (`stat.ripe.net/data/<endpoint>/data.json`)
- Passes `sourceapp=blackwire` on every request; used by forensic tools (`routing-status`, `asn-neighbours`).
- Weekly batch ASN topology sync into `clean.dim_asn` is planned for Phase 2.

### GDELT Doc 2.0
- Called strictly during active investigation inside `search_recent_news` as a secondary, unverified clue.

### Cloudflare Radar Annotations *(Planned)*
- Intended Phase 2 source for independent ground-truth grading (`VERIFIED` outage annotations).

## 2. Pipeline Audit Log (`raw.pipeline_runs`)

Columns written by `log_pipeline_run(...)`:

| Column | Type | Meaning |
| :--- | :--- | :--- |
| `run_id` | `UUID` | Unique execution identifier |
| `source` | `TEXT` | Job name (e.g. `ioda_poll_cycle`, `usgs_sync`) |
| `status` | `TEXT` | `running`, `ok`, or `failed` |
| `rows_in` | `INTEGER` | Raw payloads fetched |
| `rows_out` | `INTEGER` | Normalized rows upserted |
| `duration_ms` | `INTEGER` | Total runtime in milliseconds |
| `error_msg` | `TEXT` | Error summary if failed |
| `started_at` / `finished_at` | `TIMESTAMPTZ` | UTC execution window |

## 3. Idempotency Keys

| Table | Conflict Key |
| :--- | :--- |
| `raw.raw_ioda_events` | `(entity_type, entity_id, source, window_from, window_until)` |
| `raw.raw_usgs_events` | `(event_id)` |
| `clean.dim_cables` | `(cable_id)` |
| `clean.dim_landing_points` | `(point_id)` |
| `clean.fct_signals_5m` | `(entity_type, entity_id, source, bucket_ts)` |
| `clean.fct_quakes` | `(event_id)` |
| `gold.case_files` | `(incident_id)` |
| `gold.scorecard` | `(incident_id)` |
