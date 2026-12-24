## Summary
- 

## Checklist
- [ ] No secrets, `.env` files, or real keys included
- [ ] `cd worker && uv run pytest` passes
- [ ] `cd web && npx tsc --noEmit` passes (if web files changed)
- [ ] Docs updated if schemas, API routes, or workflows changed
- [ ] `raw.*` tables remain append-only and free API pacing rules are preserved
