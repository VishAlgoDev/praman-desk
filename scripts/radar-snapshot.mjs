#!/usr/bin/env node
/**
 * Autonomous Read-Only Radar for Telegraph Protocol Season II Part 2 & Cascade.
 *
 * Checks live ground truth (zero mutations, zero gas):
 *   1. GitHub telegraphprotocol/bounties (#266, #267, #268 + open issues)
 *   2. Competitor deltas on #266 (ANThonyRix, Tomsabay, boowenchen, driftwork-dev, VC9Cool)
 *   3. Our live Devnode miners (both CLI wallet & gas-sponsored email wallet) + EvalPool
 *   4. Newest miners registered on Devnode (Cascade / cyber watch)
 *   5. HF Space /health + VishAlgoDev/praman-desk open PRs & CI
 *
 * Usage:
 *   node scripts/radar-snapshot.mjs
 *   node scripts/radar-snapshot.mjs --save   (updates evidence/radar-last.json)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_FILE = path.join(ROOT, 'evidence', 'radar-last.json');
const SAVE = process.argv.includes('--save');
const DEVNODE = 'https://devnode.telegraphprotocol.com';
const HF_SPACE = 'https://karadakash1-praman-sanctions-evaluator.hf.space';
const WALLETS = [
  { label: 'cli', addr: '0x98021b20Efdb7ae2C57366010a6E0fDE207b4466' },
  { label: 'email-sponsored', addr: '0x42e20141Fdd3218f94E708cE81BCbe24392EE5F1' },
];
const COMPETITORS = new Set(['ANThonyRix', 'Tomsabay', 'boowenchen', 'driftwork-dev', 'VC9Cool', 'cipoklean']);

function ghJson(args) {
  try {
    const out = execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, timeout: 25000 });
    return JSON.parse(out.replace(/^\uFEFF/, ''));
  } catch (e) {
    return { __error: String(e.message || e).slice(0, 200) };
  }
}

async function fetchJson(url, timeoutMs = 15000) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return { __error: `HTTP ${r.status}` };
    return await r.json();
  } catch (e) {
    return { __error: String(e.message || e).slice(0, 160) };
  }
}

const prev = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : null;
const snap = { generated_at: new Date().toISOString() };

// 1. GitHub #266 + open issues
const c266 = ghJson(['api', 'repos/telegraphprotocol/bounties/issues/266/comments?per_page=100', '--paginate']);
if (Array.isArray(c266)) {
  const human = c266.filter((c) => c.user?.login !== 'github-actions[bot]');
  const prevAt = prev?.bounties266?.last_comment_at || '2026-12-21T00:00:00Z';
  const fresh = human.filter((c) => c.created_at > prevAt);
  const warnings = c266.filter((c) => c.user?.login === 'github-actions[bot]' && /<!--\s*telegraph-(?:stale-warning|release)[^>]*VishAlgoDev/i.test(c.body));
  const compLatest = {};
  for (const c of human) {
    if (COMPETITORS.has(c.user?.login)) {
      compLatest[c.user.login] = { at: c.created_at, head: c.body.replace(/\s+/g, ' ').slice(0, 140) };
    }
  }
  const ourLatest = human.filter((c) => c.user?.login === 'VishAlgoDev').slice(-1)[0];
  snap.bounties266 = {
    total_comments: c266.length,
    last_comment_at: c266[c266.length - 1]?.created_at || null,
    new_human_comments: fresh.map((c) => ({ user: c.user.login, at: c.created_at, head: c.body.replace(/\s+/g, ' ').slice(0, 120) })),
    our_last: ourLatest ? { id: ourLatest.id, at: ourLatest.created_at, head: ourLatest.body.replace(/\s+/g, ' ').slice(0, 100) } : null,
    our_stale_warnings: warnings.length,
    competitors: compLatest,
  };
} else {
  snap.bounties266 = c266;
}

const openIssues = ghJson(['issue', 'list', '--repo', 'telegraphprotocol/bounties', '--state', 'open', '--limit', '40', '--json', 'number,title,updatedAt']);
if (Array.isArray(openIssues)) {
  snap.bounties_open_count = openIssues.length;
  snap.bounties_new_cascade = openIssues.filter((i) => /cascade|cyber/i.test(i.title) || i.number > 268);
  snap.bounties_top_updated = openIssues.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
}

// 2. Our repo open PRs
const prs = ghJson(['pr', 'list', '--repo', 'VishAlgoDev/praman-desk', '--state', 'open', '--json', 'number,title,isDraft,headRefOid,updatedAt,statusCheckRollup']);
snap.open_prs = Array.isArray(prs) ? prs.map((p) => ({
  number: p.number,
  title: p.title,
  isDraft: p.isDraft,
  sha: String(p.headRefOid || '').slice(0, 7),
  updatedAt: p.updatedAt,
  ci: (p.statusCheckRollup || []).map((c) => `${c.name}:${c.conclusion || c.status}`),
})) : prs;

// 3. Devnode live state
const v6314 = await fetchJson(`${DEVNODE}/api/miners/6314/validation`);
if (!v6314.__error) {
  const st = {};
  for (const i of v6314.intents || []) st[i.state] = (st[i.state] || 0) + 1;
  snap.miner_6314 = { status: v6314.activation_status, mode: v6314.mode, total: (v6314.intents || []).length, states: st };
} else {
  snap.miner_6314 = v6314;
}

const ep = await fetchJson(`${DEVNODE}/api/evalpool/submissions/mine?submitter=${WALLETS[0].addr}`);
if (!ep.__error) {
  const st = {}; const prov = {}; const intents = new Set();
  for (const r of ep.rows || []) {
    st[r.status] = (st[r.status] || 0) + 1;
    prov[r.provenance_class] = (prov[r.provenance_class] || 0) + 1;
    intents.add(r.intent_id);
  }
  snap.evalpool = { total: ep.count, states: st, provenance: prov, distinct_intents: intents.size };
} else {
  snap.evalpool = ep;
}

const miners = await fetchJson(`${DEVNODE}/api/miners`, 25000);
if (Array.isArray(miners)) {
  const ours = miners.filter((m) => {
    const s = JSON.stringify(m).toLowerCase();
    return WALLETS.some((w) => s.includes(w.addr.toLowerCase())) || /^praman-/i.test(m.slug || '');
  });
  const highest = [...miners].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 12);
  const cascadeWatch = miners.filter((m) => /cascade|cyber|acsc|woolworth|yotpo|home.?affairs|bunnings/i.test(JSON.stringify(m)));
  snap.devnode_miners = {
    total: miners.length,
    highest_id: highest[0]?.id || null,
    our_miners: ours.map((m) => ({ id: m.id, slug: m.slug, status: m.activation_status || m.status || 'unknown', intents: (m.supported_intents || m.intents || []).length })),
    cascade_matches: cascadeWatch.slice(0, 10).map((m) => ({ id: m.id, slug: m.slug })),
    newest: highest.slice(0, 8).map((m) => ({ id: m.id, slug: m.slug })),
  };
} else {
  snap.devnode_miners = miners;
}

// 4. HF Space /health
const hf = await fetchJson(`${HF_SPACE}/health`, 15000);
snap.hf_space = hf.__error ? hf : { stage: hf.stage, ok: hf.ok, warm_count: Object.values(hf.warm_intents || {}).filter(Boolean).length };

if (SAVE) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, `${JSON.stringify(snap, null, 2)}\n`);
}

console.log(JSON.stringify(snap, null, 2));
