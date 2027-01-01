/**
 * The knowledge answer for the hackathon still froze submissions at the Part 1 deadline
 * (2026-12-03 23:59:59 UTC) after Part 2 opened, so /api/miner/web-search returned a closed date
 * for "telegraph protocol hackathon". This guard keeps the Part 2 facts in the served text and
 * fails if a Part 1 date creeps back into anything the app serves.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { answerTelegraphKnowledge } from '../src/intelligence/telegraph-knowledge.mjs';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    const detail = await fn();
    passed += 1;
    console.log(`PASS ${name}${detail ? ` -> ${detail}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name} -> ${err.message}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

const SERVED_DIRS = ['src', 'public', 'scripts'];
const SKIP = new Set(['node_modules', '.git', 'evidence', 'eval-data']);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue;
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (/\.(?:mjs|js|cjs|json|html|md|yaml|yml|txt)$/.test(entry)) out.push(full);
  }
  return out;
}

const response = await answerTelegraphKnowledge({ question: 'telegraph protocol hackathon' });
const answer = response.answer;

await check('the hackathon answer states the Part 2 deadline', () => {
  assert(/2027-01-01 23:59 UTC/.test(answer), `answer does not carry 2027-01-01 23:59 UTC: ${answer.slice(0, 200)}`);
  assert(/Part 2/.test(answer), 'answer does not name Part 2');
  return '2027-01-01 23:59 UTC';
});

await check('the hackathon answer states four tracks', () => {
  assert(/\bfour tracks\b/i.test(answer), `answer does not say four tracks: ${answer.slice(0, 200)}`);
  assert(!/\bthree tracks\b/i.test(answer), 'answer still says three tracks');
  return 'four tracks';
});

await check('the prize pool adds up to $3,000 across four named tracks', () => {
  assert(/\$3,000/.test(answer), 'the total is missing');
  const prizes = [...answer.matchAll(/(\d+)\s+prizes?\s+of\s+\$(\d+)/g)].map((m) => ({ count: Number(m[1]), each: Number(m[2]) }));
  const total = prizes.reduce((sum, p) => sum + p.count * p.each, 0);
  assert(prizes.length === 4, `expected four prize lines, found ${prizes.length}: ${JSON.stringify(prizes)}`);
  assert(total === 3000, `prizes add up to ${total}, not 3000: ${JSON.stringify(prizes)}`);
  for (const track of ['Miners', 'Evaluator Adapters', 'EvalPool Material', 'Smart Contract Security']) {
    assert(answer.includes(track), `track ${track} is missing`);
  }
  return prizes.map((p) => `${p.count}x$${p.each}`).join(', ') + ' = $3,000';
});

await check('the Part 1 deadline is gone from the served answer', () => {
  assert(!/2026-12-03/.test(answer), 'the Part 1 freeze date is still in the answer');
  return 'no 2026-12-03';
});

await check('no Part 1 deadline is served anywhere in src, public or scripts', () => {
  const files = SERVED_DIRS.flatMap((d) => walk(d)).filter((f) => !f.endsWith('test-part2-dates.mjs'));
  assert(files.length > 50, `only ${files.length} files scanned, the guard would pass vacuously`);
  const offenders = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const pattern of [/2026-12-03\s+23:59/, /submission freeze is 2026/i, /freeze\s*:\s*2026-12-03/i]) {
      if (pattern.test(text)) offenders.push(`${file} matches ${pattern}`);
    }
  }
  assert(offenders.length === 0, offenders.join('; '));
  return `${files.length} files scanned, 0 Part 1 deadlines`;
});

await check('the answer carries sources and no dash punctuation', () => {
  const cited = (response.sources || []).join(' ');
  assert(/telegraphprotocol\.com|anjoman\.ai|github\.com\/telegraphprotocol/.test(cited), `no source is cited: ${cited}`);
  assert(!/[\u2013\u2014]/.test(answer), 'a dash reached the answer');
  return 'sourced, ASCII punctuation';
});

console.log(`\n${passed}/${passed + failed} Part 2 date checks passed`);
if (failed > 0) process.exit(1);
