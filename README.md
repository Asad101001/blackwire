# Blackwire

Automated internet-outage forensics engine. Blackwire monitors country- and ASN-level connectivity signals, detects corroborated routing anomalies using deterministic statistics, traces upstream transit and subsea cable topology, and dispatches a bounded AI investigator to produce evidence-backed fault trees. Every verdict is revisited 48 hours later and graded against delayed ground-truth signals.

> **Status:** Architecture & specification scaffold. Not yet deployed.

## Why Blackwire Exists

Public outage dashboards tell you *that* traffic dropped. They rarely tell you *why* or track whether their early hypothesis held up once the dust settled.

Blackwire fuses four independent layers:
1. **Routing & active-probing signals** (IODA + Cloudflare Radar)
2. **Logical topology** (RIPEstat `asn-neighbours` and announced prefixes)
3. **Physical topology & triggers** (TeleGeography subsea cables + USGS seismic feed)
4. **Delayed ground truth** (Google Transparency Report via IODA `gtr` + Cloudflare `VERIFIED` annotations)

Over 95% of ingestion, normalization, deduplication, and anomaly detection runs deterministically in Python and Postgres/PostGIS. An LLM agent wakes up only for corroborated outages to investigate competing hypotheses, cite exact tool outputs, and return `INCONCLUSIVE` when evidence conflicts.

## Architecture at a Glance

```text
Local Laptop (Windows / Docker / uv)
  n8n (Cron + Webhooks + 48h Grading Loop)
    -> Python FastAPI Worker (ETL + Anomaly Math + 5 Forensic Tools)
    -> Bounded Investigator Agent (max 5 tool calls, 1 synthesis pass)
         |
         v
Cloud Free Tier (Always-On)
  Supabase (Postgres + PostGIS: raw / clean / gold schemas, read-only RLS)
    -> Vercel (Next.js + MapLibre GL: Dark Map, Cable Layer, Case Files, Scorecard)
```

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| [docs/PRD.md](docs/PRD.md) | Product vision, target audience, MVP scope, non-goals, and backtest plan |
| [docs/SRS.md](docs/SRS.md) | Functional & non-functional requirements, external API contracts, and limits |
| [docs/SDS.md](docs/SDS.md) | System design, medallion schema, MAD Z-score detection, clustering, and RLS |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Component boundaries, polling cadences, and failure-mode mitigations |
| [docs/DATA_PIPELINE.md](docs/DATA_PIPELINE.md) | Bronze -> Silver -> Gold ETL spec, windowing, lag handling, and backfill |
| [docs/AGENT_SPEC.md](docs/AGENT_SPEC.md) | Tool schemas, verdict taxonomy, evidence contract, and hallucination guards |
| [docs/RUNBOOK.md](docs/RUNBOOK.md) | Windows 11 local setup, Docker/uv operation, monitoring, and troubleshooting |
| [docs/ROADMAP.md](docs/ROADMAP.md) | 4-week phased build plan with exit criteria and public proof milestone |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Repository conventions, commit hygiene, and documentation rules |
| [SECURITY.md](SECURITY.md) | Threat model, secret handling, public read-only guarantees, and disclosure |

## Repository Structure

```text
blackwire/
  docs/                  # PRD, SRS, SDS, Architecture, ETL, Agent, Runbook, Roadmap
  sql/                   # Supabase Postgres + PostGIS migrations
  worker/
    app/                 # FastAPI ETL worker, anomaly detector, and agent tools
    tests/               # Unit tests and backtest fixtures
  n8n/
    workflows/           # Exported local n8n workflow JSONs
  web/
    src/                 # Next.js + MapLibre GL frontend deployed on Vercel
  scripts/               # One-off backfill and cable GeoJSON import scripts
  docker-compose.yml     # Local n8n + worker stack (zero GPU required)
  .env.example           # Environment variable template (no real secrets)
```

## Free-Tier Stack

- **Orchestrator:** Local n8n (`docker-compose` or `npx n8n`)
- **ETL & Math Worker:** Python 3.11+, FastAPI, `uv`, `httpx`, `pandas`/`numpy`
- **Database:** Supabase Free Tier (Postgres + PostGIS)
- **Frontend:** Next.js on Vercel Hobby Tier + MapLibre GL
- **LLM:** Free-tier API or small local model (invoked only on corroborated incidents)

## Quickstart (Planned)

1. Copy `.env.example` to `.env` and fill in your Supabase credentials and LLM key.
2. Apply `sql/001_init_schema.sql` in the Supabase SQL Editor (ensure the `postgis` extension is enabled).
3. Start local services:
   ```powershell
   docker compose up -d
   ```
4. Import your n8n workflows from `n8n/workflows/` and run the initial historical backfill from `scripts/`.

See [docs/RUNBOOK.md](docs/RUNBOOK.md) for detailed Windows setup and operational guardrails.

## Honest Limitations

- Blackwire describes macroscopic network visibility, not individual home/office connectivity.
- Missing upstream telemetry is never an all-clear.
- Automated classifications are **hypotheses with cited evidence**, never proof of intent or attribution.
- Public news feeds (GDELT) are noisy and used strictly as secondary corroboration.

## License

MIT (add a `LICENSE` file when publishing).
