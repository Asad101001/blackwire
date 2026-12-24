# Security Policy

## Trust Boundaries

| Surface | Exposure | Protection |
| :--- | :--- | :--- |
| Vercel Next.js dashboard | Public | Uses only `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| Supabase `gold.*` tables | Public (read-only) | Row Level Security: `SELECT` only for `anon`, zero write policies |
| Supabase `raw.*` & `clean.*` | Private | Restricted to `service_role`; no `anon` access |
| FastAPI worker (`:8000`) | Local (`127.0.0.1`) | Optional `x-api-key` middleware via `BLACKWIRE_API_KEY` (except `/health`) |
| n8n UI (`:5678`) | Local (`127.0.0.1`) | Owner account setup + basic-auth env vars |
| `.env` credentials | Local only | Gitignored; never committed or bundled into Vercel |

## Operational Guardrails
- **Passive telemetry only:** Blackwire performs zero active scanning, packet probing, or intrusive reconnaissance against third-party networks.
- **Worker exposure:** If you ever bind the FastAPI worker beyond `127.0.0.1` or deploy it to a remote host, set a strong random `BLACKWIRE_API_KEY` in `.env`.
- **Key hygiene:** Never paste real `SUPABASE_SERVICE_ROLE_KEY`, `LLM_API_KEY`, or `TELEGRAM_BOT_TOKEN` values into issues, PRs, screenshots, or chat logs. If a key is ever exposed, rotate it immediately in the provider dashboard.

## Reporting a Vulnerability
Please report security issues privately to the repository owner via GitHub rather than opening a public issue.
