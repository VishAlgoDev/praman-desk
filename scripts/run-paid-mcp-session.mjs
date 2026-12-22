#!/usr/bin/env node
/**
 * Run one paid MCP session against the devnode and record it.
 *
 * Why this exists: the Season II rules count a paid machine-to-machine session per day, and an
 * unpaid call does not count. This drives the same 402 -> EIP-3009 escrow -> X-PAYMENT path the
 * buyer library uses, against our own active miners and a couple of independent ranked miners, and
 * writes a dated record with the transaction hash and its receipt status.
 *
 * Two properties matter more than the number of calls:
 *   - the spend cap is hard. Every call is priced from its 402 challenge before anything is signed,
 *     and a call whose price would take the total past --max-usd is skipped, not attempted.
 *   - a call is only recorded as settled when the chain agrees. The receipt status must be success
 *     (0x1); a 200 response without a confirmed receipt is recorded as unverified.
 *
 * Usage:
 *   node scripts/run-paid-mcp-session.mjs --dry-run          # price the calls, sign nothing
 *   node scripts/run-paid-mcp-session.mjs --max-usd 0.15     # live; needs a funded wallet
 *
 * Options:
 *   --max-usd <n>     hard ceiling for the whole session (default 0.15)
 *   --calls <n>       most calls to make (default 5)
 *   --independent <n> independent ranked miners to include (default 2)
 *   --miners <ids>    comma-separated miner ids to force into the session
 *   --date <Y-M-D>    evidence file name (default: today, UTC)
 *   --out <dir>       evidence directory (default: evidence/mcp-paid)
 *   --dry-run         probe the 402 challenges and stop before signing
 */
import fs from 'node:fs';
import path from 'node:path';
import { createPublicClient, http } from 'viem';
import { sepolia } from 'viem/chains';
import { purchaseTelegraphSignal } from '../examples/lib/telegraph-live-buyer.mjs';

const NODE_URL = process.env.TELEGRAPH_NODE_URL || 'https://devnode.telegraphprotocol.com';
const RPC_URL = process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';
const NETWORK = 'eip155:11155111';
const TEST_USDC = process.env.TEST_USDC || '0xcc194e1a843B658526D0D5C431f670028582Ae17';
const CLIENT = 'praman-desk/run-paid-mcp-session';
const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function parseArgs(argv) {
  const out = { maxUsd: 0.15, calls: 5, independent: 2, miners: [], date: null, out: 'evidence/mcp-paid', dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => {
      const v = argv[i + 1];
      if (v === undefined) throw new Error(`${a} needs a value`);
      i += 1;
      return v;
    };
    if (a === '--max-usd') out.maxUsd = Number(next());
    else if (a === '--calls') out.calls = Number(next());
    else if (a === '--independent') out.independent = Number(next());
    else if (a === '--miners') out.miners = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--date') out.date = next();
    else if (a === '--out') out.out = next();
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]); process.exit(0); }
    else throw new Error(`unknown option ${a}`);
  }
  if (!Number.isFinite(out.maxUsd) || out.maxUsd <= 0) throw new Error('--max-usd must be a positive number');
  if (out.maxUsd > 1) throw new Error('--max-usd above 1.00 is refused: this session is not a funding channel');
  if (!Number.isInteger(out.calls) || out.calls < 1) throw new Error('--calls must be a positive integer');
  return out;
}

const decodeB64Json = (v) => {
  if (!v) return null;
  try { return JSON.parse(Buffer.from(String(v), 'base64').toString('utf8')); } catch { return null; }
};

/** Price of the escrow challenge, in USD, or null when the challenge carries no amount. */
function priceOf(challenge) {
  const accepts = challenge?.accepts || [];
  for (const a of accepts) {
    const m = String(a?.extra?.message || '').match(/Amount:\s*(\d+)\s*uUSDC/);
    if (m) return { usd: Number(m[1]) / 1e6, raw: m[1], payTo: a.payTo, scheme: a.scheme, network: a.network };
  }
  return null;
}

/** A plausible value for a parameter the engine names in its 400. */
function placeholderFor(name, type, intent = '') {
  if (/number|integer|float/.test(type)) return 100;
  if (/amount|qty|quantity|price|value|total|count/.test(name)) return 100;
  // FX_NOW_EUR serves EUR only and rejects any other currency, so the intent name is the authority.
  const pinned = String(intent).match(/_([A-Z]{3})$/);
  if (/currency|quote|base/.test(name) && pinned) return pinned[1];
  if (/^to_|quote|target/.test(name)) return 'EUR';
  if (/currency|base/.test(name)) return 'USD';
  if (/jurisdiction|country/.test(name)) return 'DE';
  if (/symbol|asset|ticker/.test(name)) return 'BTC';
  if (/domain|host|url|endpoint/.test(name)) return 'example.com';
  if (/address|wallet/.test(name)) return '0x0000000000000000000000000000000000000001';
  if (/chain|network/.test(name)) return 'ethereum';
  if (/cve/.test(name)) return 'CVE-2021-44228';
  if (/date|period|as_of|since/.test(name)) return new Date().toISOString().slice(0, 10);
  if (/email/.test(name)) return 'ops@example.com';
  return 'example';
}

/**
 * Ask without paying and return the 402 challenge.
 *
 * The engine answers a body it cannot route with 400 and lists the parameters the intent takes, so
 * the first attempt is an empty param set and the second fills exactly what it named. That keeps
 * the runner usable across the ~90 intents a miner may advertise without a hard-coded schema per
 * intent.
 */
async function probeAsk(minerId, intent, params = null) {
  const endpoint = `${NODE_URL}/engine/v1/ask/${minerId}`;
  const post = async (body) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    return res;
  };

  let res = await post(params ? { intent, params } : { intent, params: {} });
  let used = params;
  if (res.status === 400 && !params) {
    const detail = await res.json().catch(() => null);
    const problems = detail?.problems || [];
    const named = problems.filter((p) => p.code === 'missing').map((p) => ({
      name: p.param,
      type: String(p.message || '').match(/\(([a-z]+)\)/)?.[1] || 'string',
    }));
    if (named.length) {
      used = Object.fromEntries(named.map((p) => [p.name, placeholderFor(p.name, p.type, intent)]));
      res = await post({ intent, params: used });
    }
    if (res.status === 400) {
      return { status: 400, price: null, params: used, error: detail?.message || 'invalid_params' };
    }
  }
  if (res.status !== 402) {
    const text = await res.text().catch(() => '');
    return { status: res.status, price: null, params: used, error: `expected 402, got ${res.status}: ${text.slice(0, 160)}` };
  }
  const challenge = decodeB64Json(res.headers.get('PAYMENT-REQUIRED') || res.headers.get('payment-required'));
  return { status: 402, price: priceOf(challenge), params: used, challenge };
}

async function fetchMiners() {
  const res = await fetch(`${NODE_URL}/api/miners`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`miner registry returned ${res.status}`);
  const data = await res.json();
  const list = Array.isArray(data) ? data : data.miners || [];
  return list.filter((m) => m && m.id != null);
}

/** The registry returns scores as [{intent_id, score, rank}], newest epoch only. */
const scoreRows = (m) => (Array.isArray(m.scores) ? m.scores : []);

/** Our miners are the ones pointed at our own deployment; the rest are ranked by best score. */
function pickTargets(miners, opts) {
  const forced = new Set(opts.miners.map(String));
  const best = (m) => Math.max(0, ...scoreRows(m).map((s) => Number(s.score) || 0));
  const ours = miners.filter((m) => forced.has(String(m.id)) || /praman-desk/i.test(String(m.base_url || m.baseUrl || '')));
  const others = miners
    .filter((m) => !ours.includes(m))
    .sort((a, b) => best(b) - best(a));
  const targets = [...ours];
  for (const m of others) {
    if (targets.filter((t) => !ours.includes(t)).length >= opts.independent) break;
    targets.push(m);
  }
  return targets.slice(0, opts.calls);
}

/**
 * Intents to try for a miner, strongest first.
 *
 * A miner can be scored on an intent the engine will not build a request for (it answers 503
 * no_compatible_miner), so one intent is not enough: the runner walks down the list until one
 * prices. Nothing scored yet falls back to what the miner advertises.
 */
function intentsFor(miner, limit = 4) {
  const scored = scoreRows(miner).filter((s) => Number(s.score) > 0)
    .sort((a, b) => Number(b.score) - Number(a.score))
    .map((s) => s.intent_id);
  const advertised = miner.supported_intents || [];
  return [...new Set([...scored, ...advertised])].slice(0, limit);
}

async function receiptStatus(txHash) {
  if (!txHash) return null;
  const client = createPublicClient({ chain: sepolia, transport: http(RPC_URL) });
  const receipt = await client.getTransactionReceipt({ hash: txHash });
  return receipt?.status ?? null;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const date = opts.date || new Date().toISOString().slice(0, 10);
  const miners = await fetchMiners();
  const targets = pickTargets(miners, opts);
  if (!targets.length) throw new Error('no miners to call: the registry returned nothing usable');

  const calls = [];
  let spent = 0;
  let blocked = 0;

  for (const miner of targets) {
    const candidates = intentsFor(miner);
    if (!candidates.length) { calls.push({ miner_id: miner.id, skipped: 'no scored or advertised intent' }); continue; }
    let intent = candidates[0];
    let probe = { status: 0, price: null };
    for (const candidate of candidates) {
      probe = await probeAsk(miner.id, candidate).catch((err) => ({ status: 0, price: null, error: err.message }));
      if (probe.price) { intent = candidate; break; }
    }
    if (!probe.price) {
      calls.push({ miner_id: miner.id, miner_name: miner.name || null, intent: candidates[0], status: probe.status,
        params: probe.params || null, tried: candidates,
        skipped: probe.error || 'challenge carried no escrow amount' });
      continue;
    }
    if (spent + probe.price.usd > opts.maxUsd + 1e-9) {
      blocked += 1;
      calls.push({ miner_id: miner.id, miner_name: miner.name || null, intent, price_usd: probe.price.usd,
        skipped: `would take the session to $${(spent + probe.price.usd).toFixed(4)}, over --max-usd $${opts.maxUsd.toFixed(2)}` });
      continue;
    }

    if (opts.dryRun) {
      calls.push({ miner_id: miner.id, miner_name: miner.name || null, intent, params: probe.params || null,
        price_usd: probe.price.usd, dry_run: true, would_pay: true, pay_to: probe.price.payTo });
      spent += probe.price.usd;
      continue;
    }

    const paid = await purchaseTelegraphSignal({ intent, params: probe.params, minerId: miner.id, live: true });
    let status = null;
    let receiptError = null;
    try {
      status = await receiptStatus(paid.txHash);
    } catch (err) {
      receiptError = err.message;
    }
    const settled = Boolean(paid.ok && paid.txHash && status === 'success');
    if (settled) spent += Number(paid.costUsdc || probe.price.usd);

    calls.push({
      miner_id: miner.id,
      miner_name: paid.minerName || miner.name || null,
      intent: paid.intent || intent,
      params: probe.params || null,
      price_usd: Number(paid.chargedUsdc ?? paid.costUsdc ?? probe.price.usd),
      authorized_usdc: paid.authorizedUsdc ?? null,
      charged_usdc: paid.chargedUsdc ?? null,
      cost_basis: paid.cost_basis || null,
      payment_proof: paid.payment_proof || null,
      mode: paid.mode,
      settled,
      tx_hash: paid.txHash || null,
      receipt_status: status,
      receipt_error: receiptError,
      signal_hash: paid.signalHash || null,
      error: paid.error || null,
    });
  }

  const record = {
    date,
    generated_at: new Date().toISOString(),
    client: CLIENT,
    version: VERSION,
    network: NETWORK,
    network_name: 'sepolia',
    uUSDC: TEST_USDC,
    node: NODE_URL,
    dry_run: opts.dryRun,
    max_usd: opts.maxUsd,
    spent_usd: Number(spent.toFixed(6)),
    blocked_by_cap: blocked,
    calls,
  };

  const dir = path.resolve(opts.out);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${date}.json`);
  fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);

  const paidCount = calls.filter((c) => c.settled).length;
  console.log(`${opts.dryRun ? 'dry run' : 'session'}: ${calls.length} call(s), ${paidCount} settled, `
    + `$${record.spent_usd.toFixed(4)} of $${opts.maxUsd.toFixed(2)}${blocked ? `, ${blocked} blocked by the cap` : ''}`);
  console.log(`wrote ${file}`);

  if (!opts.dryRun) {
    const failed = calls.filter((c) => !c.skipped && !c.settled);
    if (failed.length) {
      console.error(`${failed.length} paid call(s) did not settle; see ${file}`);
      process.exit(1);
    }
  }
}

main().catch((err) => {
  console.error(`run-paid-mcp-session: ${err.message}`);
  process.exit(1);
});
