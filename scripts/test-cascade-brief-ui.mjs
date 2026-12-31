import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REFERENCE_ENTITIES } from '../src/intelligence/cascade-engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pagePath = path.resolve(__dirname, '../public/cascade.html');
const html = fs.readFileSync(pagePath, 'utf8');

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    const detail = fn();
    passed += 1;
    console.log(`PASS ${name}${detail ? ` -> ${detail}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name} -> ${err.message}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

function pills() {
  const found = [];
  const re = /<button class="pill-example"([^>]*)>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1];
    const attr = name => (attrs.match(new RegExp(`data-${name}="([^"]*)"`)) || [])[1];
    found.push({ entity: attr('entity'), domain: attr('domain'), text: attr('text') });
  }
  return found;
}

function parseFn() {
  const start = html.indexOf('function parseIncidentBrief(');
  assert(start !== -1, 'parseIncidentBrief is not in the page');
  const end = html.indexOf('\n  }', start) + 4;
  return new Function(html.slice(start, end) + '; return parseIncidentBrief;')();
}

check('three example pills are static markup', () => {
  const list = pills();
  assert(list.length === 3, `expected 3 pills, got ${list.length}`);
  for (const p of list) {
    assert(p.entity && p.domain && p.text, 'a pill is missing entity, domain or text');
  }
  return list.map(p => p.entity).join(', ');
});

check('every pill entity is a reference entity with the same domain', () => {
  for (const p of pills()) {
    const ref = REFERENCE_ENTITIES.find(e => e.name === p.entity);
    assert(ref, `${p.entity} is not a reference entity`);
    assert(ref.domain === p.domain, `${p.entity} domain is ${ref.domain}, the pill says ${p.domain}`);
  }
  return `${pills().length}/3 match`;
});

check('a pill fills the brief and runs the live endpoint', () => {
  assert(/id="briefText"/.test(html), 'the brief textarea is missing');
  assert(/el\('briefText'\)\.value = p\.getAttribute\('data-text'\)/.test(html), 'a pill does not fill the brief');
  assert(/runBrief\(p\.getAttribute\('data-text'\), p\.getAttribute\('data-entity'\), p\.getAttribute\('data-domain'\)\)/.test(html), 'a pill does not run the brief');
  assert(html.includes("call('/api/miner/cyber-incident-brief'"), 'the brief does not call the incident endpoint');
  return 'fills and calls';
});

check('the parser reads the three pill briefs', () => {
  const parse = parseFn();
  const expected = { 'Woolworths Group': 'Woolworths', Yotpo: 'Yotpo', NAB: 'NAB' };
  for (const p of pills()) {
    const out = parse(p.text, 'fallback');
    assert(out.entity === expected[p.entity], `${p.text} parsed to "${out.entity}", expected "${expected[p.entity]}"`);
  }
  return '3/3';
});

check('the parser reads a domain and a CVE from free text', () => {
  const parse = parseFn();
  const out = parse('Acme Corp (acme.com.au) hit by CVE-2024-3094 — what happened?');
  assert(out.entity === 'Acme Corp', `entity parsed to "${out.entity}"`);
  assert(out.domain === 'acme.com.au', `domain parsed to "${out.domain}"`);
  assert(out.cves.length === 1 && out.cves[0] === 'CVE-2024-3094', `cves parsed to ${JSON.stringify(out.cves)}`);
  return 'entity, domain and CVE';
});

check('the parser falls back instead of inventing an entity', () => {
  const parse = parseFn();
  const out = parse('', 'Woolworths Group');
  assert(out.entity === 'Woolworths Group', `fallback gave "${out.entity}"`);
  assert(out.domain === '', `empty text produced domain "${out.domain}"`);
  return 'fallback kept';
});

check('the drawer states the question, the evidence and the miner', () => {
  for (const label of ['question asked', 'Evidence returned', 'Agreement, disagreement and uncertainty', 'Which miner answered', 'Compare miners']) {
    assert(html.includes(label), `the drawer does not state "${label}"`);
  }
  assert(html.includes("call('/api/miner/arbitrate'"), 'the drawer does not ask the network for a second opinion');
  assert(/state\.last\[path\] = \{ at: [^}]*params: params \|\| \{\}/.test(html), 'the call is not recorded with its parameters');
  return '5 labels + arbitrate';
});

check('agreement is not claimed without a second provider', () => {
  assert(/Only ' \+ providers\.length \+ ' provider answered, so neither agreement nor disagreement is claimed\./.test(html), 'a single provider is not reported honestly');
  assert(/so no disagreement is claimed here/.test(html), 'the drawer does not say when disagreement is not claimed');
  return 'single-provider wording present';
});

check('tabs stay visible without hover', () => {
  const navButtons = (html.match(/<button role="tab"/g) || []).length;
  assert(navButtons === 6, `expected 6 tab buttons, got ${navButtons}`);
  assert(!/nav button[^{]*\{[^}]*display:\s*none/.test(html), 'a tab can be hidden');
  assert(/@media \(max-width: 860px\)[\s\S]{0,400}nav \{[^}]*overflow-x: auto/.test(html), 'the tabs do not scroll on a narrow screen');
  assert(/nav button:focus-visible/.test(html), 'the tabs have no keyboard focus style');
  return '6 tabs, scrollable, focusable';
});

check('the map keeps its honesty note', () => {
  assert(html.includes('Schematic outline, not to scale. Markers appear only where a returned item states a location.'), 'the map note is gone');
  assert(html.includes('No location is asserted for this result.'), 'the empty map state is gone');
  return 'note intact';
});

console.log(`\n${passed}/${passed + failed} cascade brief UI checks passed`);
if (failed > 0) process.exit(1);
