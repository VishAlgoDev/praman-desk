#!/usr/bin/env node
/**
 * Build EvalPool preference pairs whose chosen side is a transaction receipt we fetched.
 *
 * The rows this replaces were written by hand: nine of the fifteen on-chain rows named
 * transactions that do not exist, and three of the five that do exist carried a block number the
 * receipt contradicts. Volume from that source is not evidence, so this builds rows only where
 * the chain answers, and composes the chosen side from the receipt fields rather than prose.
 *
 * Usage:
 *   node scripts/build-evalpool-verified.mjs [--limit N] [--out eval-data/verified/onchain.jsonl]
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const RPC = process.env.SEPOLIA_RPC || 'https://sepolia.drpc.org';
const CHAIN_ID = 11155111;
const TX_RE = /^0x[0-9a-fA-F]{64}$/;

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const limit = Number(arg('--limit', '0')) || Infinity;
const out = arg('--out', 'eval-data/verified/onchain_tx_lookup_general.jsonl');

function collectHashes() {
  const found = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if (typeof v === 'string' && TX_RE.test(v) && /tx/i.test(k)) found.add(v);
      else walk(v);
    }
  };
  for (const f of readdirSync('evidence').filter((f) => f.endsWith('.json'))) {
    try {
      walk(JSON.parse(readFileSync(join('evidence', f), 'utf8')));
    } catch {}
  }
  return [...found];
}

async function receipt(hash) {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [hash] }),
    signal: AbortSignal.timeout(20000)
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error.message);
  return body.result;
}

const rows = [];
const skipped = [];
for (const hash of collectHashes()) {
  if (rows.length >= limit) break;
  let rc;
  try {
    rc = await receipt(hash);
  } catch (e) {
    skipped.push(`${hash} (${e.message})`);
    continue;
  }
  if (!rc) {
    skipped.push(`${hash} (no receipt)`);
    continue;
  }
  const block = parseInt(rc.blockNumber, 16);
  const status = rc.status;
  const gasUsed = parseInt(rc.gasUsed, 16);
  const value = BigInt(rc.value || '0x0').toString();
  const ok = status === '0x1';
  const observedAt = new Date().toISOString();
  const receiptSha = createHash('sha256').update(JSON.stringify(rc)).digest('hex');

  rows.push({
    intent: 'ONCHAIN_TX_LOOKUP_GENERAL',
    prompt: `Verify the execution status, block number, gas used, sender and recipient of Ethereum Sepolia transaction ${hash}.`,
    chosen: `ONCHAIN TX VERDICT: ${ok ? 'SUCCESS (CONFIRMED)' : 'FAILED (CONFIRMED)'}. `
      + `Network: Ethereum Sepolia (chainId ${CHAIN_ID}). Status: ${status}. Block: ${block}. `
      + `Gas used: ${gasUsed}. From: ${rc.from}. To: ${rc.to}. Value: ${value} wei. Logs: ${(rc.logs || []).length}. `
      + `Read from eth_getTransactionReceipt at ${observedAt}.`,
    rejected: `ONCHAIN TX VERDICT: ${ok ? 'FAILED. The transaction reverted' : 'SUCCESS. The transaction executed'}; `
      + `no receipt was read.`,
    label_kind: 'preference_pair',
    provenance: {
      source_kind: 'block_explorer',
      source_url: `https://sepolia.etherscan.io/tx/${hash}`,
      derivation: 'eth_getTransactionReceipt',
      rpc: RPC,
      observed_at: observedAt,
      receipt_sha256: receiptSha,
      block,
      status
    }
  });
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));

console.log(`wrote ${rows.length} rows to ${out}`);
if (skipped.length) {
  console.log(`skipped ${skipped.length} hashes that the chain did not confirm:`);
  for (const s of skipped.slice(0, 10)) console.log(`  ${s}`);
  if (skipped.length > 10) console.log(`  ... and ${skipped.length - 10} more`);
}
if (!rows.length) {
  console.error('no row was built: nothing here can be submitted as attested');
  process.exitCode = 1;
}
