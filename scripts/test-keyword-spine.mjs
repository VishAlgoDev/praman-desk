#!/usr/bin/env node
// The keyword list is the answer, so it must never be replaced by a model reply.
// A key being present may only add terms that the text actually contains.
import { extractKeywords } from '../src/intelligence/catalog-expansion-intents.mjs';

let pass = 0;
function ok(cond, label) {
  if (!cond) { console.error(`FAIL  ${label}`); process.exit(1); }
  pass += 1;
  console.log(`PASS  ${label}`);
}

const TEXT = 'EIP-4844 introduces blob transactions so L2 rollups post cheaper data to Ethereum. Blob transactions cut rollup costs.';

delete process.env.GEMINI_API_KEY;
delete process.env.LLM_API_KEY;

const noKey = await extractKeywords({ text: TEXT });
ok(noKey.ok === true, 'the intent answers with no key present');
ok(noKey.keywords.length > 0, 'the deterministic extractor returns keywords');
ok(noKey.method === 'rules', 'without a model the method is the deterministic extractor');
ok(noKey.keywords.every((k) => TEXT.toLowerCase().includes(k.toLowerCase())), 'every keyword appears in the source text');

// A model that answers must not replace the ranked list.
const modelOnly = await extractKeywords({ text: TEXT }, { llmKeywords: async () => ({ keywords: ['blob transactions', 'rollup costs', 'ethereum'] }) });
ok(modelOnly.method === 'rules', 'a model reply made only of terms the spine already ranked adds nothing');
ok(modelOnly.keywords.length === noKey.keywords.length, 'the spine list length is unchanged by a redundant model reply');

// A term the model invents is rejected outright.
const invented = await extractKeywords({ text: TEXT }, { llmKeywords: async () => ({ keywords: ['quantum teleportation'] }) });
ok(!invented.keywords.includes('quantum teleportation'), 'a term absent from the text is rejected');
ok(invented.method === 'rules', 'a rejected addition leaves the deterministic method');

// When the extractor cannot fill the request, a term the model found in the text
// is kept after the spine.
const SHORT = 'Blob transactions cut rollup costs on Ethereum';
const spineShort = await extractKeywords({ text: SHORT, top_k: 8 });
ok(spineShort.keywords.length < 8, 'a short text leaves room under the requested count');
const added = await extractKeywords({ text: SHORT, top_k: 8 }, { llmKeywords: async () => ({ keywords: ['cut rollup', 'quantum teleportation'] }) });
ok(added.keywords.includes('cut rollup'), 'a term present in the text is merged in');
ok(added.keywords.indexOf('cut rollup') >= spineShort.keywords.length, 'the spine keeps precedence over model additions');
ok(!added.keywords.includes('quantum teleportation'), 'the invented term is rejected even when there is room');
ok(added.method === 'rules+llm', 'method names the merge');
ok(added.keyword_scores.length === added.keywords.length, 'every keyword carries a score');

// A full spine means the model is never consulted.
let called = 0;
await extractKeywords({ text: TEXT, top_k: 3 }, { llmKeywords: async () => { called += 1; return { keywords: ['x'] }; } });
ok(called === 0, 'a full spine costs no model call');

// A throwing model must not take the intent down.
const throws = await extractKeywords({ text: TEXT }, { llmKeywords: async () => { throw new Error('model down'); } });
ok(throws.ok === true && throws.keywords.length > 0, 'a failing model still yields the deterministic list');
ok(throws.method === 'rules', 'a failing model leaves the deterministic method');

// A model that returns nothing at all must not blank the answer.
const empty = await extractKeywords({ text: TEXT }, { llmKeywords: async () => null });
ok(empty.keywords.length === noKey.keywords.length, 'an empty model reply leaves the spine untouched');

// The deterministic spine runs even when a key is configured.
process.env.GEMINI_API_KEY = 'test-key-not-used';
const withKeyNoCall = await extractKeywords({ text: TEXT }, { llmKeywords: async () => null });
ok(withKeyNoCall.keywords.length > 0, 'a configured key does not skip the deterministic spine');
ok(withKeyNoCall.method === 'rules', 'a configured key with no model reply still reports the deterministic method');
delete process.env.GEMINI_API_KEY;

console.log(`\n${pass}/${pass} keyword spine assertions passed`);
