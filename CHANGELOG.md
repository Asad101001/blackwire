# Changelog

All notable changes to Blackwire are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Semantic Versioning.

## [0.5.0] — 2026-12-24
### Added
- Optional Cloudflare Radar Outage Annotations client (`worker/app/clients/radar.py`) and `POST /etl/sync-radar`.
- Evaluation metrics module (`worker/app/evaluation.py`) computing precision, recall, F1, detection delay, and conservative Radar cause mapping (`POST /eval/score-windows`).
- Blind causal historical outage replay engine (`worker/app/replay.py`) with 4 documented cases (`tonga_2022`, `red_sea_2024_eg`, `sudan_2024_feb`, `pakistan_2022_aug`), `GET /replay/cases`, and CLI runner (`scripts/replay_outage.py`).
- Six new unit tests in `worker/tests/test_eval_and_replay.py` (**26 tests total**).

### Changed
- `worker/app/grader.py`: prefers independent Cloudflare Radar annotations when `CLOUDFLARE_RADAR_TOKEN` is configured; explicitly labels IODA fallback as non-independent.
- `worker/app/main.py`: bumped worker version to `0.5.0`.

## [0.4.0] — 2026-12-24
### Added
- End-to-end medallion orchestration (`POST /pipeline/run-cycle`) in `worker/app/pipeline.py` with `raw.pipeline_runs` audit logging.
- USGS M4.5+ earthquake sync (`POST /etl/sync-quakes`) writing to `raw.raw_usgs_events` and PostGIS `clean.fct_quakes`.
- Shared-upstream ASN clustering and 6-hour cooldown helpers in `worker/app/clustering.py` (`POST /detect/cluster-upstreams`), plus unit tests in `worker/tests/test_clustering.py`.
- Same-time-of-day baseline over a 168-hour (7-day) lookback window and telemetry-gap detection (`gap` flag) in `worker/app/detector.py`.
- Automatic resolution of open real incidents once signals recover across healthy buckets.
- Optional `x-api-key` authentication middleware (`BLACKWIRE_API_KEY`) on worker endpoints (excluding `/health`).
- Optional Telegram alert notifications on newly opened incidents.
- `pycountry`-backed `country_iso` mapping for TeleGeography landing points in `scripts/import_cables.py` (1,889 / 1,930 mapped across 177 countries).
- Docker Compose `n8n` service integration (`http://worker:8000`, `x-api-key` forwarding) as the primary local orchestrator.
- `docs/README.md`, `web/README.md`, `LICENSE` (MIT), `.editorconfig`, `CHANGELOG.md`, GitHub CI (`pytest` + `tsc`), and issue/PR templates.

### Changed
- `worker/app/agent.py`: tightened fallback verdict logic so weak evidence returns `INCONCLUSIVE` or `LOCAL_ISP_OR_POWER` rather than defaulting to `SUBSEA_CABLE_FAULT`.
- `worker/app/grader.py` & `worker/app/main.py`: grading now defers failed IODA checks instead of permanently marking incidents `graded`, and `/agent/investigate` no longer marks ongoing outages as `resolved`.
- `web/src/components/DossierDashboard.tsx`: labeled backtest entries as `Simulated`, excluded them from header counters, added plain-English status line, 60-second auto-refresh, hash-based incident links, and map filtering.
- Refreshed `README.md` and all `docs/*.md` specifications to reflect the verified `v0.4.0` architecture and honest limitations.

### Removed
- Removed `.github/workflows/poll.yml` in favor of local Docker Compose `n8n` orchestration so both schedulers do not double-poll Supabase.

## [0.3.0] — 2026-12-23
### Added
- Bounded 5-tool forensic agent (`worker/app/agent.py`) with OpenAI-compatible JSON synthesis and deterministic fault-tree fallback.
- 48-hour grading module (`worker/app/grader.py`) and endpoints (`/demo/seed-incident`, `/agent/investigate`, `/grade/run-48h`).
- Next.js 15 + MapLibre GL frontend in `web/`, deployed on Vercel with light-theme Swiss cartography redesign, `/api/cables` proxy, search/filter controls, WebGL fallback, and retry handling.
- Exported `n8n` starter workflows in `n8n/workflows/`.

## [0.2.0] — 2026-12-23
### Added
- Five read-only forensic tool endpoints in `worker/app/tools.py` and `worker/tests/test_tools.py`.
- Historical IODA backfill script (`scripts/backfill_ioda.py`) with DNS/connect-error retries.

## [0.1.0] — 2026-12-23
### Added
- Initial repository scaffold, Supabase Postgres + PostGIS medallion schema (`sql/001_init_schema.sql`) with read-only RLS on `gold.*`.
- FastAPI worker (`worker/app/`), keyless IODA and RIPEstat clients, zero-LLM MAD Z-score corroboration detector, and TeleGeography cable importer (`scripts/import_cables.py`).
