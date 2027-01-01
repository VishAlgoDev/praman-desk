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
  if (!files.length) {
    for (const dir of ['eval-data/verified', 'eval-data/verified-wave2', 'eval-data/verified-wave3', 'eval-data/verified-wave4', 'eval-data/verified-wave5', 'eval-data/verified-wave6']) {
      if (!existsSync(dir)) continue;
      files.push(...readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().map((f) => `${dir}/${f}`));
    }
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

async function recheckFrankfurter(row) {
  const p = row.provenance || {};
  const res = await fetch(p.source_url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) return [`frankfurter answered HTTP ${res.status}`];
  const body = await res.json();
  const rate = body.rates?.[p.quote];
  if (typeof rate !== 'number') return [`frankfurter has no ${p.quote} rate for ${p.rate_date}`];
  const problems = [];
  if (Number(rate) !== Number(p.rate)) problems.push(`rate ${rate} is not the ${p.rate} the row records`);
  if (!String(row.chosen).includes(String(rate))) problems.push(`rate ${rate} does not appear in the chosen text`);
  return problems;
}

async function recheckWorldBank(row) {
  const p = row.provenance || {};
  const res = await fetch(p.source_url, { signal: AbortSignal.timeout(45000) });
  if (res.status !== 200) return [`World Bank answered HTTP ${res.status}`];
  const body = await res.json();
  const obs = (Array.isArray(body) ? body[1] : null) || [];
  const hit = obs.find((o) => o.date === p.year);
  if (!hit) return [`World Bank has no observation for ${p.year}`];
  if (hit.value === null || hit.value === undefined) return [`World Bank value for ${p.year} is null`];
  const problems = [];
  if (Number(hit.value) !== Number(p.value)) problems.push(`value ${hit.value} is not the ${p.value} the row records`);
  if (!String(row.chosen).includes(String(hit.value))) problems.push(`value ${hit.value} does not appear in the chosen text`);
  return problems;
}

async function recheckDbnomics(row) {
  const p = row.provenance || {};
  const res = await fetch(p.source_url, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) return [`DBnomics answered HTTP ${res.status}`];
  const doc = (await res.json()).series?.docs?.[0];
  if (!doc) return ['DBnomics returned no series'];
  const i = (doc.period || []).indexOf(String(p.year));
  if (i < 0) return [`DBnomics has no observation for ${p.year}`];
  const value = doc.value?.[i];
  if (value === null || value === undefined) return [`DBnomics value for ${p.year} is null`];
  const problems = [];
  if (Number(value) !== Number(p.value)) problems.push(`value ${value} is not the ${p.value} the row records`);
  if (!String(row.chosen).includes(String(value))) problems.push(`value ${value} does not appear in the chosen text`);
  return problems;
}

async function recheckCrossref(row) {
  const p = row.provenance || {};
  const res = await fetch(p.source_url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(45000)
  });
  if (!res.ok) return [`Crossref answered HTTP ${res.status} for ${p.doi}`];
  const message = (await res.json()).message || {};
  const title = (message.title || []).map((t) => String(t).trim()).filter(Boolean)[0];
  if (!title) return [`Crossref holds no title for ${p.doi}`];
  const problems = [];
  if (title !== p.title) problems.push(`title "${title}" is not the "${p.title}" the row records`);
  if (!String(row.chosen).includes(title)) problems.push('the title does not appear in the chosen text');
  const year = ((message.published || message.issued || {}).dateParts
    || (message.published || message.issued || {})['date-parts'])?.[0]?.[0];
  if (year && String(year) !== String(p.year)) problems.push(`year ${year} is not the ${p.year} the row records`);
  return problems;
}

async function recheckOpenMeteo(row) {
  const p = row.provenance || {};
  const res = await fetch(p.source_url, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) return [`Open-Meteo answered HTTP ${res.status}`];
  const body = await res.json();
  const daily = body.daily || {};
  const i = (daily.time || []).indexOf(p.date);
  if (i < 0) return [`Open-Meteo has no reading for ${p.date}`];
  const tMax = (daily.temperature_2m_max || [])[i];
  const tMin = (daily.temperature_2m_min || [])[i];
  if (tMax === null || tMax === undefined || tMin === null || tMin === undefined) {
    return [`Open-Meteo reading for ${p.date} is null`];
  }
  const problems = [];
  if (Number(tMax) !== Number(p.temperature_2m_max)) problems.push(`maximum ${tMax} is not the ${p.temperature_2m_max} the row records`);
  if (Number(tMin) !== Number(p.temperature_2m_min)) problems.push(`minimum ${tMin} is not the ${p.temperature_2m_min} the row records`);
  if (!String(row.chosen).includes(String(tMax))) problems.push(`maximum ${tMax} does not appear in the chosen text`);
  if (!String(row.chosen).includes(String(tMin))) problems.push(`minimum ${tMin} does not appear in the chosen text`);
  return problems;
}

let ofacCache = null;
function recheckOfac(row) {
  const p = row.provenance || {};
  if (!ofacCache) {
    try {
      ofacCache = JSON.parse(readFileSync('data/sdn-snapshot.json', 'utf8')).entries || [];
    } catch (e) {
      return [`cannot read the snapshot: ${e.message}`];
    }
  }
  const hit = ofacCache.find((e) => String(e[0]) === String(p.uid));
  if (!hit) return [`uid ${p.uid} is not in the snapshot`];
  const problems = [];
  if (p.name && hit[1] !== p.name) problems.push(`snapshot name ${hit[1]} is not the ${p.name} the row records`);
  else if (!String(row.chosen).includes(hit[1])) problems.push(`snapshot name ${hit[1]} does not appear in the chosen text`);
  if (p.program && hit[3] !== p.program) problems.push(`snapshot programme ${hit[3]} is not the ${p.program} the row records`);
  if (p.list_type && hit[5] !== p.list_type) problems.push(`snapshot list ${hit[5]} is not the ${p.list_type} the row records`);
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
  const KINDS = [
    { kind: 'nvd_api', delay: 6500 },
    { kind: 'gleif_api', delay: 1500 },
    { kind: 'frankfurter_api', delay: 300 },
    { kind: 'worldbank_api', delay: 700 },
    { kind: 'dbnomics_wdi', delay: 400 },
    { kind: 'crossref_api', delay: 250 },
    { kind: 'openmeteo_archive', delay: 400 },
    // Local file, so every row is checked rather than a sample.
    { kind: 'ofac_snapshot', delay: 0, exhaustive: true }
  ];
  for (const { kind, delay, exhaustive } of KINDS) {
    const ofKind = all.filter((x) => x.row.provenance?.source_kind === kind);
    if (!ofKind.length) continue;
    const step = Math.max(1, Math.floor(ofKind.length / SAMPLE_N));
    const picks = exhaustive ? ofKind : ofKind.filter((_, i) => i % step === 0).slice(0, SAMPLE_N);
    let ok = 0;
    let bad = 0;
    let limited = 0;
    for (const [n, pick] of picks.entries()) {
      if (n > 0 && delay) await new Promise((r) => setTimeout(r, delay));
      let problems;
      try {
        problems = kind === 'nvd_api' ? await recheckNvd(pick.row)
          : kind === 'gleif_api' ? await recheckGleif(pick.row)
          : kind === 'frankfurter_api' ? await recheckFrankfurter(pick.row)
          : kind === 'worldbank_api' ? await recheckWorldBank(pick.row)
          : kind === 'dbnomics_wdi' ? await recheckDbnomics(pick.row)
          : kind === 'crossref_api' ? await recheckCrossref(pick.row)
          : kind === 'openmeteo_archive' ? await recheckOpenMeteo(pick.row)
          : recheckOfac(pick.row);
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
    console.log(`${exhaustive ? 'checked' : 're-fetched'} ${ok + bad}/${ofKind.length} ${kind} rows: ${ok} matched the source, ${bad} did not`
      + (limited ? ', stopped early on a rate limit' : ''));
    if (bad) process.exitCode = 1;
  }
}
process.exitCode = unsound === 0 ? 0 : 1;
