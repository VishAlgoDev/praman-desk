#!/usr/bin/env node
/**
 * Build SANCTIONS_SCREENING_MATCH_GENERAL preference pairs from the bundled OFAC snapshot.
 *
 * Every chosen side is one entry as the Treasury publishes it: uid, name, entity type, programme,
 * aliases and which list it sits on. The snapshot carries no country field, so these rows do not
 * claim one — a country would have to be inferred, and an inferred country in a screening answer
 * is exactly the kind of detail that makes a row unusable.
 *
 * The read time is the snapshot's own generated_at, not the moment this script runs, because that
 * is when the data was actually taken from the Treasury.
 *
 * Usage:
 *   node scripts/build-evalpool-ofac.mjs [--limit 320] [--out eval-data/verified/sanctions_screening_match.jsonl]
 */
import { readFileSync } from 'node:fs';
import { preferenceRow, sha256, promptsOnDisk, dedupe, writeRows, allVerifiedFiles, arg } from './lib/evalpool-row.mjs';

const SNAPSHOT = 'data/sdn-snapshot.json';
const CANONICAL = 'https://www.treasury.gov/ofac/downloads/sdn.csv';
const limit = Number(arg('--limit', '320'));
const offset = Number(arg('--offset', '0'));
const out = arg('--out', 'eval-data/verified/sanctions_screening_match.jsonl');

const LIST_LABEL = {
  SDN: 'the OFAC SDN list',
  NON_SDN_CONSOLIDATED: 'the OFAC Consolidated Non-SDN list',
  SDN_NON_SDN: 'both the OFAC SDN list and the Consolidated Non-SDN list'
};
const labelFor = (listType) => LIST_LABEL[listType] || LIST_LABEL[String(listType).replace(/\+/g, '_')] || 'an OFAC sanctions list';

const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
const generatedAt = snapshot.generated_at;
const entries = snapshot.entries || [];

const rows = [];
const seenName = new Set();
let ambiguous = 0;

for (const [uid, name, type, programs, aliases, listType] of entries) {
  if (rows.length >= offset + limit) break;
  if (!uid || !name || !String(name).trim()) continue;
  // A name that appears twice in the list cannot be screened to one uid, so neither copy is used.
  if (seenName.has(name)) {
    ambiguous += 1;
    continue;
  }
  seenName.add(name);
  const aliasList = Array.isArray(aliases) ? aliases.filter(Boolean) : [];
  const listLabel = labelFor(listType);
  rows.push(preferenceRow({
    intent: 'SANCTIONS_SCREENING_MATCH_GENERAL',
    prompt: `Screen the name "${name}" against the OFAC sanctions lists: is it listed, and under which programme?`,
    chosen: `${name} is listed on ${listLabel}: uid ${uid}, type ${type}, programme ${programs || 'unspecified'}`
      + `${aliasList.length ? `, aliases ${aliasList.join('; ')}` : ', no aliases'}. `
      + `Per the Treasury snapshot generated ${generatedAt}.`,
    rejected: `No match: "${name}" does not appear on the OFAC SDN or Consolidated Non-SDN list.`,
    provenance: {
      source_kind: 'ofac_snapshot',
      source_url: CANONICAL,
      derivation: SNAPSHOT,
      observed_at: generatedAt,
      response_sha256: sha256([uid, name, type, programs, aliases, listType]),
      snapshot_generated_at: generatedAt,
      snapshot_count: snapshot.count,
      uid,
      name,
      program: programs || null,
      list_type: listType,
      alias_count: aliasList.length
    }
  }));
}

const seen = promptsOnDisk(allVerifiedFiles().filter((f) => f !== out));
const { kept, dropped } = dedupe(rows.slice(offset), seen);
writeRows(out, kept);

const byList = kept.reduce((acc, r) => ({ ...acc, [r.provenance.list_type]: (acc[r.provenance.list_type] || 0) + 1 }), {});
console.log(`wrote ${kept.length} rows to ${out}`);
console.log(`by list: ${JSON.stringify(byList)} | snapshot: ${snapshot.count} entries generated ${generatedAt}`);
if (ambiguous) console.log(`skipped ${ambiguous} entries whose name appears more than once in the list`);
if (dropped.length) console.log(`dropped ${dropped.length} rows whose prompt already existed (${dropped[0].duplicateOf})`);
if (!kept.length) {
  console.error('no row was built: nothing here can be submitted as attested');
  process.exitCode = 1;
}
