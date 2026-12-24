# Roadmap

## MVP (Weeks 1–4) — Completed (`v0.4.0`)

- [x] Supabase Postgres + PostGIS medallion schema (`raw`, `clean`, `gold`) with read-only RLS.
- [x] TeleGeography cable importer (`715` cables, `1,930` landing points, `1,889` mapped to `country_iso`).
- [x] Keyless IODA & RIPEstat clients with retry handling and historical backfill script.
- [x] Zero-LLM MAD Z-score detector, 7-day same-time-of-day baseline, telemetry-gap handling, and auto-resolve.
- [x] End-to-end `POST /pipeline/run-cycle`, USGS M4.5+ sync, `raw.pipeline_runs` audit log, and clustering library.
- [x] Bounded 5-tool forensic agent with deterministic fallback and deferred 48h grading retry.
- [x] Local Docker Compose `n8n` + FastAPI worker verified end-to-end (`20/20` pytest passing).
- [x] Light-theme Next.js 15 + MapLibre GL dashboard live on Vercel (`Simulated` labels, map filters, auto-refresh, hash links).
- [x] Repo polish: MIT `LICENSE`, `.editorconfig`, CI workflow (`pytest` + `tsc`), `CHANGELOG.md`, updated docs.

## Phase 2 — Credibility & Depth (Next)

- [ ] **Real outage replay:** Replay documented events (e.g., Tonga 2022, Red Sea 2024) through the detector with reproducible benchmarks.
- [ ] **Independent evaluation:** Ingest Cloudflare Radar `VERIFIED` outage annotations and publish precision, recall, and detection delay (replacing IODA self-grading).
- [ ] **Incident signal charts:** Plot 5-minute signal series vs. same-time-of-day baseline inside the case dossier.
- [ ] **Pakistan-first ASN polling:** Poll major PK ASNs (e.g., PTCL, Transworld, Nayatel) and wire `find_shared_upstream_clusters` into the live poll cycle.
- [ ] **Async DB hygiene:** Move synchronous Supabase calls off the FastAPI event loop via `asyncio.to_thread`.
- [ ] **Optional cloud scheduler:** Re-introduce a `uv`-based scheduled cloud job if 24/7 polling is needed with Docker turned off.
- [ ] **Remaining cable aliases:** Map the final 41 small-territory landing points in `scripts/import_cables.py`.
