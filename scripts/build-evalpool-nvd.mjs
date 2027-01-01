#!/usr/bin/env node
/**
 * Build CVE_LOOKUP_CVSS preference pairs from the NVD API.
 *
 * Every chosen side is composed from fields the NVD returned for that CVE: score, severity,
 * vector and publish date, with the CVSS version named because the NVD carries several and
 * conflating them is how a row becomes wrong. The provenance records the query, the read time
 * and a hash of the record, so a reviewer can re-fetch and compare.
 *
 * The NVD allows 5 requests per 30 seconds without an API key, so this asks for 400 records per
 * page and sleeps between pages instead of issuing one request per CVE.
 *
 * Usage:
 *   node scripts/build-evalpool-nvd.mjs [--limit 300] [--pages 3] [--out eval-data/verified/cve_lookup_cvss.jsonl]
 */
import { preferenceRow, sha256, iso, promptsOnDisk, dedupe, writeRows, allVerifiedFiles, arg } from './lib/evalpool-row.mjs';

const API = 'https://services.nvd.nist.gov/rest/json/cves/2.0';
const PAGE_SIZE = 400;
const limit = Number(arg('--limit', '300'));
const maxPages = Number(arg('--pages', '3'));
const out = arg('--out', 'eval-data/verified/cve_lookup_cvss.jsonl');
const windowDays = Number(arg('--window-days', '120'));
const windowOffsetDays = Number(arg('--window-offset-days', '0'));

// The NVD refuses a publication range longer than 120 days with HTTP 404, so a deeper window is
// asked for as several ranges: --windows 250:120,370:30 covers days 250 to 400 back.
const windowSpecs = (() => {
  const spec = arg('--windows', '');
  if (spec) {
    const parsed = spec.split(',').map((part) => {
      const [offset, days] = part.split(':').map(Number);
      return { offset, days };
    }).filter((w) => Number.isFinite(w.offset) && Number.isFinite(w.days) && w.days > 0 && w.days <= 120);
    if (parsed.length) return parsed;
  }
  return [{ offset: windowOffsetDays, days: windowDays }];
})();

function windowParams({ offset, days }) {
  const end = new Date(Date.now() - offset * 86400000);
  const start = new Date(end.getTime() - days * 86400000);
  return new URLSearchParams({
    pubStartDate: start.toISOString().replace(/\.\d{3}Z$/, '.000'),
    pubEndDate: end.toISOString().replace(/\.\d{3}Z$/, '.000'),
    resultsPerPage: String(PAGE_SIZE)
  });
}

// Prefer v3.1, which is what the intent name refers to, then the newer 4.0, then 3.0, then 2.0.
const FAMILIES = [
  ['cvssMetricV31', 'CVSS v3.1'],
  ['cvssMetricV40', 'CVSS v4.0'],
  ['cvssMetricV30', 'CVSS v3.0'],
  ['cvssMetricV2', 'CVSS v2.0']
];

function pickMetric(metrics = {}) {
  for (const [key, label] of FAMILIES) {
    const entry = (metrics[key] || [])[0];
    const data = entry?.cvssData;
    if (!data || typeof data.baseScore !== 'number') continue;
    const severity = data.baseSeverity
      || entry.baseSeverity
      || (data.baseScore >= 9 ? 'CRITICAL' : data.baseScore >= 7 ? 'HIGH' : data.baseScore >= 4 ? 'MEDIUM' : 'LOW');
    return { label, version: data.version, score: data.baseScore, severity, vector: data.vectorString };
  }
  return null;
}

const rows = [];
const skipped = [];
const seenCve = new Set();
let requests = 0;
let rateLimited = null;
let totalResults = null;

let firstRequest = true;
for (const win of windowSpecs) {
  const params = windowParams(win);
  for (let page = 0; page < maxPages && rows.length < limit; page += 1) {
  if (!firstRequest) await new Promise((r) => setTimeout(r, 6500));
  firstRequest = false;
  const url = `${API}?${params}&startIndex=${page * PAGE_SIZE}`;
  let body;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
    requests += 1;
    if (res.status === 403 || res.status === 429) {
      rateLimited = `HTTP ${res.status} on request ${requests}`;
      break;
    }
    if (!res.ok) {
      skipped.push(`page ${page + 1}: HTTP ${res.status}`);
      break;
    }
    body = await res.json();
  } catch (e) {
    skipped.push(`page ${page + 1}: ${e.message}`);
    break;
  }
  totalResults = body.totalResults ?? totalResults;
  const observedAt = iso();
  for (const wrapper of body.vulnerabilities || []) {
    if (rows.length >= limit) break;
    const cve = wrapper.cve || {};
    const id = cve.id;
    if (!id || seenCve.has(id)) continue;
    const metric = pickMetric(cve.metrics);
    if (!metric) {
      skipped.push(`${id}: no CVSS metric published`);
      continue;
    }
    seenCve.add(id);
    const description = (cve.descriptions || []).find((d) => d.lang === 'en')?.value || '';
    rows.push(preferenceRow({
      intent: 'CVE_LOOKUP_CVSS',
      prompt: `Look up ${id} in the NVD: what is its ${metric.label} base score, severity and vector?`,
      chosen: `${id}: ${metric.label} base score ${metric.score} (${metric.severity}), vector ${metric.vector}. `
        + `Published ${cve.published}. Record read from the NVD 2.0 API at ${observedAt}.`,
      rejected: `${id}: ${metric.label} base score 0.0 (NONE); no score has been published for this CVE.`,
      provenance: {
        source_kind: 'nvd_api',
        source_url: `https://nvd.nist.gov/vuln/detail/${id}`,
        derivation: 'services.nvd.nist.gov/rest/json/cves/2.0',
        observed_at: observedAt,
        response_sha256: sha256(cve),
        cvss_version: metric.version,
        base_score: metric.score,
        description_chars: description.length
      }
    }));
  }
  }
  if (rows.length >= limit) break;
}

const seen = promptsOnDisk(allVerifiedFiles().filter((f) => f !== out));
const { kept, dropped } = dedupe(rows, seen);
writeRows(out, kept);

console.log(`wrote ${kept.length} rows to ${out}`);
console.log(`requests: ${requests} | windows: ${windowSpecs.map((w) => `${w.offset}:${w.days}`).join(',')} | NVD totalResults in window: ${totalResults ?? 'unknown'}`);
if (dropped.length) console.log(`dropped ${dropped.length} rows whose prompt already existed (${dropped[0].duplicateOf})`);
if (skipped.length) {
  console.log(`skipped ${skipped.length} CVEs without a usable metric, e.g. ${skipped.slice(0, 3).join('; ')}`);
}
if (rateLimited) console.log(`RATE LIMITED: ${rateLimited}; rerun later or set an NVD API key`);
if (!kept.length) {
  console.error('no row was built: nothing here can be submitted as attested');
  process.exitCode = 1;
}
