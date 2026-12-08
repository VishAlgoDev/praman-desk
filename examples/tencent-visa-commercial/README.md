# Praman Desk Complementary Commercial & Agent Assurance Suite

Pre-spend, mid-stream watchlist, and post-task verification adapters covering Tencent (#01/#02/#03), Visa TAP / commercial budgets (#10/#11), and OpenClaw / Hermes 29-tool keyless MCP gating (#19/#20).

## Live Surface

- Workbench: https://praman-desk-live.vercel.app/desks#commercial-suites
- Keyless Streamable HTTP MCP: https://praman-desk-live.vercel.app/api/mcp
- Agent Claim Verifier API: `POST https://praman-desk-live.vercel.app/api/agent/verify-output`
- Visa Procurement API: `POST https://praman-desk-live.vercel.app/api/mission/visa-procurement`

## Run Locally

```bash
npm install
npm run tencent-visa:test
```

## Run Against Live APIs

```bash
node examples/tencent-visa-commercial/test-visa-tencent-live.mjs
node examples/tencent-visa-commercial/test-visa-tencent-real.mjs
```
