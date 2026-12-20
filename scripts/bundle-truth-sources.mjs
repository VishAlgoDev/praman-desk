#!/usr/bin/env node
// Builds the single upload file from the per-intent JSONLs and refuses to write it
// unless every row is keyless, redirect-free and claims a distinct intent.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'eval/truth-sources/upload';
const OUT = 'eval/truth-sources/upload-bundle-21.jsonl';
const EXCLUDE = new Set(['ACADEMIC_SEARCH_GENERAL.jsonl']);
const EXPECTED = 21;
// Hosts that answered with a 301/302 at audit time; a row must not send the caller
// through a redirect it would pay for on every request.
const REDIRECTING_HOSTS = new Set(['api.frankfurter.app', 'www.frankfurter.app']);

const files = readdirSync(DIR).filter((f) => f.endsWith('.jsonl') && !EXCLUDE.has(f)).sort();
const problems = [];
const rows = [];
const intents = new Map();

for (const file of files) {
  const lines = readFileSync(join(DIR, file), 'utf8').split('\n').filter((l) => l.trim());
  if (lines.length !== 1) problems.push(`${file}: expected 1 row, found ${lines.length}`);
  for (const line of lines) {
    let row;
    try { row = JSON.parse(line); } catch (e) { problems.push(`${file}: not JSON (${e.message})`); continue; }
    const src = row.source || {};
    const intent = src?.semantics?.supported_intents?.[0];
    if (!intent) problems.push(`${file}: no supported_intents[0]`);
    if (src.auth?.type !== 'none') problems.push(`${file}: auth.type is ${JSON.stringify(src.auth?.type)}, not "none"`);
    const base = String(src.base_url || '');
    if (!base.startsWith('https://')) problems.push(`${file}: base_url is not https (${base})`);
    let host = '';
    try { host = new URL(base).host; } catch { problems.push(`${file}: base_url is not a URL (${base})`); }
    if (REDIRECTING_HOSTS.has(host)) problems.push(`${file}: base_url ${host} answers with a redirect`);
    if (!Array.isArray(src.endpoints) || !src.endpoints.length) problems.push(`${file}: no endpoints`);
    for (const ep of src.endpoints || []) {
      if ((ep.method || 'GET').toUpperCase() !== 'GET') problems.push(`${file}: endpoint method ${ep.method} is not GET`);
    }
    if (intent) {
      if (intents.has(intent)) problems.push(`intent ${intent} claimed by both ${intents.get(intent)} and ${file}`);
      else intents.set(intent, file);
    }
    rows.push({ file, intent, row });
  }
}

if (rows.length !== EXPECTED) problems.push(`row count is ${rows.length}, expected ${EXPECTED}`);
if (intents.size !== rows.length) problems.push(`${intents.size} distinct intents for ${rows.length} rows`);

if (problems.length) {
  console.error(`bundle refused: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

rows.sort((a, b) => String(a.intent).localeCompare(String(b.intent)));
writeFileSync(OUT, rows.map((r) => JSON.stringify(r.row)).join('\n') + '\n');
console.log(`wrote ${OUT}: ${rows.length} rows, ${intents.size} distinct intents, all auth.type "none", all GET, no redirecting hosts`);
