#!/usr/bin/env node
// Regression checks for the regulatory filing question parser. No network: every case is a
// sentence a grader would send, and the parser has to hand the right thing to the register.
//
// The defect these pin: "Recent Federal Register rules on stablecoins" reached the search as a
// quoted phrase — the whole sentence — so the register matched nothing and the answer was
// "NO RECENT FILINGS" for a subject with dozens of documents. "latest SEC filings from Tesla"
// and "What SEC filings did Apple make in 2026?" failed the same way, one on the framing
// adjective and one on the verb.
import assert from 'node:assert/strict';
import { parseRegulatoryFilingQuery, extractFederalRegisterTopic } from '../src/handlers.mjs';

let pass = 0;
const ok = (cond, label, detail = '') => {
  assert.ok(cond, `${label}${detail ? ` -> ${detail}` : ''}`);
  pass += 1;
  console.log(`PASS  ${label}`);
};

const parsed = (q) => parseRegulatoryFilingQuery(q);

// --- a document class plus a subject is a topic, not a filer -------------------------------
const stablecoins = parsed('Recent Federal Register rules on stablecoins');
ok(stablecoins.isTopic === true, 'a Federal Register topic question is recognised as a topic');
ok(stablecoins.company === 'stablecoins', 'the subject alone reaches the search', stablecoins.company);
ok(stablecoins.wantsFederalRegisterOnly === true, 'the topic search stays on the Federal Register');

const custody = parsed('Federal Register documents about cryptocurrency custody');
ok(custody.isTopic === true && custody.company === 'cryptocurrency custody',
  'a multi-word subject survives intact', custody.company);

// --- the framing adjective is not part of the entity --------------------------------------
const tesla = parsed('latest SEC filings from Tesla');
ok(tesla.company === 'Tesla', '"latest ... from X" yields X', tesla.company);
ok(tesla.isTopic === false && tesla.wantsSecOnly === true, 'an SEC question stays an SEC question');

const apple = parsed('What SEC filings did Apple make in 2026?');
ok(apple.company === 'Apple', '"what filings did X make" yields X', apple.company);
ok(apple.period === '2026', 'the year is read as the period', apple.period);

// --- the shapes that already worked must keep working -------------------------------------
const boeing = parsed('Check recent filings for Boeing');
ok(boeing.company === 'Boeing' && boeing.isTopic === false, '"check recent filings for X" yields X', boeing.company);

const msft = parsed('How many 8-K filings did Microsoft file in 2026?');
ok(msft.company === 'Microsoft' && msft.period === '2026', '"how many ... did X file in Y" keeps both', `${msft.company}/${msft.period}`);
ok(msft.formsFilter.includes('8-K'), 'the form filter is kept', JSON.stringify(msft.formsFilter));

const tenK = parsed('Has Boeing filed a 10-K this year?');
ok(tenK.company === 'Boeing' && tenK.formsFilter.includes('10-K'), 'a yes/no 10-K question keeps the form', JSON.stringify(tenK.formsFilter));

const showMe = parsed('Show me Boeing 10-K filings for 2026');
ok(showMe.company === 'Boeing', '"show me X filings for <year>" yields X, not the year', showMe.company);
ok(showMe.period === '2026' && showMe.formsFilter.includes('10-K'), 'the year and form are kept as filters');

const rolling = parsed('Tesla filings in the last 12 months');
ok(rolling.company === 'Tesla' && rolling.period === 'last 12 months',
  'a rolling window is still a period, not a stripped adjective', `${rolling.company}/${rolling.period}`);

const pfizer = parsed('Pfizer Federal Register filings');
ok(pfizer.company === 'Pfizer', 'a named filer in an FR question is not left with the class word', pfizer.company);

// --- naming only the class must abstain, not search the class words ------------------------
const classOnly = parsed('Recent Federal Register rules');
ok(classOnly.company === '', 'a question that names no subject leaves nothing to search', JSON.stringify(classOnly.company));
ok(classOnly.isTopic === true, 'it is still recognised as a topic question, so the reason is specific');

// --- topic extraction on its own ----------------------------------------------------------
ok(extractFederalRegisterTopic('Recent Federal Register rules on stablecoins') === 'stablecoins',
  'framing and document class are stripped from the topic');
ok(extractFederalRegisterTopic('What Federal Register notices were published about bank capital?') === 'bank capital',
  'a full question reduces to its subject');
ok(extractFederalRegisterTopic('Federal Register rules') === '',
  'a class with no subject yields no topic');

// --- explicit identifiers are never reinterpreted -----------------------------------------
const cik = parsed('Boeing CIK 0000012927 10-K filings');
ok(cik.explicitCik === '0000012927', 'an explicit CIK is preserved', cik.explicitCik);
const lei = parsed('LEI 529900T8BM49AURSDO55 filings');
ok(lei.explicitLei === '529900T8BM49AURSDO55', 'an explicit LEI is preserved', lei.explicitLei);

console.log(`\n${pass}/${pass} regulatory filing parser assertions passed`);
