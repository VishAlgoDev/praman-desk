# Hackathon submission checklist (P0; freeze 2026-12-03T23:59:59 UTC)

## Devnode honesty (poll before paste)

```bash
node scripts/poll-devnode-miner.mjs 6314
```

**Do not paste a static snapshot.** Use live approved / queued / rejected counts from the poll output (`#6314`, pin `6f59dd5`, tx `0x5ecbe77b44f2b9661c51992c361c5243672b4695b847523260c2f3f9d81a07ce`, block `12264839`).

## Anjoman form

1. Open **HACKATHON > Submit** (`https://anjoman.ai/dashboard/submit`, Season 2) on Anjoman.
2. Paste from [`HACKATHON_SUBMISSION_BLURB.md`](./HACKATHON_SUBMISSION_BLURB.md) — poll **#6314** first; do **not** claim 35/35 approved unless Devnode confirms it. Track 3 Apps requires a **2–5 min Demo video link**.
3. Wallets: `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` (+ secondary if form asks).
4. Live URLs: `https://praman-desk.vercel.app` · MCP `/api/mcp` · Judge [`JUDGE.md`](../JUDGE.md) · Demo **`DEMO-PO-011W`**.

## Anjoman app listings (manual)

[`ANJOMAN_LISTING_REFRESH.md`](./ANJOMAN_LISTING_REFRESH.md) — Devnode **#6314**, pin `6f59dd5`, tx `0x5ecbe77b44f2b9661c51992c361c5243672b4695b847523260c2f3f9d81a07ce`

## Discord #showcase (one message)

[`DISCORD_SHOWCASE_SINGLE_POST.md`](./DISCORD_SHOWCASE_SINGLE_POST.md)

## Local gates before deploy / re-pin

```bash
node scripts/run-devnode-grader-battery.mjs
npm test
node scripts/verify-production-smoke.mjs
```

Re-pin YAML to latest commit only when all three are green **and** the #6314 queue has drained.