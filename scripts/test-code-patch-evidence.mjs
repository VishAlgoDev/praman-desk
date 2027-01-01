/**
 * CODE_PATCH_VERIFY_GENERAL read prose prompts as empty and abstained, even when the question
 * carried a diff, a code block, a commit description or a test log. Anjoman's Wave-4 grading
 * caught it: #7909 answered 4 of 4 but none of the answers scored near the known-good one.
 *
 * These checks pin the two mistakes that made that happen: a defect named in the question was
 * read as a build failure, and a described change was read as no evidence at all.
 */
import { extractPatchText, classifyPatchEvidence, firstSentence } from '../src/intelligence/code-patch-evidence.mjs';
import { verifyCodePatch } from '../src/intelligence/catalog-domination-intents.mjs';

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

const DIFF = '```diff\n--- a/src/parse.js\n+++ b/src/parse.js\n@@ -10,6 +10,8 @@ function parse(input) {\n   const trimmed = input.trim();\n+  if (!trimmed) return null;\n   const parts = trimmed.split(",");\n   return parts.map(Number);\n }\n```';
const CONCLUSION_ENUM = new Set(['success', 'failure', 'cancelled', 'skipped', 'neutral', 'timed_out', 'pending']);

await check('reads the patch out of question, prompt and body', () => {
  assert(extractPatchText({ question: 'Q' }).includes('Q'), 'question was dropped');
  assert(extractPatchText({ prompt: 'P' }).includes('P'), 'prompt was dropped');
  assert(extractPatchText({ body: 'B' }).includes('B'), 'body was dropped');
  assert(extractPatchText({ question: 'same', prompt: 'same' }) === 'same', 'the same text was counted twice');
  assert(extractPatchText({}) === '', 'an empty request produced text');
  return 'question, prompt and body all reach the parser';
});

await check('a fenced diff is a diff, with its hunk and line counts', () => {
  const ev = classifyPatchEvidence(DIFF);
  assert(ev.kind === 'diff', `kind was ${ev.kind}`);
  assert(ev.hunks === 1, `hunks was ${ev.hunks}`);
  assert(ev.added === 1 && ev.removed === 0, `counts were +${ev.added}/-${ev.removed}`);
  return '1 hunk, +1/-0';
});

await check('a defect named in the question is not a test failure', () => {
  const ev = classifyPatchEvidence(`The bug was a TypeError when input was empty. Patch:\n${DIFF}`);
  assert(ev.failure === null, `a described defect was read as ${ev.failure?.kind}`);
  assert(ev.describedDefect === true, 'the described defect was not noticed');
  return 'TypeError treated as the defect, not as output';
});

await check('real execution output is still a failure', () => {
  const failedTests = classifyPatchEvidence('Patch applied. `npm test` -> 3 failed, 12 passed.');
  assert(failedTests.failure?.kind === 'failed_tests', 'failed tests were missed');
  const exitCode = classifyPatchEvidence('Patch applied. The run exited with code 1.');
  assert(exitCode.failure?.kind === 'execution', 'a non-zero exit was missed');
  const trace = classifyPatchEvidence('After applying the patch:\nTraceback (most recent call last):\n  File "parse.py", line 4, in parse\nTypeError: bad input');
  assert(trace.failure !== null, 'a traceback was missed');
  return 'failed tests, exit code 1 and a traceback all read as failures';
});

await check('a commit message that names the change is a description, not nothing', () => {
  const ev = classifyPatchEvidence('Commit 9f2c1ab "guard empty input in parse()" adds an early return when the input is empty.');
  assert(ev.kind === 'description', `kind was ${ev.kind}`);
  assert(ev.describesChange === true, 'the change was not recognised');
  return 'described change recognised';
});

await check('a list of touched files describes no change', () => {
  const ev = classifyPatchEvidence('Changed files: src/parse.js, test/parse.test.js.');
  assert(ev.describesChange === false, 'a file list was read as a described change');
  return 'file list alone stays weak evidence';
});

await check('a question with no patch material still abstains', () => {
  const ev = classifyPatchEvidence('Is this patch good? I made some changes to the parser yesterday and I think it is fixed now.');
  assert(ev.kind === 'none', `kind was ${ev.kind}`);
  return 'no material, no verdict';
});

await check('a rewritten guard is not a removed guard', () => {
  const rewritten = classifyPatchEvidence('@@ -4,3 +4,4 @@\n-  if (x) return 1;\n+  if (x === null) return 0;\n+  if (x) return 1;');
  assert(rewritten.guardRemoved === false, 'a replaced guard was reported as removed');
  const removed = classifyPatchEvidence('@@ -4,3 +4,2 @@\n-  if (!user) throw new Error("no user");\n-  if (x) return 1;\n+  return 1;');
  assert(removed.guardRemoved === true, 'a removed guard was not reported');
  return 'replacement vs removal told apart';
});

await check('the handler answers a prose question with a fenced diff', async () => {
  const r = await verifyCodePatch({ question: `Does this patch fix the null dereference? ${DIFF}` });
  assert(r.found === true, 'the patch was not found');
  assert(r.passed === true, `passed was ${r.passed}`);
  assert(r.conclusion === 'success', `conclusion was ${r.conclusion}`);
  assert(/Patch looks correct/.test(r.summary), r.summary);
  return `${r.verdict} | ${r.summary.slice(0, 60)}`;
});

await check('the handler answers a diff supplied in the body field', async () => {
  const r = await verifyCodePatch({ body: '@@ -1,2 +1,3 @@\n-x\n+y\n+z' });
  assert(r.found === true && r.hunks === 1, `found=${r.found} hunks=${r.hunks}`);
  return 'body parsed';
});

await check('the handler answers a defect description without calling it a failure', async () => {
  const r = await verifyCodePatch({ question: 'The bug was a TypeError on empty input. The commit adds an early return in parse() when the input is empty. Does it fix the bug?' });
  assert(r.passed === true, `passed was ${r.passed}`);
  assert(!/fails tests/i.test(r.summary), r.summary);
  assert(r.evidence_kind === 'description', `evidence_kind was ${r.evidence_kind}`);
  return `${r.verdict} | ${r.summary.slice(0, 60)}`;
});

await check('the handler answers a test log', async () => {
  const pass = await verifyCodePatch({ question: 'I ran the suite after applying the patch: 12 passed, 0 failed. Verify the patch.' });
  assert(pass.passed === true && pass.tests_executed === true, `passed=${pass.passed} tests_executed=${pass.tests_executed}`);
  const fail = await verifyCodePatch({ question: 'The run after the patch shows 3 failed, 12 passed. Verify the patch.' });
  assert(fail.passed === false && fail.conclusion === 'failure', `passed=${fail.passed} conclusion=${fail.conclusion}`);
  return 'pass and fail logs both read';
});

await check('the handler still abstains when there is nothing to verify', async () => {
  const r = await verifyCodePatch({ question: 'Is this patch good? I made some changes yesterday.' });
  assert(r.verdict === 'insufficient_evidence', `verdict was ${r.verdict}`);
  assert(r.found === false, 'found was true without material');
  return 'abstains';
});

await check('every answer keeps the declared response schema', async () => {
  const answers = await Promise.all([
    verifyCodePatch({ question: `Diff:\n${DIFF}` }),
    verifyCodePatch({ question: 'Patch applied. `npm test` -> 3 failed, 12 passed.' }),
    verifyCodePatch({ question: 'Commit 9f2c1ab adds a null guard to parse().' }),
    verifyCodePatch({ question: 'Nothing about a patch here.' })
  ]);
  for (const r of answers) {
    assert(CONCLUSION_ENUM.has(r.conclusion), `conclusion ${r.conclusion} is outside the declared enum`);
    assert(typeof r.passed === 'boolean', `passed was ${typeof r.passed}`);
  }
  return `${answers.length} answers inside the enum`;
});

await check('the summary of a described patch fits on one line', () => {
  const long = 'The commit adds a null guard to parse() ' + 'and then explains the change at length '.repeat(10) + '.';
  const s = firstSentence(long);
  assert(s.length <= 160, `summary sentence was ${s.length} chars`);
  assert(!/[\u2013\u2014]/.test(s), 'an em dash reached the summary');
  return `${s.length} chars`;
});

console.log(`\n${passed}/${passed + failed} code patch evidence checks passed`);
if (failed > 0) process.exit(1);
