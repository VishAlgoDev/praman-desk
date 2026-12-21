#!/usr/bin/env node
/**
 * Capture a Telegraph MCP mission request and response as evidence.
 *
 * The Part 2 tracks require proof that a real mission ran: the request, the
 * response, the client and version that sent it, the network it settled on, and the
 * accounting. This records exactly what crossed the wire and refuses to mark a
 * checklist item complete when the field is absent — a missing chain id is reported
 * as missing, not filled in.
 *
 * Usage:
 *   node scripts/capture-mcp-evidence.mjs --url https://praman-desk-live.vercel.app/api/miner/po-verify \
 *       --question "PO-4471 ..." --client "praman-desk-mcp/1.0.0" --label po-verify
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const argOf = (n, d) => { const i = argv.indexOf(`--${n}`); return i > -1 ? argv[i + 1] : d; };

const url = argOf('url');
if (!url) {
  console.error('usage: node scripts/capture-mcp-evidence.mjs --url <endpoint> [--question ...] [--client ...] [--label ...]');
  process.exit(2);
}
const question = argOf('question', '');
const client = argOf('client', 'praman-desk-evidence/1.0.0');
const label = argOf('label', new URL(url).pathname.split('/').pop() || 'mission');
const method = argOf('method', 'GET').toUpperCase();
const bodyArg = argOf('body', '');
const outDir = argOf('out-dir', 'evidence/mcp');

const startedAt = new Date().toISOString();
const requestUrl = question ? `${url}${url.includes('?') ? '&' : '?'}question=${encodeURIComponent(question)}` : url;
const request = {
  method,
  url: requestUrl,
  headers: { 'user-agent': client, accept: 'application/json' },
  body: bodyArg ? JSON.parse(bodyArg) : null
};

const t0 = Date.now();
let status = 0;
let responseBody = null;
let raw = '';
let error = null;
try {
  const res = await fetch(requestUrl, {
    method,
    headers: request.headers,
    body: method === 'GET' ? undefined : JSON.stringify(request.body ?? {}),
    signal: AbortSignal.timeout(30000)
  });
  status = res.status;
  raw = await res.text();
  try { responseBody = JSON.parse(raw); } catch { /* keep raw only */ }
} catch (e) {
  error = `${e.constructor.name}: ${e.message}`;
}
const ms = Date.now() - t0;

const find = (obj, keys) => {
  for (const k of keys) if (obj && obj[k] !== undefined && obj[k] !== null) return { key: k, value: obj[k] };
  return null;
};
const network = find(responseBody, ['chain', 'chain_id', 'network', 'network_id']);
// "amount" is not accounting: on a purchase-order answer it is the order value, not
// a fee, and counting it would report a settled mission that never settled.
const accounting = find(responseBody, ['cost', 'fee', 'fee_usd', 'fee_wei', 'paid', 'price', 'payment']);
const verdict = find(responseBody, ['verdict', 'match_label', 'status', 'answer']);
const confidence = find(responseBody, ['confidence', 'score']);

const evidence = {
  captured_at: startedAt,
  label,
  client: { name: client, version: client.split('/')[1] || null },
  request,
  response: { status, ms, body: responseBody, raw_head: responseBody ? undefined : raw.slice(0, 500), error },
  network,
  accounting,
  verdict,
  confidence,
  environment: {
    node: process.version,
    git_commit: (() => { try { return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim(); } catch { return null; } })(),
    host: process.env.GITHUB_ACTIONS ? 'github-actions' : 'local'
  }
};

const checklist = [
  ['mission request captured', Boolean(request.url && request.method)],
  ['mission response captured', status > 0 && Boolean(responseBody || raw)],
  ['response is a verdict, not an error', status === 200 && !error && Boolean(verdict)],
  ['client name and version recorded', Boolean(client && client.includes('/'))],
  ['network or chain id present in the response', Boolean(network)],
  ['accounting present in the response', Boolean(accounting)],
  ['confidence or score present in the response', Boolean(confidence)]
];
evidence.checklist = checklist.map(([item, ok]) => ({ item, ok }));

fs.mkdirSync(outDir, { recursive: true });
const file = path.join(outDir, `${startedAt.replace(/[:.]/g, '-')}-${label}.json`);
fs.writeFileSync(file, `${JSON.stringify(evidence, null, 2)}\n`);

for (const { item, ok } of evidence.checklist) console.log(`${ok ? 'PASS ' : 'MISSING'} ${item}`);
console.log(`\n${status} in ${ms} ms -> ${file}`);
console.log('Note: a miner endpoint answers with verdict, confidence and reason; chain id and fee');
console.log('are only present on a real Telegraph mission, so those two items stay MISSING until');
console.log('the specialist miners are registered and called through the protocol.');
process.exit(status === 200 && !error ? 0 : 1);
