#!/usr/bin/env node
/**
 * Fails when a documented number drifts from the artifact that proves it.
 * Each check names its source of truth so the number can be re-derived.
 * Historical records (evidence/, CHANGELOG, dated handovers, published video
 * scripts) are intentionally excluded: they describe what was true then.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TOOLS } from '../mcp/server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// Lines between these markers quote superseded values on purpose (corrections
// sections); they are excluded from drift checks but still visible to readers.
function docText(p) {
  let skip = false;
  return read(p)
    .split('\n')
    .filter((line) => {
      if (/claims-ignore:start/.test(line)) { skip = true; return false; }
      if (/claims-ignore:end/.test(line)) { skip = false; return false; }
      return !skip;
    })
    .join('\n');
}
const results = [];

async function check(name, fn) {
  try {
    results.push({ name, ok: true, detail: await fn() });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message });
  }
}

function must(cond, msg) {
  if (!cond) throw new Error(msg);
}

// 1. Benchmark arms, from the per-task passes in the committed results file.
const bench = JSON.parse(read('benchmark/empirical-results.json'));
const total = bench.tasks.length;
const passes = Object.fromEntries(
  ['A', 'B', 'C'].map((arm) => [arm, bench.tasks.filter((t) => t.arms?.[arm]?.pass === true).length])
);

await check('benchmark claims match benchmark/empirical-results.json', () => {
  const targets = [
    ['README.md', 'of'],
    ['SUBMISSION_DOSSIER.md', 'of'],
    ['docs/HACKATHON_SUBMISSION_BLURB.md', '/']
  ];
  for (const [file, style] of targets) {
    const text = docText(file);
    for (const arm of ['A', 'B', 'C']) {
      const needle = style === 'of' ? `${passes[arm]} of ${total}` : `${passes[arm]}/${total}`;
      must(text.includes(needle), `${file} is missing "${needle}" (arm ${arm})`);
    }
    must(
      !/\b0\s*(?:of|\/)\s*24\b/.test(text),
      `${file} still claims an arm scored 0/24; the results file says A=${passes.A}, B=${passes.B}, C=${passes.C}`
    );
  }
  return `A=${passes.A}/${total}, B=${passes.B}/${total}, C=${passes.C}/${total}`;
});

// 2. MCP tool count, from the server's own tool table.
await check('MCP tool count matches mcp/server.mjs', () => {
  const n = TOOLS.length;
  const pattern = new RegExp(`\\b${n}\\b[^\\n]{0,24}tools|tools[^\\n]{0,24}\\b${n}\\b`, 'i');
  for (const file of ['README.md', 'JUDGE.md', 'SUBMISSION_DOSSIER.md', 'docs/HACKATHON_SUBMISSION_BLURB.md']) {
    must(pattern.test(docText(file)), `${file} does not state the live tool count (${n})`);
  }
  for (const file of ['README.md', 'JUDGE.md', 'SUBMISSION_DOSSIER.md', 'docs/HACKATHON_SUBMISSION_BLURB.md', '.agents/skills/telegraph-hackathon/SKILL.md']) {
    must(!/\b18\s+(?:keyless\s+)?tools\b|all 18 tools/i.test(docText(file)), `${file} still says 18 tools`);
  }
  return `${n} tools`;
});

// 3. Sanctions corpus size, from the built snapshot metadata.
const snapshot = JSON.parse(read('data/sdn-snapshot.json'));
await check('sanctions corpus claims match data/sdn-snapshot.json', () => {
  const formatted = snapshot.count.toLocaleString('en-US');
  for (const file of ['README.md', 'JUDGE.md', 'SUBMISSION_DOSSIER.md', 'COMMERCE.md', 'public/diagrams/system-architecture.html', 'public/diagrams/clearing-workflow.html']) {
    must(!docText(file).includes('19,629'), `${file} still cites the superseded 19,629 SDN-only count`);
  }
  for (const file of ['public/diagrams/system-architecture.html', 'public/diagrams/clearing-workflow.html']) {
    must(read(file).includes(formatted), `${file} does not show ${formatted}`);
  }
  return `${formatted} records (SDN ${snapshot.sdn_count.toLocaleString('en-US')} + non-SDN ${snapshot.non_sdn_consolidated_count})`;
});

// 4. Comparator vector count, from the suite that actually runs them.
await check('comparator claim matches comparator/test-comparator.mjs', () => {
  let out = '';
  try {
    out = execFileSync(process.execPath, [path.join(root, 'comparator/test-comparator.mjs')], { encoding: 'utf8' });
  } catch (err) {
    throw new Error(`comparator suite failed: ${(err.stdout || '') + (err.stderr || '')}`.slice(0, 300));
  }
  const m = out.match(/All (\d+)\/(\d+) test cases passed/);
  must(m, 'could not parse the comparator suite output');
  must(m[1] === m[2], `comparator suite passed ${m[1]} of ${m[2]}`);
  const count = Number(m[1]);
  const forms = [String(count), count.toLocaleString('en-US')];
  for (const file of ['README.md', 'JUDGE.md', 'SUBMISSION_DOSSIER.md', 'docs/HACKATHON_SUBMISSION_BLURB.md']) {
    const text = read(file);
    must(forms.some((f) => text.includes(f)), `${file} does not state the verified vector count (${forms[1]})`);
  }
  return `${m[1]}/${m[2]} vectors`;
});

// 5. Bonded intent count, from Devnode (skipped when offline).
await check('bonded intent claim matches Devnode #6314', async () => {
  const current = ['README.md', 'JUDGE.md', 'SUBMISSION_DOSSIER.md', 'docs/HACKATHON_SUBMISSION_BLURB.md', 'docs/DISCORD_SHOWCASE_SINGLE_POST.md', 'docs/ANJOMAN_LISTING_REFRESH.md'];
  for (const file of current) {
    must(!/\b(?:35|66)\b[^\n]{0,20}(?:bonded|HTTP)/i.test(docText(file)), `${file} still cites the superseded 35/66 intent counts`);
  }
  let miner;
  try {
    const res = await fetch('https://devnode.telegraphprotocol.com/api/miners/6314', { signal: AbortSignal.timeout(8000) });
    miner = (await res.json()).miner;
  } catch {
    return 'skipped (Devnode unreachable)';
  }
  const n = (miner.supported_intents || []).length;
  must(n > 0, 'Devnode returned no intents');
  const declared = new Set(
    (read('miner.yaml').match(/^ +- ([A-Z][A-Z0-9_]{3,})$/gm) || []).map((line) => line.replace(/^ +- /, ''))
  );
  must(declared.size >= n, `miner.yaml declares ${declared.size} intents, fewer than the ${n} registered`);
  for (const file of ['README.md', 'JUDGE.md', 'SUBMISSION_DOSSIER.md']) {
    must(new RegExp(`\\b${n}\\b[^\\n]{0,24}(bonded|intents)`).test(docText(file)), `${file} does not state the live bonded intent count (${n})`);
  }
  return `${n} registered, ${declared.size} declared in miner.yaml`;
});

// 6. No live doc may point at a deployment that is switched off.
const HISTORICAL = [
  /^CHANGELOG\.md$/,
  /^docs\/HONEST_MASTER_HANDOVER_AND_AUDIT\.md$/,
  /^docs\/SHOWCASE_/,
  /^docs\/DEMO_60S_SIEMENS_SCRIPT\.md$/,
  /^docs\/RECORD_30SEC_HUMAN_VOICE\.md$/,
  /^evidence\//,
  /^scripts\/record-/,
  /^scripts\/build-/,
  /^scripts\/append-audit-goldrush\.mjs$/,
  /^scripts\/submit-track3-/,
  /^scripts\/upgrade-evalpool-attested\.mjs$/
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.vercel'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(path.relative(root, full).split(path.sep).join('/'));
  }
  return out;
}

await check('no current doc points at the disabled deployment', () => {
  const dead = ['praman-desk', 'vercel', 'app'].join('.');
  const offenders = [];
  for (const rel of walk(root)) {
    if (HISTORICAL.some((re) => re.test(rel))) continue;
    if (!/\.(md|html|js|mjs|json|ya?ml|txt)$/.test(rel)) continue;
    if (fs.statSync(path.join(root, rel)).size > 2_000_000) continue;
    if (docText(rel).includes(dead)) offenders.push(rel);
  }
  must(offenders.length === 0, `points at the disabled deployment: ${offenders.slice(0, 8).join(', ')}`);
  return 'all current docs use praman-desk-live.vercel.app';
});

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` -> ${r.detail}` : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} doc claim checks passed`);
if (failed.length) process.exit(1);
