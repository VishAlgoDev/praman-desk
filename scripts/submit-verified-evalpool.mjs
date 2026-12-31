import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const DEFAULT_DIR = path.join(rootDir, 'eval-data', 'verified');
const NODE_URL = process.env.TELEGRAPH_NODE_URL || 'https://devnode.telegraphprotocol.com';
const CHAIN_ID = '11155111';
const SUBMIT_PATH = '/api/evalpool/submissions';
const MINE_PATH = '/api/evalpool/submissions/mine';

const sha256 = buffer => crypto.createHash('sha256').update(buffer).digest('hex').toLowerCase();

export function messageFor({ intentId, bodySha256, nonce, chainId = CHAIN_ID }) {
  return [
    'Telegraph eval-pool submission v1',
    `intent_id: ${intentId}`,
    `body_sha256: ${bodySha256}`,
    `nonce: ${nonce}`,
    `chain_id: ${chainId}`
  ].join('\n');
}

// One POST carries one intent, so a file with several intents is split into one body per intent.
// The bytes posted are the bytes hashed, which is what the signature covers.
export function splitByIntent(fileText, fileName) {
  const groups = new Map();
  for (const line of fileText.split('\n')) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    const intentId = row.intent || row.intent_id;
    if (!intentId) throw new Error(`${fileName}: a row has no intent field`);
    if (!groups.has(intentId)) groups.set(intentId, []);
    groups.get(intentId).push(line);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([intentId, lines]) => {
      const body = Buffer.from(lines.join('\n') + '\n', 'utf8');
      return { intentId, rows: lines.length, body, bodySha256: sha256(body) };
    });
}

function corpusBuiltAt(filePath) {
  try {
    const iso = execFileSync('git', ['log', '-1', '--format=%cI', '--', filePath], { cwd: rootDir, encoding: 'utf8' }).trim();
    if (iso) return iso;
  } catch {}
  return fs.statSync(filePath).mtime.toISOString();
}

export function buildPlan({ dir = DEFAULT_DIR, liveRows = [], builtAt = corpusBuiltAt } = {}) {
  const files = fs.readdirSync(dir).filter(name => name.endsWith('.jsonl')).sort();
  if (!files.length) throw new Error(`no .jsonl files in ${dir}`);

  const liveByIntent = new Map();
  for (const row of liveRows) {
    if (row.status && row.status !== 'eligible') continue;
    const entry = liveByIntent.get(row.intent_id) || { count: 0, newest: null };
    entry.count += 1;
    if (!entry.newest || row.created_at > entry.newest) entry.newest = row.created_at;
    liveByIntent.set(row.intent_id, entry);
  }

  const seen = new Map();
  const groups = [];
  for (const name of files) {
    const filePath = path.join(dir, name);
    const text = fs.readFileSync(filePath, 'utf8');
    const fileSha256 = sha256(fs.readFileSync(filePath));
    const commitAt = builtAt(filePath);
    for (const group of splitByIntent(text, name)) {
      const contentKey = group.bodySha256;
      if (seen.has(contentKey)) throw new Error(`${name} duplicates ${seen.get(contentKey)} byte for byte`);
      seen.set(contentKey, name);

      const live = liveByIntent.get(group.intentId) || { count: 0, newest: null };
      // A row already on the devnode was submitted before this corpus existed, so it cannot be
      // byte-identical to a row in it. Only when a live row is newer is an overlap conceivable.
      const overlapPossible = Boolean(live.newest && live.newest >= commitAt);
      groups.push({
        file: name,
        intentId: group.intentId,
        rows: group.rows,
        fileSha256,
        bodySha256: group.bodySha256,
        body: group.body,
        corpusCommitAt: commitAt,
        liveEligible: live.count,
        liveNewest: live.newest,
        overlapPossible,
        netNew: overlapPossible ? Math.max(0, group.rows - live.count) : group.rows
      });
    }
  }

  return {
    dir,
    files: files.length,
    groups,
    rows: groups.reduce((n, g) => n + g.rows, 0),
    liveEligible: groups.reduce((n, g) => n + g.liveEligible, 0),
    netNew: groups.reduce((n, g) => n + g.netNew, 0),
    overlapPossible: groups.some(g => g.overlapPossible)
  };
}

export async function fetchLiveRows(submitter, nodeUrl = NODE_URL) {
  const url = `${nodeUrl}${MINE_PATH}?submitter=${encodeURIComponent(submitter)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`GET ${MINE_PATH} -> HTTP ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json.rows)) throw new Error(`GET ${MINE_PATH} returned no rows array`);
  return json.rows;
}

export function resolveSubmitter(explicit) {
  if (explicit) return explicit;
  if (process.env.CONTRIBUTOR_ADDRESS) return process.env.CONTRIBUTOR_ADDRESS;
  const envPath = path.join(rootDir, '.env');
  if (fs.existsSync(envPath)) {
    const match = fs.readFileSync(envPath, 'utf8').match(/^CONTRIBUTOR_ADDRESS=(0x[0-9a-fA-F]{40})/m);
    if (match) return match[1];
  }
  return null;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function postGroup(account, group, { nodeUrl, attempts = 4 }) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const signature = await account.signMessage({ message: messageFor({ intentId: group.intentId, bodySha256: group.bodySha256, nonce }) });
  const url = `${nodeUrl}${SUBMIT_PATH}?intent_id=${encodeURIComponent(group.intentId)}&submitter=${encodeURIComponent(account.address)}`;

  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-ndjson',
          'X-Evalpool-Signature': signature,
          'X-Evalpool-Nonce': nonce
        },
        body: group.body,
        signal: AbortSignal.timeout(60000)
      });
      const text = await res.text();
      let json;
      try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 400) }; }
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      return { status: res.status, ok: res.ok, response: json, nonce, attempts: attempt };
    } catch (err) {
      lastError = err;
      if (attempt === attempts) break;
      await sleep(1000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250));
    }
  }
  return { status: 0, ok: false, error: lastError?.message || 'unknown', nonce, attempts };
}

function printPlan(plan, submitter) {
  console.log(`submitter: ${submitter || '(unresolved, pass --submitter)'}`);
  console.log(`node:      ${NODE_URL}`);
  console.log(`corpus:    ${plan.dir} (${plan.files} files, ${plan.groups.length} intent groups)\n`);
  for (const group of plan.groups) {
    const overlap = group.overlapPossible
      ? `overlap possible, live row ${group.liveNewest} is not older than the corpus`
      : 'no live row can match: every live row predates this corpus';
    console.log(`${group.file} -> ${group.intentId}`);
    console.log(`  rows ${group.rows} | file sha256 ${group.fileSha256.slice(0, 16)}… | body sha256 ${group.bodySha256.slice(0, 16)}…`);
    console.log(`  live eligible ${group.liveEligible} | net-new ${group.netNew} | ${overlap}`);
  }
  console.log(`\nTOTAL rows ${plan.rows} | live eligible on these intents ${plan.liveEligible} | net-new ${plan.netNew}`);
  if (plan.overlapPossible) console.log('net-new is a lower bound: at least one live row is newer than the corpus');
}

async function main() {
  const args = process.argv.slice(2);
  const flag = name => args.includes(name);
  const value = name => {
    const i = args.indexOf(name);
    return i !== -1 ? args[i + 1] : undefined;
  };
  const submit = flag('--submit');
  const nodeUrl = value('--node') || NODE_URL;
  const dir = value('--dir') ? path.resolve(value('--dir')) : DEFAULT_DIR;
  const submitter = resolveSubmitter(value('--submitter'));

  if (!submitter && !submit) throw new Error('no submitter: pass --submitter 0x... or set CONTRIBUTOR_ADDRESS');

  const liveRows = submitter ? await fetchLiveRows(submitter, nodeUrl) : [];
  const plan = buildPlan({ dir, liveRows });

  if (flag('--json')) {
    const { groups, ...rest } = plan;
    console.log(JSON.stringify({ ...rest, submitter, groups: groups.map(({ body, ...g }) => g) }, null, 2));
  } else {
    printPlan(plan, submitter);
  }

  if (!submit) {
    if (!flag('--json')) console.log('\ndry run: nothing was signed and nothing was posted. Re-run with --submit to upload.');
    return;
  }

  const { loadOrCreateWallet } = await import('./init-wallet.mjs');
  const { account, address } = loadOrCreateWallet();
  if (address.toLowerCase() !== submitter.toLowerCase()) {
    throw new Error(`wallet ${address} does not match submitter ${submitter}`);
  }

  const results = [];
  for (const group of plan.groups) {
    const out = await postGroup(account, group, { nodeUrl });
    results.push({ file: group.file, intentId: group.intentId, rows: group.rows, bodySha256: group.bodySha256, ...out });
    const accepted = out.response?.accepted;
    const duplicate = out.response?.duplicate;
    console.log(`${out.ok ? 'ok' : 'FAIL'} ${group.intentId} -> HTTP ${out.status} accepted=${accepted ?? '?'} duplicate=${duplicate ?? '?'}`);
    await sleep(400);
  }

  const receiptsPath = value('--receipts') || path.join(rootDir, 'evidence', `evalpool-verified-receipts-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(path.dirname(receiptsPath), { recursive: true });
  fs.writeFileSync(receiptsPath, JSON.stringify({ submitter, nodeUrl, chainId: CHAIN_ID, plan: { rows: plan.rows, netNew: plan.netNew }, results }, null, 2));
  console.log(`\nreceipts: ${receiptsPath}`);

  const acceptedTotal = results.reduce((n, r) => n + Number(r.response?.accepted || 0), 0);
  const duplicateTotal = results.reduce((n, r) => n + Number(r.response?.duplicate || 0), 0);
  const rejectedTotal = results.reduce((n, r) => n + Number(r.response?.rejected || 0), 0);
  console.log(`server totals: accepted ${acceptedTotal}, duplicate ${duplicateTotal}, rejected ${rejectedTotal}`);
  if (results.some(r => !r.ok)) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch(err => {
    console.error(`error: ${err.message}`);
    process.exit(1);
  });
}
