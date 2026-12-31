import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerWebSearch, asWebSearchAnswer } from '../src/intelligence/final-f-websearch.mjs';
import { answerTelegraphKnowledge } from '../src/intelligence/telegraph-knowledge.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const handlers = fs.readFileSync(path.join(rootDir, 'src', 'handlers.mjs'), 'utf8');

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

// The delegated answer is the shape telegraph-knowledge returns, which is what the route used to
// forward untouched: intent TELEGRAPH_KNOWLEDGE_GENERAL on a WEB_SEARCH_GENERAL question.
const delegated = {
  ok: true,
  intent: 'TELEGRAPH_KNOWLEDGE_GENERAL',
  answer: 'Telegraph Protocol is a decentralised inference network.',
  summary: 'Telegraph Protocol is a decentralised inference network.',
  sources: ['https://docs.telegraphprotocol.com/'],
  confidence: 0.9
};

await check('a web-search question about Telegraph is stamped WEB_SEARCH_GENERAL', async () => {
  const out = await answerWebSearch({ query: 'what is the telegraph protocol hackathon' }, null, {
    answerTelegraphKnowledge: async () => delegated
  });
  assert(out.intent === 'WEB_SEARCH_GENERAL', `intent came back as ${out.intent}`);
  assert(out.ok === true && /Telegraph Protocol/.test(out.answer), 'the delegated answer must survive');
  assert(Array.isArray(out.sources) && out.sources.length === 1, 'the sources must survive');
  return out.intent;
});

await check('the same delegation keeps its intent on the telegraph-knowledge route', async () => {
  const out = await answerTelegraphKnowledge({});
  assert(out.intent === 'TELEGRAPH_KNOWLEDGE_GENERAL', `intent came back as ${out.intent}`);
  return out.intent;
});

await check('re-stamping preserves every other field', async () => {
  const answer = { ok: true, verdict: 'Found', answer: 'Canberra', confidence: 0.85, sources: [], as_of: '2026-12-18T00:00:00Z' };
  const out = asWebSearchAnswer(answer);
  assert(out.intent === 'WEB_SEARCH_GENERAL', `intent came back as ${out.intent}`);
  for (const key of Object.keys(answer)) {
    assert(out[key] === answer[key], `field ${key} changed`);
  }
  assert(answer.intent === undefined, 'the input must not be mutated');
  assert(asWebSearchAnswer(null) === null, 'a null answer must pass through');
  return 'fields intact';
});

await check('the web-search route re-stamps whatever answer it sends', async () => {
  const route = handlers.match(/if \(pathname === '\/api\/miner\/web-search'[\s\S]{0,400}?\n      \}/);
  assert(route, 'the web-search route block was not found');
  assert(/asWebSearchAnswer\(out\)/.test(route[0]), 'the route sends the answer without stamping WEB_SEARCH_GENERAL');
  const telegraph = handlers.match(/if \(pathname === '\/api\/miner\/telegraph-knowledge'[\s\S]{0,300}?\n      \}/);
  assert(telegraph, 'the telegraph-knowledge route block was not found');
  assert(/sendJson\(res, 200, out\)/.test(telegraph[0]) && !/asWebSearchAnswer/.test(telegraph[0]),
    'the telegraph-knowledge route must keep its own intent');
  return 'both routes wired';
});

console.log(`\n${passed}/${passed + failed} web-search intent checks passed`);
if (failed > 0) process.exit(1);
