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

// ---------------------------------------------------------------------------
// Isolated one-intent manifests. Each ships one intent on its own route so a single
// bad answer cannot drag a multi-intent bundle down, which is what the blind grade
// showed happens when invoice or document scoring is wrong.
// ---------------------------------------------------------------------------
const ISOLATED_DIR = join(DIR, 'isolated');
const ISOLATED_MAX_BYTES = 4 * 1024;
const LIVE_BASE = 'https://praman-desk-live.vercel.app';
const ISOLATED_EXPECTED = {
  'praman-po-verify.yaml': ['PURCHASE_ORDER_VERIFY_GENERAL', '/api/miner/po-verify'],
  'praman-sanctions-screen.yaml': ['SANCTIONS_SCREENING_MATCH_GENERAL', '/api/miner/sanctions-screen'],
  'praman-contract-audit.yaml': ['CONTRACT_OBLIGATION_AUDIT_GENERAL', '/api/miner/contract-obligation'],
  'praman-invoice-reconcile.yaml': ['INVOICE_LEDGER_RECONCILE_GENERAL', '/api/miner/invoice-reconcile'],
  'praman-doc-authenticity.yaml': ['DOCUMENT_AUTHENTICITY_GENERAL', '/api/miner/doc-authenticity'],
  'praman-cve-lookup.yaml': ['CVE_LOOKUP_CVSS', '/api/miner/cve-lookup'],
  'praman-corporate-registry.yaml': ['CORPORATE_REGISTRY_LOOKUP_GENERAL', '/api/miner/corporate-registry'],
  'praman-ssl-verify.yaml': ['SSL_VERIFICATION_CERT', '/api/miner/ssl-verify'],
  'praman-sla-compliance.yaml': ['SLA_COMPLIANCE_GENERAL', '/api/miner/sla-compliance'],
};

const isolatedFiles = readdirSync(ISOLATED_DIR).filter((f) => f.endsWith('.yaml')).sort();
record(isolatedFiles.length === 9, 'nine isolated manifests are present', isolatedFiles.join(', '));

const isolatedIntents = new Set();
for (const file of isolatedFiles) {
  const path = join(ISOLATED_DIR, file);
  const bytes = statSync(path).size;
  record(bytes <= ISOLATED_MAX_BYTES, `isolated ${file} is within the 4 KB limit`, `${bytes} bytes`);

  let doc;
  try {
    doc = parseYaml(readFileSync(path, 'utf8'));
  } catch (e) {
    record(false, `isolated ${file} parses as YAML`, e.message);
    continue;
  }

  const expected = ISOLATED_EXPECTED[file];
  record(Boolean(expected), `isolated ${file} is one of the nine expected files`);

  record(doc?.version === '1' && doc?.kind === 'miner', `isolated ${file} declares version 1 and kind miner`);
  record(doc?.auth?.type === 'none', `isolated ${file} declares auth.type none`, String(doc?.auth?.type));
  record(doc?.base_url === LIVE_BASE, `isolated ${file} points at the live deployment`, String(doc?.base_url));

  const eps = Array.isArray(doc?.endpoints) ? doc.endpoints : [];
  record(eps.length === 1, `isolated ${file} declares exactly one endpoint`, `${eps.length}`);

  const semIntents = Array.isArray(doc?.semantics?.supported_intents) ? doc.semantics.supported_intents : [];
  record(semIntents.length === 1, `isolated ${file} supports exactly one intent`, JSON.stringify(semIntents));

  const ep = eps[0] || {};
  const epIntents = Array.isArray(ep.intents) ? ep.intents : [];
  record(epIntents.length === 1, `isolated ${file} endpoint declares exactly one intent`, JSON.stringify(epIntents));
  record(epIntents[0] === semIntents[0], `isolated ${file} endpoint intent matches supported_intents`);
  if (expected) {
    record(epIntents[0] === expected[0], `isolated ${file} carries ${expected[0]}`, String(epIntents[0]));
    record(String(ep.path || '') === expected[1], `isolated ${file} uses its dedicated route`, String(ep.path));
  }
  record(String(ep.method || 'GET').toUpperCase() === 'GET', `isolated ${file} uses GET`);
  record(routeSource.includes(`'${String(ep.path || '')}'`), `isolated ${file} route exists in the source`, String(ep.path));
  record(Boolean(doc?.semantics?.signal_mapping?.label_field), `isolated ${file} maps the label field`);

  if (epIntents[0]) {
    record(!isolatedIntents.has(epIntents[0]), `${epIntents[0]} is claimed by one isolated manifest only`);
    isolatedIntents.add(epIntents[0]);
    record(claimed.has(epIntents[0]), `${epIntents[0]} also appears in a bundle manifest`);
  }
}
record(isolatedIntents.size === 9, 'the isolated set covers nine distinct intents', `${isolatedIntents.size}`);


if (LIVE) {
  const liveTargets = [
    ...manifests,
    ...isolatedFiles.map((file) => ({ file: `isolated/${file}`, doc: parseYaml(readFileSync(join(ISOLATED_DIR, file), 'utf8')) }))
  ];
  for (const { file, doc } of liveTargets) {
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
