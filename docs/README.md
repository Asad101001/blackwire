# Blackwire Documentation

All specifications reflect the current `v0.4.0` implementation and clearly distinguish **live** capabilities from **planned** Phase 2 work.

| Document | Purpose |
| :--- | :--- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System topology, Docker/Supabase/Vercel boundaries, polling cadences, failure modes |
| [DATA_PIPELINE.md](DATA_PIPELINE.md) | Bronze -> Silver -> Gold ETL rules, API pacing, idempotency keys, `country_iso` mapping |
| [AGENT_SPEC.md](AGENT_SPEC.md) | Read-only 5-tool interface, verdict taxonomy, deterministic fallback, JSON schema |
| [RUNBOOK.md](RUNBOOK.md) | Windows 11 + Docker Compose setup, n8n import, SQL health checks, troubleshooting |
| [ROADMAP.md](ROADMAP.md) | Completed Weeks 1–4 MVP milestones and prioritized Phase 2 upgrades |
| [PRD.md](PRD.md) | Product problem, vision, scope, and non-goals |
| [SRS.md](SRS.md) | Functional & non-functional requirements mapped to implementation status |
| [SDS.md](SDS.md) | Algorithms, database model, cooldown dedup, RLS, and grading loop design |
