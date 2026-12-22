# Build Roadmap (4-Week MVP)

## Week 1 — Foundation & Backfill
- [ ] Apply `sql/001_init_schema.sql` to Supabase (PostGIS enabled).
- [ ] Write `scripts/import_cables.py` to load TeleGeography GeoJSON into `clean.dim_cables` & `clean.dim_landing_points`.
- [ ] Build FastAPI IODA + RIPEstat extractor writing unmodified JSON to `raw.*`.
- [ ] Backfill 8 documented historical outages (chunked <= 31 days per IODA request).
- **Exit Criteria:** `raw.*` and `clean.fct_signals_5m` populated cleanly with zero duplicate rows.

## Week 2 — Detection & Topology Clustering
- [ ] Implement rolling 14-day same-hour-of-week MAD Z-score detector in Python.
- [ ] Add corroboration gate (>= 2 signals OR > 60% single country drop) + 6-hour cooldown.
- [ ] Add RIPEstat `asn-neighbours` blast-radius clustering.
- [ ] Run detector **blind** across all 8 backfilled outages.
- **Exit Criteria:** Backfilled outages trigger cleanly with zero flapping duplicates and zero LLM calls.

## Week 3 — Agent & n8n Orchestration
- [ ] Expose the 5 deterministic Python tools behind FastAPI `/tools/*`.
- [ ] Implement bounded agent runner (max 5 tool calls, strict JSON contract, `INCONCLUSIVE` fallback).
- [ ] Wire local n8n cron workflows: 15m IODA, 60m Radar/USGS, weekly topology, daily 48h grading loop.
- [ ] Export workflows to `n8n/workflows/`.
- **Exit Criteria:** End-to-end incident detection -> investigation -> scorecard update runs hands-free.

## Week 4 — Public Dashboard & Launch
- [ ] Build Next.js + MapLibre GL frontend on Vercel reading `gold.*` via Supabase anon key.
- [ ] Add dark basemap, subsea cable layer, pulsing incident pins, multi-signal chart, and fault-tree card.
- [ ] Add public accuracy scorecard and `last_synced_at` pipeline status badge.
- [ ] Publish benchmark results (8 blind historical outages) for LinkedIn post.
- **Exit Criteria:** Live public Vercel URL stays online with laptop powered off.
