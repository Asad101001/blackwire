# Security Policy

## Trust Boundaries
- **Publicly exposed:** Only the Vercel Next.js frontend and Supabase `gold.*` read-only views (protected by Row Level Security).
- **Strictly local / private:** `SUPABASE_SERVICE_ROLE_KEY`, LLM API keys, Telegram tokens, and n8n admin UI (`localhost:5678`).

## Guardrails
- Zero active scanning, packet probing, or intrusive reconnaissance against third-party networks. All telemetry is passive and public.
- Never paste real `.env` values into issues, PRs, or screenshots.
- Report security concerns directly to the repository owner via GitHub.
