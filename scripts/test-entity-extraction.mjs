#!/usr/bin/env node
import assert from 'node:assert/strict';
import { extractEntitiesFromText, describeEntities, mergeEntitySources } from '../src/intelligence/entity-extraction.mjs';
import { extractEntities } from '../src/intelligence/catalog-expansion-intents.mjs';

let pass = 0;
const ok = (cond, label) => {
  assert.ok(cond, label);
  pass += 1;
  console.log(`PASS  ${label}`);
};

const BRIEF = 'On 2026-11-03, Maria Gonzalez (maria.gonzalez@acme-mfg.com, +1-312-555-0147) approved invoice INV-88213 for USD 48,250.00 payable to Schaeffler AG, ordered from acme-mfg.com, PO-7781. Late fee 0.5% per day. Host 45.33.32.156 answered.';
const r = extractEntitiesFromText(BRIEF);

ok(r.people.includes('Maria Gonzalez'), 'person corroborated by the email local part');
ok(r.organizations.includes('Schaeffler AG'), 'organisation recognised by its legal suffix');
ok(r.emails.length === 1 && r.emails[0] === 'maria.gonzalez@acme-mfg.com', 'email address');
ok(r.phones.includes('+1-312-555-0147'), 'international phone number');
ok(r.domains.includes('acme-mfg.com'), 'bare domain');
ok(r.amounts.includes('USD 48,250.00'), 'amount keeps its currency and value');
ok(r.dates.includes('2026-11-03'), 'ISO date');
ok(r.identifiers.includes('INV-88213') && r.identifiers.includes('PO-7781'), 'document identifiers');
ok(r.percentages.includes('0.5%'), 'percentage');
ok(r.ips.includes('45.33.32.156'), 'IPv4 address');

const flat = [...r.people, ...r.organizations, ...r.proper_nouns].map((s) => s.toLowerCase());
ok(!flat.includes('ag') && !flat.includes('po') && !flat.includes('inv'), 'no bare legal-suffix or prefix fragments');
ok(!flat.some((s) => s.includes('for usd')), 'an amount is never welded into a name');
ok(!flat.some((s) => s.includes('@') || s.includes('.com')), 'emails and domains never leak into names');

const loc = extractEntitiesFromText('Delivery to New Delhi on 3 November 2026.');
ok(loc.people.length === 0 && loc.proper_nouns.includes('New Delhi'), 'an uncorroborated proper noun stays untyped instead of becoming a person');
ok(loc.dates.includes('3 November 2026'), 'written date');

const empty = extractEntitiesFromText('nothing to see here at all');
ok(empty.found === false && empty.entity_count === 0, 'text with no entities reports none');
ok(/no emails, phone numbers/i.test(describeEntities(empty)), 'the empty summary says what was looked for');

const dup = extractEntitiesFromText('Write to ops@acme.com or ops@acme.com.');
ok(dup.emails.length === 1, 'repeated email is reported once');

const url = extractEntitiesFromText('Status page https://status.acme.com/incidents is current.');
ok(url.urls.length === 1 && url.domains.length === 0, 'a URL is not also counted as a bare domain');

const dollar = extractEntitiesFromText('Total came to $1,299.50 on the invoice.');
ok(dollar.amounts.includes('USD 1,299.50'), 'a dollar sign maps to USD');

const trailing = extractEntitiesFromText('The PO settled at 235.00 USD.');
ok(trailing.amounts.includes('USD 235.00'), 'a trailing currency code is read');

const days = extractEntitiesFromText('It shipped 35 days ago.');
ok(days.dates.length === 0, 'a duration is not a date');

const badIp = extractEntitiesFromText('Host 999.1.1.1 did not answer.');
ok(badIp.ips.length === 0, 'an out-of-range address is rejected');

const h = await extractEntities({ text: BRIEF });
ok(h.ok === true && h.verdict === 'extracted' && h.entity_count === r.entity_count, 'handler reports the rule-based count');
ok(h.people.includes('Maria Gonzalez') && h.organizations.includes('Schaeffler AG'), 'handler keeps the typed buckets');
ok(h.method === 'rules' || h.method === 'rules+llm', 'handler states which method produced the answer');

const hEmpty = await extractEntities({ text: 'nothing to see here at all' });
ok(hEmpty.verdict === 'no_entities_found' && hEmpty.entity_count === 0, 'handler abstains instead of inventing entities');


// --- model-enabled path: production has a key, so this must not bypass the spine
const FAKE_L1 = {
  ok: true,
  intent: 'ENTITY_EXTRACTION_GENERAL',
  verdict: 'none_found',
  people: ['Acme-mfg', 'Maria Gonzalez'],
  organizations: ['acme-mfg.com', 'Schaeffler AG'],
  locations: ['Delhi'],
  dates: ['2026-11-03'],
  entities: ['Acme-mfg', 'acme-mfg.com', 'Schaeffler AG', 'Maria Gonzalez'],
  emails: ['maria.gonzalez@acme-mfg.com'],
  urls: [],
  entity_count: 4,
  confidence: 0.93,
  summary: 'Acme-mfg, acme-mfg.com, Schaeffler AG, Maria Gonzalez.',
  source: 'Gemini named-entity extraction over the supplied text'
};

const withLlm = await extractEntities({ text: BRIEF }, { llmEntities: async () => FAKE_L1 });
ok(withLlm.verdict === 'extracted', 'a model response cannot downgrade the verdict');
ok(withLlm.entity_count >= 11, 'the typed buckets are still counted when a model answers');
ok(withLlm.amounts.includes('USD 48,250.00') && withLlm.phones.length === 1 && withLlm.identifiers.includes('INV-88213'), 'typed buckets survive a model response');
ok(!withLlm.organizations.some((o) => /acme-mfg/i.test(o)), 'a host never reaches the organisations bucket');
ok(withLlm.people.filter((p) => /maria gonzalez/i.test(p)).length === 1, 'a person the spine already found is not duplicated');
ok(withLlm.locations.includes('Delhi'), 'model-only extras are still merged');
ok(withLlm.method === 'rules+llm', 'method names the merge');

const llmEmpty = await extractEntities(
  { text: 'nothing to see here at all' },
  { llmEntities: async () => ({ verdict: 'none_found', people: [], organizations: [], locations: [] }) }
);
ok(llmEmpty.verdict === 'no_entities_found' && llmEmpty.entity_count === 0, 'a model cannot make empty text look populated');

const merged = mergeEntitySources(
  extractEntitiesFromText('Order for Schaeffler AG via acme-mfg.com.'),
  { organizations: ['acme-mfg.com', 'Acme-mfg', 'Siemens AG'] }
);
ok(merged.organizations.includes('Schaeffler AG') && merged.organizations.includes('Siemens AG'), 'merge keeps real organisations');
ok(!merged.organizations.some((o) => /acme-mfg/i.test(o)), 'merge drops hosts and host stems');

// Live smoke test found both spellings of one organisation when the text ended a sentence.
const punctuated = mergeEntitySources(
  extractEntitiesFromText('Invoice INV-42 payable to Schaeffler AG'),
  { organizations: ['Schaeffler AG.', 'Schaeffler AG', 'Siemens AG;'] }
);
ok(punctuated.organizations.filter((o) => /schaeffler/i.test(o)).length === 1, 'a trailing period does not duplicate an organisation');
ok(punctuated.organizations.includes('Schaeffler AG'), 'the cleaner spelling is the one kept');
ok(punctuated.organizations.includes('Siemens AG'), 'a trailing semicolon is stripped for comparison too');

const reversedPunctuation = mergeEntitySources(
  { ...extractEntitiesFromText('Invoice INV-42 payable to Schaeffler AG'), organizations: ['Schaeffler AG.'] },
  { organizations: ['Schaeffler AG'] }
);
ok(reversedPunctuation.organizations.length === 1 && reversedPunctuation.organizations[0] === 'Schaeffler AG', 'the cleaner spelling wins whichever side carries the period');

const punctuatedPeople = mergeEntitySources(
  { ...extractEntitiesFromText('Contact Maria Gonzalez'), people: ['Maria Gonzalez:'] },
  { people: ['Maria Gonzalez'] }
);
ok(punctuatedPeople.people.filter((p) => /maria gonzalez/i.test(p)).length === 1, 'people dedupe across trailing punctuation as well');

console.log(`\n${pass}/${pass} entity extraction assertions passed`);
