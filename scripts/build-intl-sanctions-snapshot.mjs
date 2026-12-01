#!/usr/bin/env node
/**
 * Build data/intl-sanctions-snapshot.json from the two public, keyless lists:
 *   - EU Consolidated Financial Sanctions List (European Commission FSF, CSV)
 *   - UN Security Council Consolidated List (XML)
 * Row shape matches data/sdn-snapshot.json: [id, name, type, programme, aliases[], list, dob, country]
 *
 * Usage: node scripts/build-intl-sanctions-snapshot.mjs [--eu path.csv] [--un path.xml]
 */
import { readFileSync, writeFileSync } from 'node:fs';

const EU_URL = 'https://webgate.ec.europa.eu/fsd/fsf/public/files/csvFullSanctionsList_1_1/content?token=dG9rZW4tMjAxNw';
const UN_URL = 'https://scsanctions.un.org/resources/xml/en/consolidated.xml';
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };

async function load(url, file) {
  if (file) return readFileSync(file, 'utf8');
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 PramanDesk' }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.text();
}

function splitSemicolonCsv(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === ';' && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function parseEu(csv) {
  const lines = csv.split(/\r?\n/).filter(Boolean);
  const head = splitSemicolonCsv(lines[0]);
  const col = (n) => head.indexOf(n);
  const I = {
    id: col('Entity_LogicalId'), type: col('Entity_SubjectType'), prog: col('Entity_Regulation_Programme'),
    whole: col('NameAlias_WholeName'), dob: col('BirthDate_BirthDate'), cit: col('Citizenship_CountryIso2Code'), addr: col('Address_CountryIso2Code')
  };
  const byId = new Map();
  for (const line of lines.slice(1)) {
    const f = splitSemicolonCsv(line);
    const id = f[I.id];
    if (!id) continue;
    const e = byId.get(id) || { names: new Set(), type: f[I.type] === 'P' ? 'Individual' : 'Entity', prog: new Set(), dob: new Set(), country: new Set() };
    if (f[I.whole]) e.names.add(f[I.whole].trim());
    if (f[I.prog]) e.prog.add(f[I.prog].trim());
    if (f[I.dob]) e.dob.add(f[I.dob].trim());
    if (f[I.cit]) e.country.add(f[I.cit].trim());
    else if (f[I.addr]) e.country.add(f[I.addr].trim());
    byId.set(id, e);
  }
  const rows = [];
  for (const [id, e] of byId) {
    const names = [...e.names].filter(n => /[A-Za-z]/.test(n));
    if (!names.length) continue;
    // Prefer a Latin-script primary name.
    names.sort((a, b) => (/^[\x20-\x7E]+$/.test(b) ? 1 : 0) - (/^[\x20-\x7E]+$/.test(a) ? 1 : 0));
    rows.push([`EU-${id}`, names[0], e.type, [...e.prog].join(','), names.slice(1, 25), 'EU_CONSOLIDATED', [...e.dob][0] || null, [...e.country][0] || null]);
  }
  return rows;
}

const tag = (xml, t) => [...xml.matchAll(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`, 'g'))].map(m => m[1].trim());
const one = (xml, t) => tag(xml, t)[0] || '';
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function parseUn(xml) {
  const rows = [];
  for (const block of tag(xml, 'INDIVIDUAL')) {
    const name = decode([one(block, 'FIRST_NAME'), one(block, 'SECOND_NAME'), one(block, 'THIRD_NAME'), one(block, 'FOURTH_NAME')].filter(Boolean).join(' '));
    if (!name) continue;
    const aliases = tag(block, 'INDIVIDUAL_ALIAS').map(a => decode(one(a, 'ALIAS_NAME'))).filter(Boolean);
    const dobBlock = tag(block, 'INDIVIDUAL_DATE_OF_BIRTH')[0] || '';
    const dob = one(dobBlock, 'DATE') || one(dobBlock, 'YEAR') || null;
    const nat = one(tag(block, 'NATIONALITY')[0] || '', 'VALUE') || null;
    rows.push([`UN-${one(block, 'REFERENCE_NUMBER') || one(block, 'DATAID')}`, name, 'Individual', one(block, 'UN_LIST_TYPE'), aliases.slice(0, 25), 'UN_CONSOLIDATED', dob, nat]);
  }
  for (const block of tag(xml, 'ENTITY')) {
    const name = decode(one(block, 'FIRST_NAME'));
    if (!name) continue;
    const aliases = tag(block, 'ENTITY_ALIAS').map(a => decode(one(a, 'ALIAS_NAME'))).filter(Boolean);
    const country = one(tag(block, 'ENTITY_ADDRESS')[0] || '', 'COUNTRY') || null;
    rows.push([`UN-${one(block, 'REFERENCE_NUMBER') || one(block, 'DATAID')}`, name, 'Entity', one(block, 'UN_LIST_TYPE'), aliases.slice(0, 25), 'UN_CONSOLIDATED', null, country]);
  }
  return rows;
}

const [euCsv, unXml] = await Promise.all([load(EU_URL, arg('--eu')), load(UN_URL, arg('--un'))]);
const eu = parseEu(euCsv);
const un = parseUn(unXml);
const out = {
  generated_at: new Date().toISOString(),
  count: eu.length + un.length,
  eu_count: eu.length,
  un_count: un.length,
  sources: { EU_CONSOLIDATED: EU_URL.replace(/\?.*$/, ''), UN_CONSOLIDATED: UN_URL },
  entries: [...eu, ...un]
};
writeFileSync(new URL('../data/intl-sanctions-snapshot.json', import.meta.url), JSON.stringify(out));
console.log(`EU ${eu.length} + UN ${un.length} = ${out.count} entries`);
