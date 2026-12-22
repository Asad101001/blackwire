# Contributing to Blackwire

## Branching & Commits
- Keep `main` clean and deployable.
- Use concise conventional commit messages (`feat:`, `fix:`, `docs:`, `chore:`).

## Rules of the Repo
- **Never commit secrets.** `.env` is ignored; keep `.env.example` updated when adding keys.
- **Respect free APIs.** Do not remove IODA 2-second pacing or RIPEstat concurrency caps.
- **Keep Bronze immutable.** Never mutate rows in `raw.*`.
- **Keep docs truthful.** When changing schemas or tool contracts, update `docs/SDS.md` or `docs/AGENT_SPEC.md` in the same commit.
