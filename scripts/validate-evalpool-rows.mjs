#!/usr/bin/env node
/**
 * Check EvalPool rows before they are submitted, because a pool is only worth what an auditor
 * can confirm. Every row must carry a provenance URL that is not our own retired host, must not
 * repeat another row, and — when it names a transaction — must name one the chain agrees with.
 *
 * Usage:
 *   node scripts/validate-evalpool-rows.mjs <file.ndjson> [...] [--onchain] [--rpc URL]
 */
import { readFileSync } from 'node:fs';

const RPC = (() => {
  const i = process.argv.indexOf('--rpc');
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : (process.env.SEPOLIA_RPC || 'https://sepolia.drpc.org');
})();
const ONCHAIN = process.argv.includes('--onchain');
const files = process.argv.slice(2).filter((a) => !a.startsWith('--') && !a.startsWith('http'));

const TX_RE = /0x[0-9a-fA-F]{64}/g;
const RETIRED_HOST = 'praman-desk' + '.vercel.app';
// A hand-typed hash repeats a short pattern; a real one does not.
const PLACEHOLDER = /(0123456789|1234567890|abcdef|fedcba){2,}/i;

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

const seenPrompts = new Map();
let unsound = 0;
let checked = 0;

for (const file of files) {
  const lines = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean);
  console.log(`\n${file}: ${lines.length} rows`);
  for (const [i, line] of lines.entries()) {
    const where = `${file}:${i + 1}`;
    const problems = [];
    let row;
    try {
      row = JSON.parse(line);
    } catch (e) {
      console.log(`  UNSOUND ${where} -> not JSON: ${e.message}`);
      unsound += 1;
      continue;
    }
    for (const key of ['prompt', 'chosen', 'rejected']) {
      if (typeof row[key] !== 'string' || !row[key].trim()) problems.push(`${key} is missing`);
    }
    if (row.chosen && row.chosen === row.rejected) problems.push('chosen equals rejected');
    if (!row.provenance || typeof row.provenance.source_url !== 'string') problems.push('provenance.source_url is missing');
    else {
      if (!/^https:\/\//.test(row.provenance.source_url)) problems.push('source_url is not https');
      if (row.provenance.source_url.includes(RETIRED_HOST)) problems.push('source_url cites the retired host');
    }
    if (typeof row.prompt === 'string') {
      const key = row.prompt.trim().toLowerCase();
      if (seenPrompts.has(key)) problems.push(`duplicate of ${seenPrompts.get(key)}`);
      else seenPrompts.set(key, where);
    }

    const hashes = [...new Set(String(row.prompt || '').match(TX_RE) || [])];
    for (const hash of hashes) {
      if (PLACEHOLDER.test(hash)) {
        problems.push(`${hash.slice(0, 18)}… looks hand-typed, not generated`);
        continue;
      }
      if (!ONCHAIN) continue;
      let rc = null;
      try {
        rc = await receipt(hash);
      } catch (e) {
        problems.push(`${hash.slice(0, 10)}… rpc error: ${e.message}`);
        continue;
      }
      if (!rc) {
        problems.push(`${hash.slice(0, 10)}… has no receipt on this chain`);
        continue;
      }
      const block = parseInt(rc.blockNumber, 16);
      const claimedBlock = (String(row.chosen || '').match(/Block:\s*(\d+)/) || [])[1];
      if (claimedBlock && Number(claimedBlock) !== block) problems.push(`chosen says block ${claimedBlock}, receipt says ${block}`);
      const claimedStatus = (String(row.chosen || '').match(/Status:\s*(0x[01])/) || [])[1];
      if (claimedStatus && claimedStatus !== rc.status) problems.push(`chosen says status ${claimedStatus}, receipt says ${rc.status}`);
      if (/SUCCESS \(CONFIRMED\)/.test(String(row.chosen || '')) && rc.status !== '0x1') problems.push('chosen claims success, receipt is not 0x1');
      if (/FAILED \(CONFIRMED\)/.test(String(row.chosen || '')) && rc.status === '0x1') problems.push('chosen claims failure, receipt is 0x1');
    }

    checked += 1;
    if (problems.length) {
      unsound += 1;
      console.log(`  UNSOUND ${where} -> ${problems.join('; ')}`);
    }
  }
}

console.log(`\n${checked - unsound}/${checked} rows are sound${ONCHAIN ? ' (transaction hashes checked on-chain)' : ' (structural only; pass --onchain to check hashes)'}`);
process.exitCode = unsound === 0 ? 0 : 1;
