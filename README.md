<div align="center">

# Blackwire

**Automated internet-outage forensics engine.**
Correlates BGP routing signals, active probing, subsea cable geography, and seismic feeds into evidence-backed fault trees — then tracks incidents through recovery and grading.

<p>
  <a href="https://blackwire-nine.vercel.app/"><img alt="Live Demo" src="https://img.shields.io/badge/Live%20Demo-Vercel-0284c7?style=for-the-badge&logo=vercel&logoColor=white" /></a>
  <img alt="Version" src="https://img.shields.io/badge/worker-v0.4.0-0f172a?style=for-the-badge" />
  <img alt="Orchestrator" src="https://img.shields.io/badge/n8n-Docker%20Compose-ea4b71?style=for-the-badge&logo=n8n&logoColor=white" />
  <img alt="Database" src="https://img.shields.io/badge/Supabase-Postgres%20%2B%20PostGIS-3ecf8e?style=for-the-badge&logo=supabase&logoColor=white" />
  <img alt="Tests" src="https://img.shields.io/badge/pytest-20%20passing-22c55e?style=for-the-badge&logo=pytest&logoColor=white" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-64748b?style=for-the-badge" />
</p>

<p>
  <a href="https://blackwire-nine.vercel.app/">Live Dashboard</a> •
  <a href="docs/README.md">Docs Hub</a> •
  <a href="docs/ARCHITECTURE.md">Architecture</a> •
  <a href="docs/DATA_PIPELINE.md">ETL Pipeline</a> •
  <a href="docs/AGENT_SPEC.md">Agent Spec</a> •
  <a href="docs/RUNBOOK.md">Runbook</a> •
  <a href="docs/ROADMAP.md">Roadmap</a>
</p>

</div>

## Why Blackwire?

Public outage dashboards usually stop at *"traffic dropped."* Blackwire goes deeper: it compares each signal against its own **same-time-of-day baseline** (7-day window), flags **telemetry gaps** instead of silently ignoring missing data, checks nearby subsea cables and M4.5+ earthquakes, and produces a structured hypothesis with explicit **supporting and contradicting evidence**.

| Capability | Typical Dashboard | Blackwire (`v0.4.0`) |
| :--- | :--- | :--- |
| **Detection** | Single-signal threshold | Multi-signal MAD Z-score + gap-aware corroboration gate (**0 LLM calls**) |
| **Topology** | Flat country label | TeleGeography subsea cables (`715` routes, `1,889/1,930` landing points mapped in PostGIS) |
| **Investigation** | Manual triage or LLM wrapper | Bounded 5-tool runner with deterministic fault-tree fallback & mandatory `contradicting_evidence` |
| **Uncertainty** | Forced label | Explicit `INCONCLUSIVE` verdict when evidence conflicts or external feeds fail |
| **Auditability** | Black box | Append-only `raw.*` payloads, `raw.pipeline_runs` logs, and `trace_json` per case |

## Project Status (`v0.4.0`)

| Component | Status | Notes |
| :--- | :--- | :--- |
| Medallion schema (`raw` / `clean` / `gold`) | **Live** | Supabase Postgres + PostGIS; read-only RLS on `gold.*` |
| Subsea cable & landing-point loader | **Live** | `715` cables, `1,930` landing points (`1,889` mapped across `177` countries) |
| Local `n8n` + FastAPI Docker stack | **Live** | Both workflows execute green (`Poll`: ~1m 53s, `Grade`: ~326ms) |
| IODA polling (`PK, EG, SD, NG, IR, TO, VN, LB`) | **Live** | 7-day window (`bgp`, `ping-slash24`, `merit-nt`), `5,043` buckets/country |
| Light-theme Next.js + MapLibre dashboard | **Live** | Deployed on Vercel with live cable overlay, filters, auto-refresh, and `Simulated` labels |
| Worker unit tests | **Passing** | `20/20` passing in `worker/tests/` |
| Optional LLM synthesis | **Ready** | Falls back cleanly to deterministic fault-tree rules when `LLM_API_KEY` is blank |
| Upstream ASN clustering | **Library / API** | Implemented (`POST /detect/cluster-upstreams`); not yet wired into country poll cycle |
| Independent grading (Cloudflare Radar) | **Planned** | Current 48h grader checks IODA outage events (not yet independent ground truth) |
| Historical outage replay & signal charts | **Planned** | Tracked in [docs/ROADMAP.md](docs/ROADMAP.md) |

## System Architecture

```mermaid
flowchart LR
    classDef local fill:#0f172a,stroke:#38bdf8,stroke-width:2px,color:#f8fafc
    classDef cloud fill:#052e16,stroke:#4ade80,stroke-width:2px,color:#f0fdf4
    classDef ext fill:#1e293b,stroke:#94a3b8,stroke-width:1px,color:#e2e8f0

    subgraph EXT["Public Telemetry (Passive / Keyless)"]
        IODA["IODA API v2
bgp / ping-slash24 / merit-nt"]:::ext
        RIPE["RIPEstat API
routing-status / asn-neighbours"]:::ext
        USGS["USGS Earthquakes
M4.5+ GeoJSON"]:::ext
        GEO["TeleGeography + GDELT
subsea cables & news"]:::ext
    end

    subgraph LOCAL["Local Docker Compose (CPU Only)"]
        N8N["n8n Orchestrator (:5678)
15m poll / daily 48h grade"]:::local
        PY["FastAPI Worker (:8000)
ETL + MAD detector + 5 tools
+ bounded agent fallback"]:::local
    end

    subgraph CLOUD["Always-On Free Tier"]
        SB[("Supabase
Postgres + PostGIS
raw / clean / gold")]:::cloud
        VC["Vercel (Next.js 15)
Light MapLibre UI
Case Dossiers"]:::cloud
    end

    IODA & RIPE & USGS & GEO --> PY
    N8N -->|"http://worker:8000 + x-api-key"| PY
    PY -->|"Bronze -> Silver -> Gold"| SB
    SB -->|"Read-only RLS (anon)"| VC
```

## Detection & Forensic Flow

```mermaid
flowchart TD
    classDef bronze fill:#451a03,stroke:#f59e0b,stroke-width:2px,color:#fffbeb
    classDef silver fill:#0c4a6e,stroke:#38bdf8,stroke-width:2px,color:#f0f9ff
    classDef gold fill:#4c1d95,stroke:#a78bfa,stroke-width:2px,color:#f5f3ff
    classDef gate fill:#7f1d1d,stroke:#f87171,stroke-width:2px,color:#fef2f2
    classDef ok fill:#14532d,stroke:#4ade80,stroke-width:2px,color:#f0fdf4

    A["Raw API Payloads
(IODA, USGS)"]:::bronze --> B["clean.fct_signals_5m
UTC 5m buckets, NULL != 0"]:::silver
    B --> C["7-day Same-Time-of-Day
MAD Z-score + gap check"]:::silver
    C --> D{"Corroboration Gate
>= 2 signals, gap+drop,
or >= 60% country drop?"}:::gate
    D -- "No" --> E["Auto-resolve recovered open
incidents; 0 LLM calls"]:::ok
    D -- "Yes" --> F["6h Cooldown Dedup
+ gold.incidents (open)"]:::gold
    F --> G["5 Read-Only Tools
+ LLM or Deterministic Verdict"]:::gold
    G --> H["gold.case_files
(verdict, confidence, trace)"]:::gold
    H --> I["Optional Telegram Alert
+ 48h Grading Retry Loop"]:::gold
```

## Verdict Taxonomy

| Verdict | Signal Signature |
| :--- | :--- |
| ![Subsea](https://img.shields.io/badge/SUBSEA__CABLE__FAULT-0284c7?style=flat-square) | Correlated neighbors + coastal cable presence/low redundancy + optional nearby quake |
| ![Transit](https://img.shields.io/badge/UPSTREAM__TRANSIT__OUTAGE-d97706?style=flat-square) | ASN drop with low upstream diversity or shared failing upstream provider |
| ![Local](https://img.shields.io/badge/LOCAL__ISP__OR__POWER-65a30d?style=flat-square) | Isolated drop with seismic feed healthy/clear and neighboring countries unaffected |
| ![Shutdown](https://img.shields.io/badge/SUSPECTED__SHUTDOWN-dc2626?style=flat-square) | Reserved taxonomy for abrupt synchronized multi-carrier drops |
| ![Hijack](https://img.shields.io/badge/BGP__ROUTE__LEAK__OR__HIJACK-9333ea?style=flat-square) | Reserved taxonomy for anomalous origin-ASN shifts |
| ![Inconclusive](https://img.shields.io/badge/INCONCLUSIVE-64748b?style=flat-square) | Conflicting, unavailable, or insufficient evidence (never force a guess) |

## Repository Structure

```text
blackwire/
  docs/                          # PRD, SRS, SDS, Architecture, ETL, Agent, Runbook, Roadmap
  sql/
    001_init_schema.sql          # Supabase Postgres + PostGIS schema, grants & RLS
  worker/
    app/
      clients/
        ioda.py                  # Keyless IODA client (pacing + retries)
        ripestat.py              # Keyless RIPEstat client (sourceapp=blackwire)
      agent.py                   # Bounded 5-tool runner + LLM / deterministic fallback
      clustering.py              # Shared-upstream clustering + 6h cooldown matcher
      config.py                  # Pydantic settings (.env loader)
      detector.py                # Zero-LLM MAD Z-score, gap flag & corroboration gate
      grader.py                  # 48h grading helper (deferred retry on API failure)
      main.py                    # FastAPI app (v0.4.0) + optional x-api-key middleware
      pipeline.py                # Bronze->Silver->Gold cycle, USGS sync, Telegram alerts
      tools.py                   # 5 read-only forensic tool functions
    tests/                       # 20 unit tests across 5 files
    Dockerfile                   # Lightweight CPU-only image with uv
    pyproject.toml               # Python 3.11+ dependencies
  scripts/
    backfill_ioda.py             # Chunked historical IODA backfill with retries
    import_cables.py             # TeleGeography GeoJSON -> PostGIS + pycountry ISO mapping
    seed_showcase.py             # Optional labeled demo data (is_backtest=true)
  n8n/workflows/
    01_poll_worker_health_and_ioda.json
    02_daily_grading_48h.json
  web/                           # Next.js 15 + MapLibre GL frontend (Vercel)
  docker-compose.yml             # Local n8n (:5678) + FastAPI worker (:8000)
  .github/workflows/ci.yml       # Automated pytest + tsc checks on push/PR
  .env.example                   # Environment template (blank defaults, no secrets)
```

## Quickstart (Windows 11 / Docker)

1. Copy `.env.example` to `.env` and fill in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Leave `LLM_API_KEY=` blank to use deterministic fault-tree rules.
2. Enable **PostGIS** in Supabase and run `sql/001_init_schema.sql` in the SQL Editor.
3. Run tests and import TeleGeography subsea cables:
   ```cmd
   cd worker && uv sync && uv run pytest && uv run python ../scripts/import_cables.py && cd ..
   ```
4. Start local **n8n** + **FastAPI worker**:
   ```cmd
   docker compose up --build -d
   curl http://127.0.0.1:8000/health
   ```
5. Open `http://localhost:5678`, complete owner setup, import both JSON files from `n8n/workflows/`, test once, and toggle **Active** ON.

Pause anytime to free RAM with `docker compose stop` (resume with `docker compose start`). See [docs/RUNBOOK.md](docs/RUNBOOK.md) for SQL health checks and troubleshooting.

## Honest Scope & Limitations

- Tracks macroscopic network visibility only — never individual homes or offices.
- Missing upstream telemetry is preserved as `NULL` and flagged as a gap when paired with a drop — never treated as an all-clear.
- Demo entries created by `scripts/seed_showcase.py` are labeled **`Simulated`** and excluded from live counters.
- Without `LLM_API_KEY`, case dossiers use deterministic fault-tree rules (clearly reflected in `summary` and `trace_json`).
- Current 48h grading queries IODA outage events; independent evaluation against Cloudflare Radar is planned next.
- Local `n8n` polling pauses when Docker is stopped; the Vercel dashboard and Supabase stay online 24/7.

## License

[MIT](LICENSE)
