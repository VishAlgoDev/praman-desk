#!/usr/bin/env node
/**
 * Probes every vercel.app URL the current docs point at.
 * Fails on the primary host (praman-desk-live.vercel.app); reports other hosts
 * as warnings unless --strict is passed. Catches switched-off deployments,
 * which return HTTP 402 with x-vercel-error: DEPLOYMENT_DISABLED.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRIMARY = 'praman-desk-live.vercel.app';
const strict = process.argv.includes('--strict');

const SOURCES = [
  'README.md',
  'JUDGE.md',
  'SUBMISSION_DOSSIER.md',
  'CONNECT_YOUR_AGENT.md',
  'COMMERCE.md',
  'docs/HACKATHON_SUBMISSION_BLURB.md',
  'docs/QUICKSTART_MCP_AND_X402.md',
  'docs/ANJOMAN_LISTING_REFRESH.md',
  'docs/USE_CASE_COVERAGE.md'
];

const urls = new Map();
const sources = new Map();
for (const rel of SOURCES) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) continue;
  for (const raw of fs.readFileSync(file, 'utf8').match(/https:\/\/[^\s)"'<>\]`]+/g) || []) {
    const url = raw.replace(/[.,;:]+$/, '');
    let host;
    try {
      host = new URL(url).hostname;
    } catch {
      continue;
    }
    if (!host.endsWith('.vercel.app')) continue;
    const parsed = new URL(url);
    // Skip route patterns ("/api/miner/<path>", "/api/miner/*"): not real endpoints.
    if (/[*{}<>]/.test(parsed.pathname)) continue;
    if (parsed.pathname !== '/' && parsed.pathname.endsWith('/')) continue;
    const key = `${parsed.origin}${parsed.pathname === '/' ? '/' : parsed.pathname.replace(/\/$/, '')}${parsed.search}`;
    if (!urls.has(key)) urls.set(key, { url: `${parsed.origin}${parsed.pathname}${parsed.search}`, tier: host === PRIMARY ? 'primary' : 'other' });
    if (!sources.has(key)) sources.set(key, new Set());
    sources.get(key).add(rel);
  }
}

// Routes that exist but reject GET return 404 from this server; confirm them in source.
const handlersSrc = fs.readFileSync(path.join(root, 'src/handlers.mjs'), 'utf8');
const registered = new Set([...handlersSrc.matchAll(/pathname\s*===\s*'([^']+)'/g)].map((m) => m[1]));

const targets = [...urls.entries()].slice(0, 40);
async function probe(url) {
  const res = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    headers: { Range: 'bytes=0-0', 'User-Agent': 'praman-doc-url-check' },
    signal: AbortSignal.timeout(15000)
  });
  const body = (await res.text()).slice(0, 200);
  const disabled = /DEPLOYMENT_DISABLED/.test(body);
  const ok = !disabled && ((res.status >= 200 && res.status < 400) || res.status === 405);
  return { status: res.status, disabled, ok };
}

const rows = await Promise.all(
  targets.map(async ([key, { url, tier }]) => {
    try {
      const result = await probe(url);
      const route = new URL(url).pathname;
      if (!result.ok && result.status === 404 && registered.has(route)) {
        return { key, url, tier, ok: true, status: result.status, note: 'registered route, non-GET' };
      }
      return { key, url, tier, ...result };
    } catch (err) {
      return { key, url, tier, ok: false, status: 0, disabled: false, error: err.name === 'TimeoutError' ? 'timeout' : err.message };
    }
  })
);

const blocking = rows.filter((r) => !r.ok && (r.tier === 'primary' || strict));
const warnings = rows.filter((r) => !r.ok && r.tier === 'other' && !strict);

for (const r of rows) {
  const label = r.ok ? 'PASS' : r.tier === 'primary' || strict ? 'FAIL' : 'WARN';
  const note = r.disabled ? 'DEPLOYMENT_DISABLED' : r.note || r.error || `${r.status}`;
  const origin = [...(sources.get(r.key) || [])].join(', ');
  console.log(`${label}  ${String(note).padEnd(28)} ${r.url}${r.ok ? '' : `  <- ${origin}`}`);
}

console.log(`\n${rows.length - blocking.length - warnings.length}/${rows.length} URLs healthy`);
if (warnings.length) console.log(`${warnings.length} non-primary host(s) unhealthy; run with --strict to fail on them`);
if (blocking.length) process.exit(1);
