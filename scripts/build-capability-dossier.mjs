#!/usr/bin/env node
// Builds the capability dossier from devnode's public API and the miner manifests.
// One row per distinct intent whose best epoch score clears QUALIFY (0.70), which is the
// proxy for the 24/35 intelligence-quality bar in the Part 2 rules.
// Usage: node scripts/build-capability-dossier.mjs [--json]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const QUALIFY = 0.70;
const PART2_START = '2026-12-17';
const WALLETS = new Set([
  '0x98021b20efdb7ae2c57366010a6e0fde207b4466',
  '0x42e20141fdd3218f94e708ce81bcbe24392ee5f1',
  '0x497ff1be8cc0c95a7a14165a4999768c47fc0109',
]);

function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.yaml')) out.push(p);
  }
  return out;
}

// The repo ships no YAML parser. This reads the endpoint blocks the manifests use:
// a "- path:" line, then the intent tokens under its "intents:" key.
function manifestIndex() {
  const byIntent = new Map();
  for (const file of walk('manifests')) {
    const text = readFileSync(file, 'utf8');
    const name = (text.match(/^name:\s*(.+)$/m) || [])[1]?.trim().replace(/^"|"$/g, '') || '';
    const blocks = text.split(/\n\s*-\s*path:\s*/).slice(1);
    for (const block of blocks) {
      const path = block.match(/^(\/\S+)/)?.[1];
      const intents = [...block.matchAll(/\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b/g)].map((m) => m[1]);
      if (!path) continue;
      for (const intent of new Set(intents)) {
        if (!byIntent.has(intent)) byIntent.set(intent, { path, file, name });
      }
    }
  }
  return byIntent;
}

const res = await fetch('https://devnode.telegraphprotocol.com/api/miners?limit=5000');
if (!res.ok) throw new Error(`devnode answered ${res.status}`);
const miners = await res.json();

const best = (m) => {
  const scores = (m.scores || []).filter((s) => typeof s.score === 'number');
  return scores.length ? scores.reduce((a, b) => (b.score > a.score ? b : a)) : null;
};

const qualified = [];
for (const m of miners) {
  if (!WALLETS.has((m.wallet_address || '').toLowerCase())) continue;
  if (!((m.registered_at || '') >= PART2_START)) continue;
  const top = best(m);
  if (!top || top.score < QUALIFY) continue;
  qualified.push({
    minerId: m.id,
    slug: m.slug,
    intent: (m.supported_intents || [])[0],
    score: top.score,
    rank: top.rank,
    epoch: top.epoch_id,
    scoredAt: top.scored_at,
    served: m.total_requests_served || 0,
  });
}

const routes = manifestIndex();
const byIntent = new Map();
for (const row of qualified) {
  const prev = byIntent.get(row.intent);
  if (!prev || row.score > prev.score) byIntent.set(row.intent, row);
}
const rows = [...byIntent.values()].sort((a, b) => b.score - a.score || a.intent.localeCompare(b.intent));

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ qualify: QUALIFY, part2Start: PART2_START, rows }, null, 2));
} else {
  console.log(`| # | Intent | Capability | Miner | Score | Rank | Epoch | Live route | Served |`);
  console.log(`| ---: | --- | --- | ---: | ---: | ---: | ---: | --- | ---: |`);
  rows.forEach((r, i) => {
    const route = routes.get(r.intent);
    console.log(
      `| ${i + 1} | \`${r.intent}\` | ${route?.name || r.slug} | \`#${r.minerId}\` | ${r.score.toFixed(3)} | ${r.rank} | ${r.epoch} | \`${route?.path || 'no manifest'}\` | ${r.served} |`,
    );
  });
  console.error(`${rows.length} distinct intents from ${qualified.length} scored miners at or above ${QUALIFY}`);
}
