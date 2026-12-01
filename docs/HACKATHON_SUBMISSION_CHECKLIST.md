# Hackathon submission checklist (P0 — Dec 1, 2026)

## Devnode honesty (poll before paste)

```bash
node scripts/poll-devnode-miner.mjs 6276
```

**Current snapshot:** 28 approved · 4 rejected · 3 queued · 0 yaml warnings  
**Rejections:** VENDOR 2/5, WASH 1/5, URL_SCAN 0/2, CVE 0/2 (re-pin **#6270+** after grader battery green)

## Anjoman form

1. Open Season II closing form (Tracks 01–03).
2. Paste from [`HACKATHON_SUBMISSION_BLURB.md`](./HACKATHON_SUBMISSION_BLURB.md) — **do not** claim 35/35 approved.
3. Wallets: `0x98021b20Efdb7ae2C57366010a6E0fDE207b4466` (+ secondary if form asks).
4. Live URLs: `https://praman-desk.vercel.app` · MCP `/api/mcp` · Judge [`JUDGE.md`](../JUDGE.md) · Demo **`DEMO-PO-011W`**.

## Anjoman app listings (manual)

[`ANJOMAN_LISTING_REFRESH.md`](./ANJOMAN_LISTING_REFRESH.md) — Devnode **#6269**, tx `0xf0fee7737e2d7101…`

## Discord #showcase (one message)

[`DISCORD_SHOWCASE_SINGLE_POST.md`](./DISCORD_SHOWCASE_SINGLE_POST.md)

## Local gates before deploy

```bash
node scripts/run-devnode-grader-battery.mjs
npm test
node scripts/verify-production-smoke.mjs
```