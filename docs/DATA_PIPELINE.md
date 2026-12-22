# Data Pipeline & ETL Specification

Blackwire implements a strict **Bronze (`raw`) -> Silver (`clean`) -> Gold (`gold`)** medallion pipeline. Every Silver and Gold transform can be safely dropped and recomputed solely from Bronze tables.

## 1. Ingestion Rules

### IODA (`api.ioda.inetintel.cc.gatech.edu`)
- **Pacing:** Strictly 1 in-flight request at a time with >= 2.0 seconds sleep between requests.
- **Windowing:** Integer Unix seconds (UTC), `from < until <= now`, max **31 days per request**.
- **Signals tracked:** `bgp`, `ping-slash24`, `merit-nt`, and retrospective `gtr` (for 48h grading only).
- **Known gotchas:**
  - Adjacent windows can duplicate boundary buckets; deduplicate on `(entity_type, entity_id, source, bucket_ts)`.
  - Publication lag means the newest ~10-20 minutes may be incomplete.
  - Missing data must stay `NULL`—never coerce missing points to `0`.

### RIPEstat (`stat.ripe.net/data/<endpoint>/data.json`)
- Include query parameter `sourceapp=blackwire` on every request.
- Cap concurrency at <= 8 requests (worker defaults to 2).
- Key endpoints used weekly or during investigation:
  - `routing-status` (announced prefixes & visibility)
  - `asn-neighbours` (upstream providers vs downstream customers)
  - `network-info` / `whois` (owner org & country)

### Cloudflare Radar Annotations
- Query `/radar/annotations/outages` hourly for the trailing 48 hours.
- Store `VERIFIED` vs unverified status verbatim; never treat an unverified annotation as final ground truth.

### TeleGeography Submarine Cable Map
- Load `cable-geo.json` (`MultiLineString`) and `landing-point-geo.json` (`Point`) into PostGIS (`SRID 4326`).
- Refresh weekly via `scripts/import_cables.py`.

### USGS Earthquakes
- Poll M4.5+ GeoJSON feed hourly for the trailing 24 hours.
- Upsert on `event_id` so updated magnitude revisions overwrite cleanly.

### GDELT Doc 2.0
- Called **only** inside the forensic agent's `search_recent_news` tool during active investigation.
- Hard timeout: 8 seconds; failure returns `{"articles": [], "status": "unavailable"}`.

## 2. Idempotency Keys

| Table | Unique / Conflict Key |
| :--- | :--- |
| `raw.raw_ioda_events` | `(entity_type, entity_id, source, window_from, window_until)` |
| `raw.raw_ripestat_snapshots` | `(asn, endpoint, snapshot_date)` |
| `raw.raw_radar_annotations` | `(annotation_id)` |
| `raw.raw_usgs_events` | `(event_id)` |
| `clean.fct_signals_5m` | `(entity_type, entity_id, source, bucket_ts)` |
| `clean.fct_quakes` | `(event_id)` |
| `gold.scorecard` | `(incident_id)` |

## 3. Initial Historical Backfill Strategy

To eliminate the cold-start problem, seed the database with **8-10 documented historic outages** spanning:
- At least 2 confirmed **subsea cable cuts**
- At least 2 **upstream transit / BGP misconfigurations**
- At least 2 **suspected state shutdowns**
- At least 2 **natural-disaster / power outages**

For each historic incident window `[start - 14d, end + 72h]`, pull IODA signals in 31-day chunks, run the exact same Silver -> Gold detection pipeline **blind** (without news hints), then compare verdicts against known post-mortems for your LinkedIn benchmark.
