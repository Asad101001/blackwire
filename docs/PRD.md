# Product Requirements Document (PRD)

**Product Name:** Blackwire  
**Version:** 1.1 (`v0.4.0` MVP Live)  
**Status:** MVP Deployed — See [ROADMAP.md](ROADMAP.md) for Phase 2  
**Owner:** Asad (`Asad101001`)

## 1. Problem Statement

When a regional internet outage or major ISP failure occurs, existing public monitors answer only *"is traffic down right now?"* Analysts, engineers, and curious observers have to manually bounce across BGP looking glasses, submarine cable maps, earthquake feeds, and social media to figure out whether an incident is a subsea cable cut, an upstream transit failure, a local ISP disruption, or a coordinated shutdown.

Worse, automated commentary tools rarely revisit their initial claims to measure whether they were actually right.

## 2. Product Vision

Blackwire is an autonomous, public internet-outage forensics platform that:
1. Detects corroborated regional and ASN-level outages using deterministic statistics.
2. Fuses routing topology, subsea cable geography, seismic events, and news mentions into a structured fault tree.
3. Publishes interactive dark-mode incident case files with reproducible signal timelines.
4. Grades every initial hypothesis 48 hours later against delayed ground-truth signals and displays a transparent public scorecard.

## 3. Target Audience

- **Primary:** Network engineers, SREs, backend/data engineers, and technical recruiters evaluating real ETL, systems reasoning, and bounded agent design.
- **Secondary:** Journalists, digital-rights researchers, and technically curious readers interested in global internet resilience.

## 4. Core Value Proposition & Novelty

| Existing Tools | Blackwire |
| :--- | :--- |
| Alert on single-source traffic drops | Requires multi-signal corroboration before opening a case |
| Show a flat timeline or status badge | Builds a causal fault tree across routing + cables + quakes |
| Heavy LLM wrapping or manual triage | Zero-LLM detection; bounded 5-tool agent on top 1% of events |
| Never evaluate early guesses | Public 48-hour grading loop comparing initial verdict to ground truth |

## 5. MVP Scope (v1.0)

### In Scope
- Curated watchlist of **15 countries** and **10 major cloud/telecom ASNs**.
- Historical backfill of **8-10 documented historic outages** (2022-2026) from IODA so the app launches with real case files on day one.
- Medallion ETL pipeline (`raw` -> `clean` -> `gold`) in Supabase Postgres/PostGIS.
- Deterministic anomaly detector using 7-day same-time-of-day rolling median/MAD Z-scores (14-day target in Phase 2) + corroboration gate + 6-hour deduplication cooldown.
- Bounded forensic agent with 5 deterministic lookup tools and strict JSON verdict contract.
- Local **n8n** orchestration for scheduled polling, agent dispatch, Telegram alerts (optional), and the 48-hour grading loop.
- Public **Next.js + MapLibre GL** web app deployed on Vercel showing:
  - Light-theme global map with TeleGeography subsea cable overlays and pulsing incident markers.
  - Incident detail view with synchronized multi-signal chart, ranked hypotheses, supporting/contradicting evidence, and `INCONCLUSIVE` support.
  - Public scorecard showing pipeline health and backtest/live grading accuracy.

### Explicit Non-Goals (MVP)
- Real-time full-table BGP firehose ingestion (e.g., raw RIPE RIS Live streaming of millions of updates/sec).
- Active probing, port scanning, or tracerouting against third-party infrastructure.
- Claiming definitive legal/political attribution for state shutdowns.
- Paid APIs, credit-card-gated cloud resources, or GPU-dependent local models.
- User authentication, accounts, or multi-tenant SaaS billing.
- 3D WebGL globe animations (flat dark MapLibre map ships faster and reads clearer).

## 6. Success Metrics

| Metric | MVP Target |
| :--- | :--- |
| **Backtest accuracy (blind)** | Correctly classify >= 6 of 8 historic outages with honest `INCONCLUSIVE` when ambiguous |
| **False-alarm rate** | < 1 spurious incident per week across the 25-entity watchlist |
| **LLM token efficiency** | 0 LLM calls on quiet intervals; max 1 synthesis pass per corroborated incident |
| **Pipeline reliability** | >= 95% scheduled poll completion with zero unhandled missing-bucket crashes |
| **Public availability** | Vercel frontend + Supabase views stay live 24/7 even when local laptop is offline |
| **Cold-start value** | Full interactive map and case files available immediately at launch via backfill |

## 7. Key Risks & Mitigations

- **Delayed telemetry mistaken for zero traffic:** Tag unpublished buckets as `NULL`, never `0`, and lag the detection cursor behind each source's publication delay.
- **API throttling (IODA/RIPEstat):** Enforce sequential pacing (2s sleep on IODA, max 8 concurrent on RIPEstat) and persist raw responses for idempotent re-runs.
- **LLM overconfidence:** Reward `INCONCLUSIVE` in evaluation prompts and enforce mandatory `contradicting_evidence` arrays in the JSON schema.
- **Scope creep on UI:** Lock backend + backtest before building interactive timeline scrubbing.
