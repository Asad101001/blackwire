<div align="center">

# Blackwire

**Automated internet-outage forensics engine.**
Correlates BGP routing signals, active probing, subsea cable geography, and seismic feeds into evidence-backed fault trees — then grades its own guesses 48 hours later.

<p>
  <img alt="Status" src="https://img.shields.io/badge/status-week%201%20build-0ea5e9?style=for-the-badge" />
  <img alt="Orchestrator" src="https://img.shields.io/badge/n8n-local%20cron-ea4b71?style=for-the-badge&logo=n8n&logoColor=white" />
  <img alt="Worker" src="https://img.shields.io/badge/FastAPI-Python%203.11-009688?style=for-the-badge&logo=fastapi&logoColor=white" />
  <img alt="Database" src="https://img.shields.io/badge/Supabase-Postgres%20%2B%20PostGIS-3ecf8e?style=for-the-badge&logo=supabase&logoColor=white" />
  <img alt="Frontend" src="https://img.shields.io/badge/Vercel-Next.js%20%2B%20MapLibre-000000?style=for-the-badge&logo=vercel&logoColor=white" />
  <img alt="Cost" src="https://img.shields.io/badge/infra%20cost-%240%2Fmo-22c55e?style=for-the-badge" />
</p>

<p>
  <a href="docs/PRD.md">PRD</a> •
  <a href="docs/SRS.md">SRS</a> •
  <a href="docs/SDS.md">SDS</a> •
  <a href="docs/ARCHITECTURE.md">Architecture</a> •
  <a href="docs/DATA_PIPELINE.md">ETL Pipeline</a> •
  <a href="docs/AGENT_SPEC.md">Agent Spec</a> •
  <a href="docs/RUNBOOK.md">Runbook</a> •
  <a href="docs/ROADMAP.md">Roadmap</a>
</p>

</div>

## Why Blackwire?

Public outage dashboards usually stop at *"traffic dropped."* Blackwire goes one layer deeper: it separates routine nighttime dips from **corroborated network failures**, traces whether affected ASNs share an upstream provider or coastal subsea cable corridor, runs a **bounded 5-tool AI investigator** strictly on real anomalies, and keeps a **public accuracy scorecard** by checking back 48 hours later against delayed ground truth.

| Capability | Typical Dashboard | Blackwire |
| :--- | :--- | :--- |
| **Detection** | Single-signal threshold | Multi-signal MAD Z-score + corroboration gate (**0 LLM calls**) |
| **Topology** | Flat country label | RIPEstat upstream ASN graph + TeleGeography subsea cables (PostGIS) |
| **Investigation** | Manual or LLM wrapper | Bounded 5-tool agent with mandatory `contradicting_evidence` |
| **Uncertainty** | Forced label | Explicit `INCONCLUSIVE` verdict when signals conflict |
| **Accountability** | Fire and forget | Automated 48-hour grading loop against IODA `gtr` & Cloudflare `VERIFIED` |

## System Architecture

```mermaid
flowchart LR
    classDef local fill:#0f172a,stroke:#38bdf8,stroke-width:2px,color:#f8fafc
    classDef agent fill:#3b0764,stroke:#c084fc,stroke-width:2px,color:#faf5ff
    classDef cloud fill:#052e16,stroke:#4ade80,stroke-width:2px,color:#f0fdf4
    classDef ext fill:#1e293b,stroke:#94a3b8,stroke-width:1px,color:#e2e8f0

    subgraph EXT["Public Telemetry (Free / Mostly Keyless)"]
        IODA["IODA API
bgp / ping-24 / merit-nt / gtr"]:::ext
        RIPE["RIPEstat API
routing-status / asn-neighbours"]:::ext
        RADAR["Cloudflare Radar
outage annotations"]:::ext
        GEO["TeleGeography + USGS
subsea cables & quakes"]:::ext
    end

    subgraph LOCAL["Local Machine (Windows 11 / CPU Only)"]
        N8N["n8n Orchestrator
15m / 60m / weekly / 48h cron"]:::local
        PY["FastAPI ETL Worker
normalize + MAD Z-score + cluster"]:::local
        AG["Forensic Agent
max 5 tools + 1 JSON pass"]:::agent
    end

    subgraph CLOUD["Always-On Free Tier"]
        SB[("Supabase
Postgres + PostGIS
raw / clean / gold")]:::cloud
        VC["Vercel (Next.js)
Dark Map + Case Files
+ Scorecard"]:::cloud
    end

    IODA & RIPE & RADAR & GEO --> PY
    N8N -->|"Scheduled triggers"| PY
    PY -->|"Bronze -> Silver -> Gold"| SB
    PY -->|"Corroborated incident"| N8N
    N8N -->|"Top 1% only (cap 10/day)"| AG
    AG <-->|"5 read-only tool calls"| PY
    AG -->|"Fault tree + verdict"| SB
    SB -->|"Read-only RLS (anon)"| VC
```

## Medallion ETL & Forensic Pipeline

```mermaid
flowchart TD
    classDef bronze fill:#451a03,stroke:#f59e0b,stroke-width:2px,color:#fffbeb
    classDef silver fill:#0c4a6e,stroke:#38bdf8,stroke-width:2px,color:#f0f9ff
    classDef gold fill:#4c1d95,stroke:#a78bfa,stroke-width:2px,color:#f5f3ff
    classDef gate fill:#7f1d1d,stroke:#f87171,stroke-width:2px,color:#fef2f2
    classDef ok fill:#14532d,stroke:#4ade80,stroke-width:2px,color:#f0fdf4

    A["Raw API Payloads
(IODA, RIPEstat, Radar, USGS)"]:::bronze --> B["clean.fct_signals_5m
UTC 5m buckets, NULL not 0"]:::silver
    B --> C["Trailing 14-day
Same-Hour-of-Week MAD Z-score"]:::silver
    C --> D{"Corroboration Gate
>= 2 signals OR > 60% drop?"}:::gate
    D -- "No (99% of intervals)" --> E["Quiet — 0 LLM calls"]:::ok
    D -- "Yes" --> F["RIPEstat Upstream Clustering
+ 6h Cooldown Dedup"]:::gold
    F --> G["gold.incidents
(status = open)"]:::gold
    G --> H["Bounded Agent
(5 tools -> fault tree JSON)"]:::gold
    H --> I["gold.case_files
(verdict + confidence + trace)"]:::gold
```

## The 48-Hour Self-Grading Loop

```mermaid
sequenceDiagram
    autonumber
    participant N8N as n8n Scheduler
    participant PY as FastAPI Worker
    participant AG as Forensic Agent
    participant SB as Supabase (gold.*)
    participant GT as IODA gtr + Radar VERIFIED

    N8N->>PY: Poll watchlist (every 15m)
    PY->>SB: Open corroborated incident
    N8N->>AG: Investigate incident (max 10/day)
    AG->>PY: Call up to 5 read-only tools
    AG->>SB: Save verdict + supporting/contradicting clues
    Note over N8N,GT: 48 hours later...
    N8N->>PY: Trigger daily grading job
    PY->>GT: Fetch delayed confirmation signals
    PY->>SB: Record hit / partial / miss in gold.scorecard
```

## Verdict Taxonomy

| Verdict | Signal Signature |
| :--- | :--- |
| ![Subsea](https://img.shields.io/badge/SUBSEA__CABLE__FAULT-0284c7?style=flat-square) | Multi-country corridor dip, low cable redundancy, optional coastal quake |
| ![Transit](https://img.shields.io/badge/UPSTREAM__TRANSIT__OUTAGE-d97706?style=flat-square) | 3+ unrelated ASNs drop together sharing a common upstream provider |
| ![Local](https://img.shields.io/badge/LOCAL__ISP__OR__POWER-65a30d?style=flat-square) | Isolated ASN drop while competing networks in the same country stay green |
| ![Shutdown](https://img.shields.io/badge/SUSPECTED__SHUTDOWN-dc2626?style=flat-square) | Abrupt synchronized country-wide drop across independent carriers |
| ![Hijack](https://img.shields.io/badge/BGP__ROUTE__LEAK__OR__HIJACK-9333ea?style=flat-square) | Anomalous origin-ASN shift rather than pure route withdrawal |
| ![Inconclusive](https://img.shields.io/badge/INCONCLUSIVE-64748b?style=flat-square) | Conflicting, delayed, or insufficient evidence (never guess) |

## Repository Structure

```text
blackwire/
  docs/                  # PRD, SRS, SDS, Architecture, ETL, Agent, Runbook, Roadmap
  sql/
    001_init_schema.sql  # Supabase Postgres + PostGIS medallion schema & RLS
  worker/
    app/
      clients/
        ioda.py          # Keyless IODA client (1 req / 2s pacing, 31d chunking)
        ripestat.py      # Keyless RIPEstat client (sourceapp, neighbours, routing)
      config.py          # Pydantic settings from .env
      detector.py        # Zero-LLM MAD Z-score + corroboration gate
      main.py            # FastAPI endpoints for n8n orchestration
    tests/
      test_detector.py   # Unit tests for lag handling, gating, and MAD scoring
    Dockerfile           # Lightweight CPU-only image with uv
    pyproject.toml       # Python 3.11+ dependencies
  scripts/
    import_cables.py     # TeleGeography GeoJSON -> PostGIS loader
  n8n/workflows/         # Exported local n8n workflow JSONs
  web/src/               # Next.js + MapLibre GL frontend (Vercel)
  docker-compose.yml     # Local n8n + FastAPI worker
  .env.example           # Environment template (no real secrets)
```

## Quickstart (Week 1)

1. Copy `.env.example` to `.env` and fill in your Supabase project URL and service role key.
2. Enable **PostGIS** in Supabase and run `sql/001_init_schema.sql` in the SQL Editor.
3. Run the worker tests locally with `uv`:
   ```cmd
   cd worker && uv sync && uv run pytest
   ```
4. Import TeleGeography subsea cables into PostGIS:
   ```cmd
   uv run python ../scripts/import_cables.py
   ```
5. Start local n8n + FastAPI worker:
   ```cmd
   cd .. && docker compose up -d --build
   ```

See [docs/RUNBOOK.md](docs/RUNBOOK.md) for Windows 11 troubleshooting and safe full-reprocess steps.

## Honest Scope & Limits

- Tracks macroscopic network visibility only — never individual homes or offices.
- Missing upstream telemetry is never treated as an all-clear (`NULL != 0`).
- Automated verdicts are **evidence-backed hypotheses**, never legal or political proof.
- Public news feeds (GDELT) are noisy and used strictly as secondary clues.

## License

MIT
