#!/usr/bin/env node
// Structural and live validation for the specialist miner manifests.
// The repo ships no YAML parser, so this reads the strict subset the manifests use
// and fails loudly on anything outside it rather than guessing.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'manifests';
const MAX_BYTES = 32 * 1024;
const LIVE = process.argv.includes('--live');
const SAMPLE = 'Is Siemens AG an active company in Germany?';

import { parseYaml } from './lib/yaml-subset.mjs';

const results = [];
const record = (ok, label, detail = '') => results.push({ ok, label, detail });

const routeSource = [
  'src/handlers.mjs',
  ...readdirSync('src/intelligence').filter((f) => f.endsWith('.mjs')).map((f) => join('src/intelligence', f))
].map((f) => readFileSync(f, 'utf8')).join('\n');

const files = readdirSync(DIR).filter((f) => f.endsWith('.yaml')).sort();
record(files.length === 4, 'four specialist manifests are present', files.join(', '));

const claimed = new Map();
const manifests = [];

for (const file of files) {
  const path = join(DIR, file);
  const bytes = statSync(path).size;
  record(bytes <= MAX_BYTES, `${file} is within the 32 KB limit`, `${bytes} bytes`);

  let doc;
  try {
    doc = parseYaml(readFileSync(path, 'utf8'));
  } catch (e) {
    record(false, `${file} parses as YAML`, e.message);
    continue;
  }
  manifests.push({ file, doc });

  record(doc?.version === '1' && doc?.kind === 'miner', `${file} declares version 1 and kind miner`);
  record(Boolean(doc?.slug) && /^[a-z0-9-]+$/.test(String(doc.slug)), `${file} has a url-safe slug`, String(doc?.slug));
  record(Boolean(doc?.name) && Boolean(doc?.description), `${file} has a name and a description`);
  record(String(doc?.base_url || '').startsWith('https://'), `${file} points at an https base_url`, String(doc?.base_url));
  record(doc?.auth?.type === 'none', `${file} declares auth.type none`, String(doc?.auth?.type));

  const endpoints = Array.isArray(doc?.endpoints) ? doc.endpoints : [];
  record(endpoints.length > 0, `${file} declares at least one endpoint`, `${endpoints.length} endpoints`);
  const semIntents = new Set(Array.isArray(doc?.semantics?.supported_intents) ? doc.semantics.supported_intents : []);
  record(semIntents.size > 0, `${file} declares semantics.supported_intents`, `${semIntents.size} intents`);

  for (const ep of endpoints) {
    const p = String(ep.path || '');
    record(p.startsWith('/api/'), `${file} endpoint path is an /api path`, p);
    record(String(ep.external_path || p) === p, `${file} ${p} external_path matches path`);
    record(String(ep.method || 'GET').toUpperCase() === 'GET', `${file} ${p} uses GET`);
    record(routeSource.includes(`'${p}'`), `${file} ${p} exists as a route in the source`);
    record(Boolean(ep.description), `${file} ${p} documents what it answers`);
    const intents = Array.isArray(ep.intents) ? ep.intents : [];
    record(intents.length > 0, `${file} ${p} declares intents`);
    for (const intent of intents) {
      record(semIntents.has(intent), `${file} ${intent} is listed in semantics.supported_intents`);
      if (claimed.has(intent)) record(false, `${intent} is claimed once`, `also in ${claimed.get(intent)}`);
      else claimed.set(intent, file);
    }
  }
}

record(claimed.size >= 20, 'the manifests cover the verified intent set', `${claimed.size} distinct intents`);

if (LIVE) {
  for (const { file, doc } of manifests) {
    for (const ep of doc.endpoints || []) {
      const url = `${doc.base_url}${ep.path}?question=${encodeURIComponent(SAMPLE)}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
        const body = await res.json().catch(() => null);
        record(res.status === 200 && Boolean(body), `${file} ${ep.path} answers 200 live`, `${res.status}`);
      } catch (e) {
        record(false, `${file} ${ep.path} answers 200 live`, e.message);
      }
    }
  }
}

let failed = 0;
for (const r of results) {
  if (r.ok) console.log(`PASS  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  else { failed += 1; console.log(`FAIL  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`); }
}
console.log(`\n${results.length - failed}/${results.length} manifest checks passed${LIVE ? ' (live)' : ' (structural)'}`);
process.exit(failed === 0 ? 0 : 1);
