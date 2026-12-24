# Contributing to Blackwire

Thanks for helping improve Blackwire. Keep changes small, honest, and easy to verify on a zero-cost CPU-only setup.

## Local Setup

1. Copy `.env.example` to `.env` and fill in your Supabase credentials (leave `LLM_API_KEY=` blank for deterministic mode).
2. Run worker unit tests:
   ```cmd
   cd worker && uv sync && uv run pytest
   ```
3. Run frontend type checks:
   ```cmd
   cd web && npm install && npx tsc --noEmit
   ```

## Branching & Commit Style
- Keep `main` clean and deployable.
- Use concise conventional commits: `feat:`, `fix:`, `docs:`, `chore:`, `test:`, `refactor:`.

## Repository Rules
- **Never commit secrets.** `.env` is ignored; update `.env.example` whenever adding environment variables (use blank defaults for optional keys).
- **Respect free public APIs.** Preserve IODA 2-second sequential pacing and RIPEstat concurrency caps.
- **Keep Bronze immutable.** Never mutate or delete rows in `raw.*`.
- **Keep docs truthful.** If you change a table schema, endpoint, or detection rule, update `docs/SDS.md`, `docs/DATA_PIPELINE.md`, or `docs/AGENT_SPEC.md` in the same PR.
- **Label simulated data clearly.** Demo/backtest rows must set `is_backtest = true` and stay excluded from live counters.

## Pull Request Checklist
Before opening a PR:
- `uv run pytest` passes inside `worker/`
- `npx tsc --noEmit` passes inside `web/` (if UI changed)
- No placeholder verdicts or unverified accuracy claims are added to docs or UI
