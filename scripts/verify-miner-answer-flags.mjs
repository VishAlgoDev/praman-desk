#!/usr/bin/env node
/**
 * Regression tests for the answer flags a grader reads.
 *
 * `review_required` is the flag a sanctions consumer acts on: true means hold and escalate, false
 * means the case is decided. It must be true only for a near miss. A true match is blocked and
 * reported, a false positive is cleared, so neither asks for review — and an address that could
 * not be parsed must never be reported as an unfunded wallet.
 *
 * Usage: node scripts/test-miner-answer-flags.mjs
 */
import assert from 'node:assert/strict';
import { sanctionsReviewFlag } from '../src/handlers.mjs';
import { reasonListEntryScenario } from '../src/intelligence/sanctions-scenario.mjs';

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failures.push({ name, message: err.message });
    console.log(`  FAIL  ${name}\n        ${err.message}`);
  }
}

console.log('sanctionsReviewFlag');
test('a near miss asks for review', () => {
  assert.equal(sanctionsReviewFlag({ matched: false, nearMiss: true }), true);
});
test('a true match is a decision, not a review', () => {
  assert.equal(sanctionsReviewFlag({ matched: true, nearMiss: false }), false);
});
test('a clean screen is a decision, not a review', () => {
  assert.equal(sanctionsReviewFlag({ matched: false, nearMiss: false }), false);
});
test('a match that also looks like a near miss is not a review', () => {
  assert.equal(sanctionsReviewFlag({ matched: true, nearMiss: true }), false);
});
test('missing flags default to no review', () => {
  assert.equal(sanctionsReviewFlag(), false);
});

console.log('reasonListEntryScenario');
const scenario = (text) => reasonListEntryScenario(text);
const flags = (r) => ({ verdict: r.verdict, matched: r.matched, near_miss: r.near_miss, review_required: r.review_required });

test('an identical name and date of birth is a true match and needs no review', () => {
  const r = scenario('Screen "Ivan Petrov" born 1979; the OFAC SDN list has "Ivan Petrov" born 1979.');
  assert.deepEqual(flags(r), { verdict: 'SANCTIONED', matched: true, near_miss: false, review_required: false });
});

test('a name collision with a different date of birth clears without review', () => {
  const r = scenario('Screen "Ivan Petrov" born 1979; the OFAC SDN list has "Ivan Petrov" born 1974.');
  assert.deepEqual(flags(r), { verdict: 'LIKELY_FALSE_POSITIVE', matched: false, near_miss: false, review_required: false });
});

test('a name match with nothing to disambiguate it escalates for review', () => {
  const r = scenario('Screen "Ivan Petrov"; the OFAC SDN list has "Ivan Petrov".');
  assert.deepEqual(flags(r), { verdict: 'NEAR_MISS_REVIEW', matched: false, near_miss: true, review_required: true });
});

test('an abbreviation collision is a false positive and needs no review', () => {
  const r = scenario('Is this an abbreviation collision? Our entity "MSF Medical Ltd" and the UN sanctions list entry "Medicines Sans Frontieres".');
  assert.equal(r.verdict, 'LIKELY_FALSE_POSITIVE');
  assert.equal(r.review_required, false);
});

test('every scenario verdict agrees with its own matched/near_miss flags', () => {
  const texts = [
    'Screen "Ivan Petrov" born 1979; the OFAC SDN list has "Ivan Petrov" born 1979.',
    'Screen "Ivan Petrov" born 1979; the OFAC SDN list has "Ivan Petrov" born 1974.',
    'Screen "Ivan Petrov"; the OFAC SDN list has "Ivan Petrov".',
  ];
  for (const text of texts) {
    const r = scenario(text);
    assert.equal(r.matched, r.verdict === 'SANCTIONED', `matched disagrees with ${r.verdict}`);
    assert.equal(r.near_miss, r.verdict === 'NEAR_MISS_REVIEW', `near_miss disagrees with ${r.verdict}`);
    assert.equal(r.review_required, r.verdict === 'NEAR_MISS_REVIEW', `review_required disagrees with ${r.verdict}`);
  }
});

console.log(`\n${passed}/${passed + failures.length} passed`);
if (failures.length) process.exit(1);
