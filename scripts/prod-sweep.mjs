#!/usr/bin/env node
/**
 * Replay the newest captured grader prompt for every miner endpoint against production
 * (concurrency 4) and flag non-200, confidence 0, generic labels or slow (>8 s) answers.
 * Usage: node scripts/prod-sweep.mjs [base]
 */
import fs from 'node:fs';
const BASE = process.argv[2] || 'https://praman-desk-live.vercel.app';
const rows = fs.readFileSync('scratch/grader-calls.jsonl', 'utf8').split(/\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
const seen = new Set();
const pick = rows.filter(r => { const p = r.url.split('?')[0]; if (seen.has(p)) return false; seen.add(p); return true; });
const generic = /^(ok|verified|found|computed|extracted|unavailable|undefined|null)$/i;
const out = [];
let i = 0;
async function worker() {
  while (i < pick.length) {
    const r = pick[i++];
    const t = Date.now();
    try {
      const res = await fetch(BASE + r.url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'prod-sweep' } });
      const o = await res.json();
      const ms = Date.now() - t;
      const flags = [];
      if (res.status !== 200) flags.push(`HTTP ${res.status}`);
      if (o.confidence === 0) flags.push('conf=0');
      if (generic.test(String(o.verdict))) flags.push(`generic label "${o.verdict}"`);
      if (ms > 8000) flags.push(`slow ${ms}ms`);
      out.push({ path: r.url.split('?')[0].replace('/api/miner/', ''), ms, verdict: String(o.verdict).slice(0, 40), flags, summary: String(o.summary || '').slice(0, 140) });
    } catch (e) {
      out.push({ path: r.url.split('?')[0], ms: Date.now() - t, flags: [`ERR ${e.message}`] });
    }
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
out.sort((a, b) => b.flags.length - a.flags.length || b.ms - a.ms);
for (const o of out) if (o.flags.length) console.log(`!! ${o.path.padEnd(26)} ${String(o.ms).padStart(6)}ms [${o.verdict}] ${o.flags.join(', ')} | ${o.summary}`);
console.log(`endpoints ${out.length}, flagged ${out.filter(o => o.flags.length).length}`);
