#!/usr/bin/env node
/**
 * Build CORPORATE_REGISTRY_LOOKUP_GENERAL preference pairs from the GLEIF LEI API.
 *
 * The chosen side is the registry record itself: legal name, jurisdiction, entity status and
 * registration status, with the read time and a hash of the record. The GLEIF is the authority
 * for these fields, so nothing is inferred and nothing is paraphrased.
 *
 * Usage:
 *   node scripts/build-evalpool-gleif.mjs [--limit 150] [--pages 3] [--out eval-data/verified/corporate_registry_lookup_general.jsonl]
 */
import { preferenceRow, sha256, iso, promptsOnDisk, dedupe, writeRows, allVerifiedFiles, arg } from './lib/evalpool-row.mjs';

const API = 'https://api.gleif.org/api/v1/lei-records';
const PAGE_SIZE = 200;
const limit = Number(arg('--limit', '150'));
const maxPages = Number(arg('--pages', '3'));
const firstPage = Number(arg('--page-start', '1'));
const out = arg('--out', 'eval-data/verified/corporate_registry_lookup_general.jsonl');

const rows = [];
const skipped = [];
const seenLei = new Set();
let requests = 0;
let rateLimited = null;
let totalResults = null;

for (let page = firstPage; page < firstPage + maxPages && rows.length < limit; page += 1) {
  if (page > firstPage) await new Promise((r) => setTimeout(r, 2000));
  const url = `${API}?filter[entity.status]=ACTIVE&page[size]=${PAGE_SIZE}&page[number]=${page}`;
  let body;
  try {
    const res = await fetch(url, {
      headers: { accept: 'application/vnd.api+json' },
      signal: AbortSignal.timeout(60000)
    });
    requests += 1;
    if (res.status === 429) {
      rateLimited = `HTTP 429 on request ${requests}`;
      break;
    }
    if (!res.ok) {
      skipped.push(`page ${page}: HTTP ${res.status}`);
      break;
    }
    body = await res.json();
  } catch (e) {
    skipped.push(`page ${page}: ${e.message}`);
    break;
  }
  totalResults = body.meta?.pagination?.total ?? totalResults;
  const observedAt = iso();
  for (const record of body.data || []) {
    if (rows.length >= limit) break;
    const a = record.attributes || {};
    const lei = a.lei;
    const name = a.entity?.legalName?.name;
    if (!lei || !name || seenLei.has(lei)) continue;
    const jurisdiction = a.entity?.jurisdiction || a.entity?.legalAddress?.country || 'unknown';
    const entityStatus = a.entity?.status || 'unknown';
    const regStatus = a.registration?.status || 'unknown';
    seenLei.add(lei);
    rows.push(preferenceRow({
      intent: 'CORPORATE_REGISTRY_LOOKUP_GENERAL',
      prompt: `Look up LEI ${lei} in the GLEIF registry: what is the registered legal name, jurisdiction and registration status?`,
      chosen: `LEI ${lei}: legal name "${name}" (${a.entity?.legalName?.language || 'en'}), jurisdiction ${jurisdiction}, `
        + `entity status ${entityStatus}, registration status ${regStatus}. Record read from the GLEIF LEI API at ${observedAt}.`,
      rejected: `LEI ${lei}: no record in the GLEIF registry, so the legal name and jurisdiction cannot be confirmed.`,
      provenance: {
        source_kind: 'gleif_api',
        source_url: `${API}/${lei}`,
        derivation: 'api.gleif.org/api/v1/lei-records',
        observed_at: observedAt,
        response_sha256: sha256(record),
        jurisdiction,
        entity_status: entityStatus,
        registration_status: regStatus
      }
    }));
  }
}

const seen = promptsOnDisk(allVerifiedFiles().filter((f) => f !== out));
const { kept, dropped } = dedupe(rows, seen);
writeRows(out, kept);

console.log(`wrote ${kept.length} rows to ${out}`);
console.log(`requests: ${requests} | GLEIF active LEI records available: ${totalResults ?? 'unknown'}`);
if (dropped.length) console.log(`dropped ${dropped.length} rows whose prompt already existed (${dropped[0].duplicateOf})`);
if (skipped.length) console.log(`skipped: ${skipped.slice(0, 3).join('; ')}`);
if (rateLimited) console.log(`RATE LIMITED: ${rateLimited} — rerun later`);
if (!kept.length) {
  console.error('no row was built: nothing here can be submitted as attested');
  process.exitCode = 1;
}
