#!/usr/bin/env node
/**
 * Peer-diff replay: re-send REAL captured Devnode grader prompts (scratch/grader-calls.jsonl)
 * to our miner and to the top-scoring peers for the same intent, and write a side-by-side report.
 *
 * Usage: node scripts/peer-diff-replay.mjs [--base http://localhost:3000] [--only fraud-risk,code-review] [--per 2] [--peers 2]
 * Output: scratch/peer-diff.md (gitignored scratch)
 */
import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('base', 'https://praman-desk-live.vercel.app');
const ONLY = (arg('only', '') || '').split(',').filter(Boolean);
const PER = Number(arg('per', '2'));
const NPEERS = Number(arg('peers', '2'));
const OUT = arg('out', 'scratch/peer-diff.md');

const yaml = fs.readFileSync('miner.yaml', 'utf8').split(/\r?\n/);
const pathIntent = {};
let cur = null;
for (let i = 0; i < yaml.length; i++) {
  const m = yaml[i].match(/^  - path:\s*(\S+)/);
  if (m) cur = m[1];
  const n = yaml[i].match(/^      - ([A-Z0-9_]+)\s*$/);
  if (cur && n && /^    intents:/.test(yaml[i - 1] || '')) pathIntent[cur] ??= n[1];
  const inl = yaml[i].match(/^    intents:\s*\[\s*([A-Z0-9_]+)/);
  if (cur && inl) pathIntent[cur] ??= inl[1];
}

const rows = fs.readFileSync('scratch/grader-calls.jsonl', 'utf8').split(/\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const byPath = {};
for (const r of rows) {
  const p = r.url.split('?')[0];
  if (ONLY.length && !ONLY.some(o => p.endsWith(`/${o}`))) continue;
  (byPath[p] ??= []).push(r);
}

const dj = await (await fetch('https://devnode.telegraphprotocol.com/api/miners?limit=10000')).json();
const miners = dj.miners || dj.data || dj;
const latest = (m, intent) => (m.scores || []).filter(s => s.intent_id === intent).sort((a, b) => b.epoch_id - a.epoch_id)[0];

function peerEndpoint(m, intent, ourPath) {
  const fam = intent.replace(/_GENERAL$/, '');
  const eps = m.endpoints || [];
  const words = ourPath.replace('/api/miner/', '').split('-').filter(w => w.length > 2);
  return eps.find(e => (e.description || '').includes(intent))
    || eps.find(e => new RegExp(`\\b${fam}\\b`).test(e.description || ''))
    || eps.find(e => words.every(w => e.path.toLowerCase().includes(w.slice(0, 5))))
    || eps.find(e => words.some(w => e.path.toLowerCase().includes(w.slice(0, 5))))
    || (eps.length === 1 ? eps[0] : null);
}

function view(m, o) {
  if (!o || typeof o !== 'object') return String(o).slice(0, 500);
  const sm = m?.signal_mapping || {};
  const label = sm.label_field ? o[sm.label_field] : undefined;
  const reason = sm.reason_field ? o[sm.reason_field] : undefined;
  return `label(${sm.label_field})=${JSON.stringify(label)?.slice(0, 300)} | conf=${o[sm.confidence_field || 'confidence']} | reason=${String(reason ?? o.summary ?? o.answer ?? '').slice(0, 600)}`;
}

async function call(url) {
  const t = Date.now();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'peer-diff-replay', Accept: 'application/json' } });
    const txt = await r.text();
    let o; try { o = JSON.parse(txt); } catch { o = txt.slice(0, 400); }
    return { status: r.status, ms: Date.now() - t, o };
  } catch (e) { return { status: 'ERR', ms: Date.now() - t, o: e.message }; }
}

const me = miners.find(m => m.id === '6314');
let md = `# Peer-diff replay (${new Date().toISOString()}) base=${BASE}\n\n`;
const jobs = [];
for (const [p, list] of Object.entries(byPath)) {
  const intent = pathIntent[p];
  if (!intent) continue;
  const peers = miners.filter(m => m.id !== '6314').map(m => ({ m, s: latest(m, intent) })).filter(x => x.s).sort((a, b) => b.s.epoch_id - a.s.epoch_id || b.s.score - a.s.score).slice(0, NPEERS);
  const ours = latest(me, intent);
  const seen = new Set();
  const samples = list.slice().reverse().filter(r => { const k = r.url; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, PER);
  jobs.push((async () => {
    let sec = `## ${intent} (${p}) ours=${ours ? `${ours.score} r${ours.rank} e${ours.epoch_id}` : 'unscored'}\n`;
    for (const r of samples) {
      const qs = r.url.split('?')[1] || '';
      sec += `\n**Q:** ${decodeURIComponent(qs.replace(/\+/g, ' ')).slice(0, 700)}\n`;
      const mine = await call(`${BASE}${r.url}`);
      sec += `- **ours** [${mine.status} ${mine.ms}ms] ${view(me, mine.o)}\n`;
      for (const { m, s } of peers) {
        const ep = peerEndpoint(m, intent, p);
        if (!ep) { sec += `- ${m.slug} (${s.score}) no matching endpoint\n`; continue; }
        const res = await call(`${String(m.base_url).replace(/\/$/, '')}${ep.path}?${qs}`);
        sec += `- **${m.slug}** score=${s.score} r${s.rank} ${ep.path} [${res.status} ${res.ms}ms] ${view(m, res.o)}\n`;
      }
    }
    return sec;
  })());
}
const secs = await Promise.all(jobs);
md += secs.join('\n');
fs.writeFileSync(OUT, md);
console.log(`wrote ${OUT} (${secs.length} intents)`);
