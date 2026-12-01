# Hackathon submission checklist (P0 — Dec 1, 2026)

## Devnode honesty (poll before paste)

```bash
node scripts/poll-devnode-miner.mjs 6276
```

**Do not paste a static snapshot.** Use live approved / queued / rejected counts from the poll output.

## Anjoman form

1. Open **HACKATHON > Submit** (Season 2) on Anjoman.
2. Paste from [`HACKATHON_SUBMISSION_BLURB.md`](./HACKATHON_SUBMISSION_BLURB.md) — poll **#6276** first; do **not** claim 35/35 approved.
3. Wallets: `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` (+ secondary if form asks).
4. Live URLs: `https://praman-desk.vercel.app` · MCP `/api/mcp` · Judge [`JUDGE.md`](../JUDGE.md) · Demo **`DEMO-PO-011W`**.

## Anjoman app listings (manual)

[`ANJOMAN_LISTING_REFRESH.md`](./ANJOMAN_LISTING_REFRESH.md) — Devnode **#6276**, re-pin tx `0xc9fb68e75f007115…`

## Discord #showcase (one message)

[`DISCORD_SHOWCASE_SINGLE_POST.md`](./DISCORD_SHOWCASE_SINGLE_POST.md)

## Local gates before deploy / re-pin

```bash
node scripts/run-devnode-grader-battery.mjs
npm test
node scripts/verify-production-smoke.mjs
```

Re-pin YAML to latest commit only when all three are green **and** #6276 queue has drained.