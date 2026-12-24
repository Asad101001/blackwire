# Software Requirements Specification (SRS)

**System:** Blackwire  
**Version:** 1.1 (`v0.4.0`)  
**Companion Docs:** [PRD.md](PRD.md), [SDS.md](SDS.md), [DATA_PIPELINE.md](DATA_PIPELINE.md)

## 1. System Context

Blackwire ingests passive, publicly accessible telemetry from six external sources, normalizes it into a Postgres/PostGIS warehouse on Supabase, detects corroborated anomalies, executes a bounded forensic investigation via an LLM agent backed by deterministic Python tools, and serves read-only incident views on Vercel.

## 2. External Data Source Contracts

| Source | Endpoint / Origin | Auth | Rate / Window Constraints |
| :--- | :--- | :--- | :--- |
| **IODA** | `https://api.ioda.inetintel.cc.gatech.edu` | Keyless | 1 in-flight request, >= 2s spacing; historical windows up to 31 days; signals `bgp`, `ping-slash24`, `merit-nt`, `gtr` |
| **RIPEstat** | `https://stat.ripe.net/data/<endpoint>/data.json` | Keyless | Max 8 concurrent per IP; pass `sourceapp=blackwire` |
| **Cloudflare Radar** | `/radar/annotations/outages` | Public / Free | Annotations may lag real time; distinguish `VERIFIED` vs unverified |
| **TeleGeography** | Submarine Cable Map GeoJSON | Public static | Refresh weekly; routes (`MultiLineStrings`) and landing points (`Points`) |
| **USGS Earthquakes** | Earthquake Hazards GeoJSON API | Keyless | Poll hourly for M4.5+ events |
| **GDELT** | GDELT Doc 2.0 API | Keyless | Secondary corroboration only; tolerate timeouts and noisy matches |

## 3. Functional Requirements

### Ingestion & ETL (`FR-01` to `FR-06`)
- **FR-01:** The system shall poll IODA signals for all configured watchlist entities every 15 minutes via local n8n.
- **FR-02:** The system shall persist every raw API payload unmodified in the `raw` schema with `fetched_at`, `source`, `window_from`, and `window_until`.
- **FR-03:** The system shall support backfilling arbitrary historical windows (chunked into <= 31-day IODA requests) without duplicating rows.
- **FR-04:** The system shall normalize timestamps to UTC 5-minute buckets in `clean.fct_signals_5m` and represent missing observations as `NULL`, never `0`.
- **FR-05:** The system shall ingest TeleGeography GeoJSON into PostGIS tables (`clean.dim_cables`, `clean.dim_landing_points`) and map active cables to ISO country codes.
- **FR-06:** The system shall record every ETL execution in `raw.pipeline_runs` with status, row counts, latency, and error message.

### Detection & Clustering (`FR-07` to `FR-11`)
- **FR-07:** The system shall compute rolling baselines per `(entity_type, entity_id, source)` using a 7-day same-time-of-day median (14-day same-hour-of-week targeted in Phase 2) and MAD (Median Absolute Deviation).
- **FR-08:** The system shall open an incident only when **>= 2 independent signals** breach threshold across 3 consecutive buckets, OR a single country-level signal drops > 60%.
- **FR-09:** The system shall suppress duplicate incident creation for the same `(entity_type, entity_id)` within a 6-hour cooldown window.
- **FR-10:** The system shall cluster simultaneous ASN drops that share a common upstream transit ASN (via RIPEstat `asn-neighbours`) into a single parent incident.
- **FR-11:** The system shall detect anomalies with **zero LLM calls**.

### Agentic Investigation (`FR-12` to `FR-16`)
- **FR-12:** Local n8n shall invoke the forensic investigator only for newly opened corroborated incidents (capped at 10 runs/day).
- **FR-13:** The agent shall have access strictly to 5 read-only deterministic Python tools: `get_asn_blast_radius`, `get_country_cable_risk`, `check_seismic_and_storm_hits`, `check_cross_border_correlation`, and `search_recent_news`.
- **FR-14:** The agent shall terminate within 5 tool calls and 1 final structured synthesis pass.
- **FR-15:** The agent output must conform to the JSON schema in `docs/AGENT_SPEC.md`, including primary verdict, confidence (`0.0-1.0`), supporting evidence, contradicting evidence, and raw tool references.
- **FR-16:** The agent must output `INCONCLUSIVE` when signals conflict or lack sufficient corroboration.

### Grading & Public Presentation (`FR-17` to `FR-20`)
- **FR-17:** A daily n8n job shall re-evaluate incidents older than 48 hours against IODA `gtr` and Cloudflare Radar `VERIFIED` annotations and write results to `gold.scorecard`.
- **FR-18:** The web app shall expose a light-theme global map with subsea cable layers and clickable incident markers.
- **FR-19:** Each incident page shall show synchronized multi-signal charts, the causal fault tree, evidence citations, and grading outcome (if completed).
- **FR-20:** The public frontend shall read only from `gold` views using Supabase's anonymous key under read-only Row Level Security (RLS).

## 4. Non-Functional Requirements

- **NFR-01 (Zero Cost):** Entire deployed stack must run on free tiers without credit card requirements.
- **NFR-02 (Laptop Friendly):** Local Docker/Python footprint must run comfortably on 16 GB RAM with no discrete GPU.
- **NFR-03 (Idempotency):** Re-running ETL transforms on existing `raw` rows must yield identical `clean` and `gold` states.
- **NFR-04 (Rate-Limit Compliance):** External API clients must honor backoff, exponential retry, and documented concurrency limits.
- **NFR-05 (Graceful Degradation):** Failure of secondary sources (GDELT, USGS) must never block incident detection or verdict generation.
- **NFR-06 (Observability):** Every worker endpoint must emit structured JSON logs with `run_id`.
- **NFR-07 (Security):** Write/service-role keys and LLM credentials exist strictly in local `.env`; zero secrets in Vercel client bundle or Git history.
- **NFR-08 (Availability):** Vercel frontend remains accessible 24/7 while the local laptop is offline (serving the latest synced Supabase state).
- **NFR-09 (Explainability):** Every verdict must link back to concrete numeric readings or external annotations—never bare prose assertions.
- **NFR-10 (Auditability):** Preserve original `raw` payloads and agent tool transcripts so verdicts can be replayed during debugging.
- **NFR-11 (Data Freshness):** UI must visibly display `last_synced_at` UTC timestamp so users know if local polling is paused.
- **NFR-12 (Portability):** All local scripts and PowerShell/CMD instructions must run cleanly on Windows 11.
