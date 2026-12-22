#!/usr/bin/env node
/**
 * Check EvalPool rows before they are submitted, because a pool is only worth what an auditor
 * can confirm. Every row must carry a provenance URL that is not our own retired host, must not
 * repeat another row, and — when it names a transaction — must name one the chain agrees with.
 *
 * Usage:
 *   node scripts/validate-evalpool-rows.mjs <file.ndjson> [...] [--onchain] [--rpc URL]
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const RPC = (() => {
  const i = process.argv.indexOf('--rpc');
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : (process.env.SEPOLIA_RPC || 'https://sepolia.drpc.org');
})();
const ONCHAIN = process.argv.includes('--onchain');
const VERIFY_SOURCES = process.argv.includes('--verify-sources');
const SAMPLE_N = (() => {
  const i = process.argv.indexOf('--sample');
  return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : 25;
})();
const VALUE_FLAGS = new Set(['--sample', '--rpc']);
const files = [];
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    if (VALUE_FLAGS.has(argv[i])) { i += 1; continue; }
    if (!argv[i].startsWith('--')) files.push(argv[i]);
  }
  if (!files.length && existsSync('eval-data/verified')) {
    files.push(...readdirSync('eval-data/verified').filter((f) => f.endsWith('.jsonl')).sort().map((f) => `eval-data/verified/${f}`));
  }
}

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

const NVD_FAMILIES = ['cvssMetricV31', 'cvssMetricV40', 'cvssMetricV30', 'cvssMetricV2'];

async function recheckNvd(row) {
  const id = (String(row.prompt).match(/CVE-\d{4}-\d{4,}/) || [])[0];
  if (!id) return ['no CVE id in the prompt'];
  const res = await fetch(`https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${id}`, {
    signal: AbortSignal.timeout(60000)
  });
  if (res.status === 403 || res.status === 429) return [`RATE LIMITED (HTTP ${res.status})`];
  if (!res.ok) return [`NVD answered HTTP ${res.status}`];
  const body = await res.json();
  const cve = body.vulnerabilities?.[0]?.cve;
  if (!cve) return [`NVD has no record for ${id}`];
  const metrics = cve.metrics || {};
  const data = NVD_FAMILIES.map((f) => (metrics[f] || [])[0]?.cvssData).find((d) => d && typeof d.baseScore === 'number');
  if (!data) return [`NVD publishes no CVSS metric for ${id}`];
  const problems = [];
  if (!String(row.chosen).includes(`base score ${data.baseScore}`)) problems.push(`score ${data.baseScore} is not what the row says`);
  if (data.vectorString && !String(row.chosen).includes(data.vectorString)) problems.push(`vector ${data.vectorString} is not what the row says`);
  return problems;
}

async function recheckGleif(row) {
  const lei = (String(row.prompt).match(/LEI ([A-Z0-9]{20})/) || [])[1];
  if (!lei) return ['no LEI in the prompt'];
  const res = await fetch(`https://api.gleif.org/api/v1/lei-records/${lei}`, {
    headers: { accept: 'application/vnd.api+json' },
    signal: AbortSignal.timeout(45000)
  });
  if (res.status === 429) return ['RATE LIMITED (HTTP 429)'];
  if (!res.ok) return [`GLEIF answered HTTP ${res.status}`];
  const a = (await res.json()).data?.attributes;
  if (!a) return [`GLEIF has no record for ${lei}`];
  const problems = [];
  const name = a.entity?.legalName?.name;
  if (name && !String(row.chosen).includes(name)) problems.push(`legal name "${name}" is not what the row says`);
  const regStatus = a.registration?.status;
  if (regStatus && !String(row.chosen).includes(regStatus)) problems.push(`registration status ${regStatus} is not what the row says`);
  return problems;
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

// ---------------------------------------------------------------------------
// Re-fetch spot check. A row that names the NVD or the GLEIF can be held against that source,
// which is the only way to tell a recorded field from invented prose. Sampled evenly rather than
// exhaustively, because the NVD allows 5 requests per 30 seconds.
// ---------------------------------------------------------------------------
if (VERIFY_SOURCES) {
  const all = [];
  for (const file of files) {
    for (const [i, line] of readFileSync(file, 'utf8').trim().split('\n').entries()) {
      if (!line.trim()) continue;
      try {
        all.push({ file, line: i + 1, row: JSON.parse(line) });
      } catch {}
    }
  }
  for (const kind of ['nvd_api', 'gleif_api']) {
    const ofKind = all.filter((x) => x.row.provenance?.source_kind === kind);
    if (!ofKind.length) continue;
    const step = Math.max(1, Math.floor(ofKind.length / SAMPLE_N));
    const picks = ofKind.filter((_, i) => i % step === 0).slice(0, SAMPLE_N);
    let ok = 0;
    let bad = 0;
    let limited = 0;
    for (const [n, pick] of picks.entries()) {
      if (n > 0) await new Promise((r) => setTimeout(r, kind === 'nvd_api' ? 6500 : 1500));
      let problems;
      try {
        problems = kind === 'nvd_api' ? await recheckNvd(pick.row) : await recheckGleif(pick.row);
      } catch (e) {
        problems = [`re-fetch failed: ${e.message}`];
      }
      if (problems.some((p) => p.startsWith('RATE LIMITED'))) {
        limited += 1;
        console.log(`  RATE LIMITED while re-fetching ${pick.file}:${pick.line}`);
        break;
      }
      if (problems.length) {
        bad += 1;
        console.log(`  MISMATCH ${pick.file}:${pick.line} -> ${problems.join('; ')}`);
      } else ok += 1;
    }
    console.log(`re-fetched ${ok + bad}/${ofKind.length} ${kind} rows: ${ok} matched the source, ${bad} did not`
      + (limited ? ', stopped early on a rate limit' : ''));
    if (bad) process.exitCode = 1;
  }
}
process.exitCode = unsound === 0 ? 0 : 1;
