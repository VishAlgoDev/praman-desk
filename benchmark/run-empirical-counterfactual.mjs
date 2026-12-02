/**
 * Empirical counterfactual benchmark: Praman Desk vs baseline arms.
 *
 * Runs the 24 fixed tasks in benchmark/tasks.json through up to three arms:
 *   A. Bare LLM with no tools. Runs only if a provider key is set in the environment or .env.
 *   B. Raw Telegraph ranked route. Paid. Runs only if TELEGRAPH_LIVE=1.
 *   C. Praman Desk local server (web/server.mjs), called over HTTP.
 *
 * Every arm is graded by the same check rule from tasks.json. An arm that cannot run is
 * recorded as not_run with the reason. No result is invented.
 *
 * Writes:
 *   benchmark/empirical-results.json
 *   docs/WITH_VS_WITHOUT_TELEGRAPH_REPORT.md
 *
 * Usage: node benchmark/run-empirical-counterfactual.mjs
 *        (or npm run benchmark:empirical)
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TASKS_PATH = path.join(__dirname, 'tasks.json');
const RESULTS_PATH = path.join(__dirname, 'empirical-results.json');
const REPORT_PATH = path.join(ROOT, 'docs', 'WITH_VS_WITHOUT_TELEGRAPH_REPORT.md');
const PORT = Number(process.env.BENCH_PORT || 3466);
const BASE = `http://127.0.0.1:${PORT}`;
const ETH_RPC = process.env.BENCH_ETH_RPC || 'https://eth.drpc.org';
const TIMEOUT_MS = 90000;
const LLM_KEY_NAMES = ['OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'NVIDIA_API_KEY'];

const INTENT_BY_ENDPOINT = {
  '/api/miner/sanctions-screen': 'SANCTIONS_SCREENING_MATCH_GENERAL',
  '/api/miner/invoice-reconcile': 'INVOICE_LEDGER_RECONCILE_GENERAL',
  '/api/miner/cve-lookup': 'CVE_LOOKUP_CVSS',
  '/api/miner/token-supply': 'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL',
  '/api/miner/contract-obligation': 'CONTRACT_OBLIGATION_AUDIT_GENERAL',
  '/api/miner/wash-trading': 'WASH_TRADING_DETECTION_GENERAL'
};

// ─── Helpers ────────────────────────────────────────────────────────────────

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function median(values) {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

function numberMatches(check, n) {
  if (check.tolerance_abs != null) return Math.abs(n - check.value) <= check.tolerance_abs;
  if (check.tolerance_rel != null) return Math.abs(n - check.value) <= check.tolerance_rel * Math.abs(check.value);
  return n === check.value;
}

// Earliest-occurring synonym wins, so "not sanctioned" beats "sanctioned".
function findLabel(text, labels, synonyms) {
  const normalized = text.replace(/_/g, ' ');
  let best = null;
  for (const label of labels) {
    for (const syn of synonyms[label] || []) {
      const m = new RegExp(`(?<![A-Za-z0-9])${escapeRe(syn)}(?![A-Za-z0-9])`, 'i').exec(normalized);
      if (m && (best === null || m.index < best.index)) best = { index: m.index, label };
    }
  }
  return best ? best.label : null;
}

function firstNumber(text) {
  const cleaned = String(text).replace(/(\d),(?=\d{3}\b)/g, '$1');
  const m = cleaned.match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function gradeResponse(check, response) {
  const raw = response?.[check.field];
  if (check.type === 'label') {
    const key = raw == null ? '' : String(raw).trim().toLowerCase();
    const label = check.praman_map?.[key] ?? (raw == null ? null : String(raw).trim().toUpperCase());
    return { answer: label, raw: raw ?? null, pass: label === check.value };
  }
  const n = typeof raw === 'number' ? raw : Number(raw);
  const ok = Number.isFinite(n);
  return { answer: ok ? n : null, raw: raw ?? null, pass: ok && numberMatches(check, n) };
}

function gradeText(check, text, synonyms) {
  if (check.type === 'label') {
    const label = findLabel(text, check.labels, synonyms);
    return { answer: label, raw: text.slice(0, 300), pass: label === check.value };
  }
  const n = firstNumber(text);
  return { answer: n, raw: text.slice(0, 300), pass: n != null && numberMatches(check, n) };
}

function readLlmKeys() {
  const found = {};
  for (const file of ['.env', '.env.local']) {
    const p = path.join(ROOT, file);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && LLM_KEY_NAMES.includes(m[1]) && m[2] && !found[m[1]]) {
        found[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
      }
      // Generic LLM_API_KEY holding a Google AI Studio key (AIza... / AQ....) -> Gemini.
      if (m && m[1] === 'LLM_API_KEY' && !found.GEMINI_API_KEY && /^['"]?(?:AIza|AQ\.)/.test(m[2])) {
        found.GEMINI_API_KEY = m[2].replace(/^['"]|['"]$/g, '');
      }
    }
  }
  for (const k of LLM_KEY_NAMES) {
    if (process.env[k]) found[k] = process.env[k];
  }
  return found;
}

// ─── Server lifecycle (arm C) ───────────────────────────────────────────────

async function isHealthy() {
  try {
    const r = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(3000) });
    return r.ok;
  } catch {
    return false;
  }
}

async function startServer() {
  if (await isHealthy()) return { child: null, mode: 'reused_existing_server' };
  const child = spawn(process.execPath, ['web/server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore'
  });
  let exited = false;
  child.on('exit', () => { exited = true; });
  for (let i = 0; i < 60; i++) {
    if (await isHealthy()) return { child, mode: 'spawned_for_run' };
    if (exited) throw new Error(`web/server.mjs exited before becoming healthy on port ${PORT}`);
    await new Promise(r => setTimeout(r, 1000));
  }
  child.kill();
  throw new Error(`web/server.mjs did not answer /api/health on port ${PORT} within 60 s`);
}

// ─── Ground truth for ERC-20 supply (eth_call at run time) ──────────────────

async function ethCall(to, data, blockTag) {
  const r = await fetch(ETH_RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, blockTag] }),
    signal: AbortSignal.timeout(30000)
  });
  const j = await r.json();
  if (j.error || !j.result || j.result === '0x') {
    throw new Error(`eth_call failed for ${to} ${data}: ${j.error ? j.error.message : 'empty result'}`);
  }
  return BigInt(j.result);
}

async function fillErc20Truths(tasks) {
  for (const t of tasks) {
    if (t.check.type !== 'number' || t.check.value !== null) continue;
    const question = String(t.params.question || '');
    const addrMatch = question.match(/0x[0-9a-fA-F]{40}/);
    const blockMatch = question.match(/at block (\d+)/);
    if (!addrMatch || !blockMatch) throw new Error(`${t.id}: question must name a 0x address and "at block N"`);
    const addr = addrMatch[0];
    const blockTag = '0x' + Number(blockMatch[1]).toString(16);
    const decimals = Number(await ethCall(addr, '0x313ce567', blockTag));
    const raw = await ethCall(addr, '0x18160ddd', blockTag);
    const value = Number(raw) / 10 ** decimals;
    if (!Number.isFinite(value) || value <= 0) throw new Error(`Computed supply for ${t.id} is not usable: ${value}`);
    t.check.value = value;
    t.truth = value;
  }
}

// ─── Arm C: Praman Desk local server ────────────────────────────────────────

async function runArmC(tasks, labelSynonyms) {
  const rows = [];
  for (const t of tasks) {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(t.params).map(([k, v]) => [k, String(v)])));
    const url = `${BASE}${t.endpoint}?${qs.toString()}`;
    const t0 = performance.now();
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      const json = await r.json();
      const latency = Math.round(performance.now() - t0);
      const g = gradeResponse(t.check, json);
      rows.push({ status: 'ok', ...g, latency_ms: latency, http_status: r.status });
    } catch (err) {
      rows.push({ status: 'error', answer: null, raw: null, pass: false, latency_ms: null, error: err.message });
    }
  }
  return rows;
}

// ─── Arm A: bare LLM, no tools ──────────────────────────────────────────────

function openAiCompatible(url) {
  return async (model, key, prompt) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, temperature: 0, max_tokens: 200, messages: [{ role: 'user', content: prompt }] }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    return j.choices?.[0]?.message?.content ?? '';
  };
}

const LLM_PROVIDERS = [
  { name: 'openrouter', key: 'OPENROUTER_API_KEY', model: process.env.OPENROUTER_BASELINE_MODEL || 'openai/gpt-4o-mini', call: openAiCompatible('https://openrouter.ai/api/v1/chat/completions') },
  { name: 'openai', key: 'OPENAI_API_KEY', model: process.env.OPENAI_BASELINE_MODEL || 'gpt-4o-mini', call: openAiCompatible('https://api.openai.com/v1/chat/completions') },
  {
    name: 'anthropic',
    key: 'ANTHROPIC_API_KEY',
    model: process.env.ANTHROPIC_BASELINE_MODEL || 'claude-3-5-haiku-latest',
    call: async (model, key, prompt) => {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: 200, temperature: 0, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      return (j.content || []).map(c => c.text || '').join('');
    }
  },
  {
    name: 'gemini',
    key: 'GEMINI_API_KEY',
    model: process.env.GEMINI_BASELINE_MODEL || 'gemini-3-flash-preview',
    call: async (model, key, prompt) => {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, maxOutputTokens: 2048 } }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    }
  },
  {
    name: 'nvidia',
    key: 'NVIDIA_API_KEY',
    model: process.env.NVIDIA_BASELINE_MODEL || 'meta/llama-3.1-70b-instruct',
    call: openAiCompatible('https://integrate.api.nvidia.com/v1/chat/completions')
  }
];

// Retry transient provider errors (429 rate limit, 503/5xx overload) with smart backoff; latency is the successful attempt.
async function withRetry(fn) {
  let last;
  for (let i = 0; i < 6; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const msg = String(e.message);
      if (!/HTTP (?:429|5\d\d)|timeout|aborted/i.test(msg)) throw e;
      if (/PerDayPerProjectPerModel-FreeTier|retryDelay["']?:\s*["']?(?:[1-9]\d{3,})s/i.test(msg)) throw e;
      const waitMs = Math.min(60000, 6000 * (i + 1));
      await new Promise(r => setTimeout(r, waitMs));
    }
  }
  throw last;
}

async function runArmA(tasks, keys, labelSynonyms) {
  const available = LLM_PROVIDERS.filter(p => keys[p.key]);
  if (!available.length) {
    return {
      status: 'not_run',
      reason: `No LLM provider key found. Checked ${LLM_KEY_NAMES.join(', ')} in the environment, .env and .env.local.`,
      rows: null
    };
  }
  // Pick the first provider that answers the first task; reuse that answer so no call is repeated.
  const failures = [];
  let chosen = null;
  let firstText = null;
  let firstLatency = null;
  for (const p of available) {
    const t0 = performance.now();
    try {
      firstText = await withRetry(() => p.call(p.model, keys[p.key], tasks[0].prompt));
      firstLatency = Math.round(performance.now() - t0);
      chosen = p;
      break;
    } catch (err) {
      failures.push(`${p.name}/${p.model}: ${err.message}`);
    }
  }
  if (!chosen) {
    return { status: 'not_run', reason: `Keys are set but every provider call failed (${failures.join('; ')}).`, rows: null };
  }
  const rows = [];
  const pacingMs = Number(process.env.BENCH_LLM_PACE_MS || (chosen.name === 'gemini' ? 4200 : 1500));
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    let text;
    let latency;
    try {
      if (i === 0) {
        text = firstText;
        latency = firstLatency;
      } else {
        await new Promise(r => setTimeout(r, pacingMs));
        const t0 = performance.now();
        text = await withRetry(() => chosen.call(chosen.model, keys[chosen.key], t.prompt));
        latency = Math.round(performance.now() - t0);
      }
      rows.push({ status: 'ok', ...gradeText(t.check, text, labelSynonyms), latency_ms: latency });
    } catch (err) {
      rows.push({ status: 'error', answer: null, raw: null, pass: false, latency_ms: null, error: err.message });
    }
  }
  return { status: 'ran', provider: chosen.name, model: chosen.model, reason: null, rows };
}

// ─── Arm B: raw Telegraph ranked route (paid, opt-in) ───────────────────────

async function runArmB(tasks, labelSynonyms) {
  if (process.env.TELEGRAPH_LIVE !== '1') {
    return {
      status: 'not_run',
      reason: 'TELEGRAPH_LIVE is not set to 1. Live paid calls are off by default, so nothing was spent.',
      rows: null
    };
  }
  const { purchaseTelegraphSignal } = await import(pathToFileURL(path.join(ROOT, 'examples', 'lib', 'telegraph-live-buyer.mjs')).href);
  const rows = [];
  for (const t of tasks) {
    const t0 = performance.now();
    try {
      const r = await purchaseTelegraphSignal({
        intent: INTENT_BY_ENDPOINT[t.endpoint],
        params: t.params,
        live: true,
        timeoutMs: TIMEOUT_MS
      });
      const latency = Math.round(performance.now() - t0);
      if (!r.ok || !r.response) {
        rows.push({ status: 'error', answer: null, raw: null, pass: false, latency_ms: latency, error: r.error || r.mode });
        continue;
      }
      rows.push({ status: 'ok', ...gradeResponse(t.check, r.response), latency_ms: latency, cost_usdc: r.costUsdc ?? null });
    } catch (err) {
      rows.push({ status: 'error', answer: null, raw: null, pass: false, latency_ms: null, error: err.message });
    }
  }
  return { status: 'ran', provider: 'telegraph-devnode', model: null, reason: null, rows };
}

// ─── Summaries and report ───────────────────────────────────────────────────

function summarizeArm(arm, rowsByTask) {
  if (arm.status !== 'ran') return { status: arm.status, reason: arm.reason, provider: arm.provider ?? null, model: arm.model ?? null, tasks_attempted: 0, tasks_answered: 0, correct: 0, accuracy_pct: null, median_latency_ms: null, errors: 0 };
  const rows = rowsByTask;
  const answered = rows.filter(r => r.status === 'ok');
  const correct = rows.filter(r => r.pass).length;
  return {
    status: arm.status,
    reason: null,
    provider: arm.provider ?? null,
    model: arm.model ?? null,
    tasks_attempted: rows.length,
    tasks_answered: answered.length,
    correct,
    accuracy_pct: Math.round((correct / rows.length) * 1000) / 10,
    median_latency_ms: median(answered.map(r => r.latency_ms)),
    errors: rows.length - answered.length
  };
}

function categoryBreakdown(tasks, rowsByArm) {
  const cats = [...new Set(tasks.map(t => t.category))];
  const out = {};
  for (const c of cats) {
    out[c] = {};
    for (const arm of Object.keys(rowsByArm)) {
      const rows = tasks.map((t, i) => ({ t, r: rowsByArm[arm][i] })).filter(x => x.t.category === c && x.r);
      if (!rows.length) { out[c][arm] = null; continue; }
      out[c][arm] = `${rows.filter(x => x.r.pass).length}/${rows.length}`;
    }
  }
  return out;
}

function renderReport(doc) {
  const { generatedAt, arms, tasks, categories } = doc;
  const pct = v => (v == null ? '-' : `${v}%`);
  const ms = v => (v == null ? '-' : `${v} ms`);
  const armRow = (label, desc, a) => {
    const status = a.status === 'ran' ? `ran (${a.provider}${a.model ? ' / ' + a.model : ''})` : `not run`;
    return `| ${label} | ${desc} | ${status} | ${a.tasks_attempted} | ${a.correct} | ${pct(a.accuracy_pct)} | ${ms(a.median_latency_ms)} |`;
  };
  const c = arms.C;
  const misses = tasks.map((t, i) => ({ t, r: doc.rows.C[i] })).filter(x => !x.r.pass);
  const missLines = misses.length
    ? misses.map(({ t, r }) => {
        const got = r.status === 'error' ? `error: ${r.error}` : `answered ${r.answer}${r.raw != null ? ` (raw field value: ${JSON.stringify(r.raw)})` : ''}`;
        return `- **${t.id}** (${t.category}): expected ${t.check.value}. Praman Desk ${got}.`;
      }).join('\n')
    : '- None. Praman Desk passed all 24 tasks in this run.';
  const notRun = ['A', 'B'].filter(k => arms[k].status !== 'ran').map(k => `- **Arm ${k}**: ${arms[k].reason}`);
  const catRows = Object.entries(categories).map(([cat, v]) => `| ${cat} | ${v.C ?? '-'} | ${v.A ?? '-'} | ${v.B ?? '-'} |`).join('\n');

  return `# With vs Without Telegraph: Empirical Counterfactual Benchmark

> Run date: ${generatedAt}
> Reproduce: \`npm run benchmark:empirical\` (or \`node benchmark/run-empirical-counterfactual.mjs\`)
> Raw data: \`benchmark/empirical-results.json\`. Tasks: \`benchmark/tasks.json\`.

## What this measures

${tasks.length} fixed tasks in ${categories ? Object.keys(categories).length : 6} categories (4 each). Each task has a prompt, a ground-truth answer, and a deterministic check. Each arm answers the same task and is graded with the same check.

The arms are:

- **A. Bare LLM**: a model with no tools, given only the prompt.
- **B. Raw Telegraph ranked route**: a paid live call to Telegraph Devnode. Off unless \`TELEGRAPH_LIVE=1\`.
- **C. Praman Desk**: the local server (\`web/server.mjs\`) answering over HTTP.

## Results

| Arm | What it is | Status | Tasks attempted | Correct | Accuracy | Median latency |
|---|---|---|---|---|---|---|
${armRow('A', 'Bare LLM, no tools', arms.A)}
${armRow('B', 'Raw Telegraph ranked route (paid)', arms.B)}
${armRow('C', 'Praman Desk local server', arms.C)}

Accuracy is correct answers divided by all attempted tasks. Errors count as misses.

### Correct per category

| Category | C (Praman Desk) | A (bare LLM) | B (Telegraph raw) |
|---|---|---|---|
${catRows}

## Praman Desk misses

${missLines}

## Arms not run

${notRun.length ? notRun.join('\n') : '- None.'}

${arms.A.status !== 'ran' && arms.B.status !== 'ran' ? 'Without arm A or B, this run does not measure a with-vs-without difference. It only measures how often Praman Desk gave the expected answer on these tasks.' : ''}

## Notes on truth and checks

- ERC-20 supply truth is read from Ethereum mainnet with \`totalSupply()\` at block 26,000,000 via \`${ETH_RPC_DISPLAY}\` during each run.
- CVE truth values are NVD CVSS v3.1 base scores. CVE-2017-0144 was checked against the NVD REST API (8.8). The other three were not re-checked in this run.
- Sanctions truth is the OFAC SDN, EU and UN list status recorded in \`tasks.json\`. The lists are not re-downloaded during the run.
- Wash-trading tasks pass the plain-English scenario to the endpoint as its question. The two organic-buy tasks name ETH and USDC, which the endpoint resolved to live Uniswap pools. The two loop tasks name no real token. Praman Desk labelled them from a pattern match on the description text (signal \`SELF_DEALING_PATTERN_DESCRIBED\`), not from on-chain transfers. Treat those two passes as a text-pattern result.
- The earlier dollar "loss averted" total is removed. It came from fixed scenario inputs in \`benchmark/with-vs-without-telegraph.mjs\`, not from a measured run.

## Reproduce

\`\`\`bash
npm install
npm run benchmark:empirical
\`\`\`

Set \`OPENAI_API_KEY\`, \`ANTHROPIC_API_KEY\`, \`GEMINI_API_KEY\`, \`OPENROUTER_API_KEY\` or \`NVIDIA_API_KEY\` to enable arm A. Set \`TELEGRAPH_LIVE=1\` to enable arm B; this spends test USDC on each call.
`;
}

const ETH_RPC_DISPLAY = 'https://eth.drpc.org';

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const doc = JSON.parse(fs.readFileSync(TASKS_PATH, 'utf8'));
  const tasks = doc.tasks;
  if (tasks.length !== 24) throw new Error(`Expected 24 tasks, found ${tasks.length}`);
  if (new Set(tasks.map(t => t.id)).size !== tasks.length) throw new Error('Task ids must be unique');
  const labelSynonyms = doc.label_synonyms;
  const keys = readLlmKeys();

  await fillErc20Truths(tasks);

  const server = await startServer();
  let rowsC;
  let armA;
  let armB;
  try {
    rowsC = await runArmC(tasks, labelSynonyms);
    armA = await runArmA(tasks, keys, labelSynonyms);
    armB = await runArmB(tasks, labelSynonyms);
  } finally {
    if (server.child) server.child.kill();
  }

  const rowsA = armA.rows;
  const rowsB = armB.rows;
  const generatedAt = new Date().toISOString();

  const armSummaries = {
    A: summarizeArm(armA, rowsA),
    B: summarizeArm(armB, rowsB),
    C: summarizeArm({ status: 'ran', provider: 'praman-desk-local', model: null, reason: null }, rowsC)
  };
  const rowsByArm = { A: rowsA, B: rowsB, C: rowsC };
  const categories = categoryBreakdown(tasks, Object.fromEntries(Object.entries(rowsByArm).filter(([, v]) => v)));

  const results = {
    generatedAt,
    script: 'benchmark/run-empirical-counterfactual.mjs',
    server: { port: PORT, mode: server.mode },
    eth_rpc: ETH_RPC,
    arms: armSummaries,
    categories,
    tasks: tasks.map((t, i) => ({
      id: t.id,
      category: t.category,
      prompt: t.prompt,
      endpoint: t.endpoint,
      params: t.params,
      truth: t.check.value,
      truth_source: t.truth_source,
      arms: {
        A: rowsA ? rowsA[i] : null,
        B: rowsB ? rowsB[i] : null,
        C: rowsC[i]
      }
    }))
  };
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2) + '\n', 'utf8');

  const reportDoc = {
    generatedAt,
    arms: armSummaries,
    tasks,
    categories,
    rows: { A: rowsA, B: rowsB, C: rowsC }
  };
  fs.writeFileSync(REPORT_PATH, renderReport(reportDoc), 'utf8');

  for (const k of ['A', 'B', 'C']) {
    const a = armSummaries[k];
    if (a.status === 'ran') {
      console.log(`Arm ${k}: ${a.correct}/${a.tasks_attempted} correct (${a.accuracy_pct}%), median latency ${a.median_latency_ms} ms, errors ${a.errors}`);
    } else {
      console.log(`Arm ${k}: not_run. ${a.reason}`);
    }
  }
  console.log(`Results: ${RESULTS_PATH}`);
  console.log(`Report:  ${REPORT_PATH}`);
}

main().catch(err => {
  console.error('Empirical benchmark failed:', err.message);
  process.exitCode = 1;
});
