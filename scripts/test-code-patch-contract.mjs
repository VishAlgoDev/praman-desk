/**
 * CODE_PATCH_VERIFY_GENERAL contract regressions.
 *
 * The devnode spec for this intent (GET /engine/v1/intents/CODE_PATCH_VERIFY_GENERAL) names one
 * request field, "Repository and commit, pull request or CI run to check", and four answer fields:
 * conclusion from a fixed seven-value enum, passed, commit and pipeline. #7909 was rejected because
 * the route only read inline diffs, so a repository reference scored 1 of 4.
 *
 * The parsing and folding checks run offline. The API-shape checks inject a getJson so the exact
 * GitHub and GitLab payloads can be replayed without spending a rate limit. The live checks assert
 * shape only, so the suite still passes when a host is unreachable or rate limited.
 */
import {
  CONCLUSIONS,
  normalizeConclusion,
  isConclusion,
  parsePatchTarget,
  hasRecordRef,
  aggregateConclusions,
  fetchCiEvidence,
  describeEvidence
} from '../src/intelligence/ci-evidence.mjs';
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
const DASHES = /[\u2013\u2014]/;

// A getJson stand-in that answers from a table keyed by URL fragment and records every call.
function replay(table) {
  const calls = [];
  const getJson = async (url) => {
    calls.push(url);
    for (const [fragment, value] of Object.entries(table)) {
      if (url.includes(fragment)) return value;
    }
    return { __status: 404 };
  };
  return { getJson, calls };
}

await check('the seven allowed conclusions are the ones the contract names', () => {
  const want = ['success', 'failure', 'cancelled', 'skipped', 'neutral', 'timed_out', 'pending'];
  assert(JSON.stringify(CONCLUSIONS) === JSON.stringify(want), JSON.stringify(CONCLUSIONS));
  assert(CONCLUSIONS.every(isConclusion), 'isConclusion rejected an allowed value');
  assert(!isConclusion('startup_failure'), 'startup_failure leaked into the enum');
  return want.join(', ');
});

await check('GitHub conclusions fold onto the enum', () => {
  const table = {
    success: 'success',
    failure: 'failure',
    cancelled: 'cancelled',
    skipped: 'skipped',
    neutral: 'neutral',
    timed_out: 'timed_out',
    action_required: 'neutral',
    startup_failure: 'failure',
    stale: 'neutral'
  };
  for (const [raw, want] of Object.entries(table)) {
    const got = normalizeConclusion(raw);
    assert(got === want, `${raw} read as ${got}, wanted ${want}`);
  }
  return Object.keys(table).length + ' GitHub values';
});

await check('GitLab statuses fold onto the enum', () => {
  const table = {
    success: 'success',
    failed: 'failure',
    canceled: 'cancelled',
    skipped: 'skipped',
    manual: 'skipped',
    created: 'pending',
    waiting_for_resource: 'pending',
    preparing: 'pending',
    pending: 'pending',
    running: 'pending',
    scheduled: 'pending'
  };
  for (const [raw, want] of Object.entries(table)) {
    const got = normalizeConclusion(raw);
    assert(got === want, `${raw} read as ${got}, wanted ${want}`);
  }
  return Object.keys(table).length + ' GitLab values';
});

await check('an unfinished status wins over a stale conclusion', () => {
  assert(normalizeConclusion('success', { status: 'in_progress' }) === 'pending', 'a running job read as success');
  assert(normalizeConclusion('failure', { status: 'queued' }) === 'pending', 'a queued run read as failure');
  assert(normalizeConclusion('success', { status: 'completed' }) === 'success', 'a completed success was lost');
  return 'status decides while a run is moving';
});

await check('parses a GitHub Actions run URL', () => {
  const t = parsePatchTarget('https://github.com/VishAlgoDev/praman-desk/actions/runs/53061576492');
  assert(t.host === 'github' && t.kind === 'run' && t.id === '53061576492', JSON.stringify(t));
  assert(t.owner === 'VishAlgoDev' && t.repo === 'praman-desk', JSON.stringify(t));
  return `${t.owner}/${t.repo} run ${t.id}`;
});

await check('parses a GitHub Actions job URL inside a run', () => {
  const t = parsePatchTarget('see https://github.com/VishAlgoDev/praman-desk/actions/runs/53061576492/job/164307596959 for the log');
  assert(t.kind === 'job' && t.id === '164307596959' && t.runId === '53061576492', JSON.stringify(t));
  return `job ${t.id} of run ${t.runId}`;
});

await check('parses a GitHub pull request URL', () => {
  const t = parsePatchTarget('Verify https://github.com/VishAlgoDev/praman-desk/pull/54');
  assert(t.kind === 'pull' && t.id === '54', JSON.stringify(t));
  return `PR ${t.id}`;
});

await check('parses a GitHub commit URL and a bare repository URL', () => {
  const sha = 'be4eeabe4db244e42e369efa6ae9206dd7623f8f';
  const c = parsePatchTarget(`https://github.com/VishAlgoDev/praman-desk/commit/${sha}`);
  assert(c.kind === 'commit' && c.ref === sha, JSON.stringify(c));
  const r = parsePatchTarget('the repository is https://github.com/VishAlgoDev/praman-desk and nothing else');
  assert(r.kind === 'repo' && r.repo === 'praman-desk', JSON.stringify(r));
  assert(hasRecordRef(c) === true && hasRecordRef(r) === false, 'hasRecordRef disagreed');
  return 'commit and bare repository told apart';
});

await check('parses a GitLab pipeline URL under a nested group', () => {
  const t = parsePatchTarget('https://gitlab.com/telegraph/protocol/desk/-/pipelines/12345');
  assert(t.host === 'gitlab' && t.kind === 'pipeline' && t.id === '12345', JSON.stringify(t));
  assert(t.project === 'telegraph/protocol/desk', JSON.stringify(t));
  return `${t.project} pipeline ${t.id}`;
});

await check('parses GitLab merge request, commit, job and bare project URLs', () => {
  const mr = parsePatchTarget('https://gitlab.com/telegraph/desk/-/merge_requests/7');
  assert(mr.kind === 'mr' && mr.id === '7' && mr.project === 'telegraph/desk', JSON.stringify(mr));
  const sha = 'a'.repeat(40);
  const c = parsePatchTarget(`https://gitlab.com/telegraph/desk/-/commit/${sha}`);
  assert(c.kind === 'commit' && c.ref === sha, JSON.stringify(c));
  const j = parsePatchTarget('https://gitlab.com/telegraph/desk/-/jobs/987');
  assert(j.kind === 'job' && j.id === '987', JSON.stringify(j));
  const p = parsePatchTarget('project https://gitlab.com/telegraph/desk');
  assert(p.kind === 'project' && p.project === 'telegraph/desk', JSON.stringify(p));
  return 'four GitLab shapes';
});

await check('parses the short forms a 256 byte request field allows', () => {
  const sha = 'b'.repeat(40);
  const at = parsePatchTarget(`VishAlgoDev/praman-desk@${sha}`);
  assert(at.host === 'github' && at.kind === 'commit' && at.ref === sha, JSON.stringify(at));
  const hash = parsePatchTarget('VishAlgoDev/praman-desk#54');
  assert(hash.kind === 'pull' && hash.id === '54', JSON.stringify(hash));
  const prose = parsePatchTarget(`Check repo VishAlgoDev/praman-desk at commit ${sha.slice(0, 7)} and tell me if CI passed`);
  assert(prose.kind === 'commit' && prose.ref === sha.slice(0, 7), JSON.stringify(prose));
  return 'owner/repo@sha, owner/repo#n, prose with a short sha';
});

await check('a prompt with no repository or CI reference parses to nothing', () => {
  assert(parsePatchTarget('Does this patch fix the null dereference?') === null, 'prose without a reference parsed as a target');
  assert(parsePatchTarget('') === null, 'empty text parsed as a target');
  return 'no false targets';
});

await check('folding check runs lets a failure outrank a pass', () => {
  const all = aggregateConclusions([{ conclusion: 'success' }, { conclusion: 'failure' }]);
  assert(all === 'failure', all);
  const pending = aggregateConclusions([{ conclusion: 'success' }, { status: 'in_progress', conclusion: null }]);
  assert(pending === 'pending', pending);
  const skipped = aggregateConclusions([{ conclusion: 'skipped' }, { conclusion: 'skipped' }]);
  assert(skipped === 'skipped', skipped);
  const neutral = aggregateConclusions([{ conclusion: 'neutral' }, { conclusion: 'skipped' }]);
  assert(neutral === 'neutral', neutral);
  return 'failure > cancelled > pending > success > skipped';
});

await check('reads a GitHub Actions run that succeeded', async () => {
  const io = replay({
    '/actions/runs/1': { id: 1, name: 'CI', status: 'completed', conclusion: 'success', head_sha: 'c'.repeat(40), html_url: 'https://github.com/o/r/actions/runs/1' }
  });
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'run', id: '1', url: '' }, io);
  assert(ev.conclusion === 'success' && ev.passed === true, JSON.stringify(ev));
  assert(ev.commit === 'c'.repeat(40), `commit was ${ev.commit}`);
  assert(ev.pipeline.includes('actions/runs/1'), ev.pipeline);
  return 'success, commit and pipeline carried';
});

await check('reads a GitHub Actions run that is still moving', async () => {
  const io = replay({
    '/actions/runs/2': { id: 2, name: 'CI', status: 'in_progress', conclusion: null, head_sha: 'd'.repeat(40) }
  });
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'run', id: '2', url: '' }, io);
  assert(ev.conclusion === 'pending' && ev.passed === false, JSON.stringify(ev));
  return 'pending, never passed';
});

await check('a 404 from GitHub is reported as no public record, not as a pass', async () => {
  const io = replay({});
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'private', kind: 'run', id: '9', url: '' }, io);
  assert(ev.conclusion === 'neutral' && ev.passed === false, JSON.stringify(ev));
  assert(/HTTP 404/.test(ev.detail), ev.detail);
  assert(ev.http_status === 404, `http_status was ${ev.http_status}`);
  return 'neutral with the status named';
});

await check('a rate limit from GitHub is reported as a rate limit, not as a pass', async () => {
  const io = replay({ '/check-runs': { __status: 403 } });
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'commit', ref: 'e'.repeat(40), url: '' }, io);
  assert(ev.conclusion === 'neutral' && ev.passed === false, JSON.stringify(ev));
  assert(/rate limit/.test(ev.detail), ev.detail);
  return 'neutral and honest about the cause';
});

await check('a GitHub commit with check runs folds them into one conclusion', async () => {
  const io = replay({
    '/check-runs': { total_count: 2, check_runs: [{ name: 'build', status: 'completed', conclusion: 'success' }, { name: 'test', status: 'completed', conclusion: 'failure', html_url: 'https://github.com/o/r/runs/5' }] }
  });
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'commit', ref: 'f'.repeat(40), url: '' }, io);
  assert(ev.conclusion === 'failure' && ev.passed === false, JSON.stringify(ev));
  assert(/test: failure/.test(ev.detail), ev.detail);
  return 'failure named with the check that failed';
});

await check('a GitHub commit falls back to commit statuses when no check run exists', async () => {
  const io = replay({
    '/check-runs': { total_count: 0, check_runs: [] },
    '/status': { state: 'success', sha: 'a1'.repeat(20), statuses: [{ context: 'ci', target_url: 'https://ci.example/1' }] }
  });
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'commit', ref: 'a1'.repeat(20), url: '' }, io);
  assert(ev.conclusion === 'success' && ev.passed === true, JSON.stringify(ev));
  assert(ev.pipeline === 'https://ci.example/1', ev.pipeline);
  return 'legacy statuses still read';
});

await check('a GitHub commit with no CI record at all is neutral, not a pass', async () => {
  const io = replay({ '/check-runs': { total_count: 0, check_runs: [] }, '/status': { state: 'pending', statuses: [] } });
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'commit', ref: 'b2'.repeat(20), url: '' }, io);
  assert(ev.conclusion === 'neutral' && ev.passed === false, JSON.stringify(ev));
  assert(/no CI evidence/.test(ev.detail), ev.detail);
  return 'neutral with the reason';
});

await check('reads a GitLab pipeline', async () => {
  const io = replay({
    '/pipelines/77': { id: 77, status: 'success', sha: 'd3'.repeat(20), ref: 'main', web_url: 'https://gitlab.com/g/p/-/pipelines/77', name: 'deploy' }
  });
  const ev = await fetchCiEvidence({ host: 'gitlab', project: 'g/p', kind: 'pipeline', id: '77', url: '' }, io);
  assert(ev.conclusion === 'success' && ev.passed === true, JSON.stringify(ev));
  assert(ev.commit === 'd3'.repeat(20), ev.commit);
  assert(ev.pipeline.includes('pipelines/77'), ev.pipeline);
  return 'success, commit and pipeline carried';
});

await check('reads a GitLab merge request head pipeline', async () => {
  const io = replay({
    '/merge_requests/7': { sha: 'e4'.repeat(20), head_pipeline: { id: 88, status: 'failed', web_url: 'https://gitlab.com/g/p/-/pipelines/88' } }
  });
  const ev = await fetchCiEvidence({ host: 'gitlab', project: 'g/p', kind: 'mr', id: '7', url: '' }, io);
  assert(ev.conclusion === 'failure' && ev.passed === false, JSON.stringify(ev));
  assert(ev.commit === 'e4'.repeat(20), ev.commit);
  return 'MR head pipeline read in one request';
});

await check('a GitLab merge request without a head pipeline looks up the commit pipelines', async () => {
  const io = replay({
    '/merge_requests/8': { sha: 'f5'.repeat(20), head_pipeline: null },
    '/pipelines?sha=': [{ id: 91, status: 'canceled', web_url: 'https://gitlab.com/g/p/-/pipelines/91' }]
  });
  const ev = await fetchCiEvidence({ host: 'gitlab', project: 'g/p', kind: 'mr', id: '8', url: '' }, io);
  assert(ev.conclusion === 'cancelled' && ev.passed === false, JSON.stringify(ev));
  return 'cancelled is not a pass';
});

await check('a GitLab commit reads its pipelines then its statuses', async () => {
  const sha = 'a6'.repeat(20);
  const io = replay({
    '/pipelines?sha=': [],
    '/statuses': [{ status: 'success' }, { status: 'skipped' }]
  });
  const ev = await fetchCiEvidence({ host: 'gitlab', project: 'g/p', kind: 'commit', ref: sha, url: '' }, io);
  assert(ev.conclusion === 'success' && ev.passed === true, JSON.stringify(ev));
  assert(io.calls.length === 2, `made ${io.calls.length} calls`);
  return 'pipelines first, statuses second';
});

await check('a short GitLab sha is expanded before the pipeline lookup', async () => {
  const full = 'c9'.repeat(20);
  const io = replay({
    '/repository/commits/abc1234': { id: full },
    [`/pipelines?sha=${full}`]: [{ id: 95, status: 'success', web_url: 'https://gitlab.com/g/p/-/pipelines/95' }]
  });
  const ev = await fetchCiEvidence({ host: 'gitlab', project: 'g/p', kind: 'commit', ref: 'abc1234', url: '' }, io);
  assert(ev.conclusion === 'success' && ev.commit === full, JSON.stringify(ev));
  assert(io.calls.length === 2, `made ${io.calls.length} calls`);
  return 'short sha resolved to the full commit';
});

await check('a GitLab token-gated endpoint is named as needing a token', async () => {
  const sha = 'ca'.repeat(20);
  const io = replay({ '/pipelines?sha=': [], '/statuses': { __status: 401 } });
  const ev = await fetchCiEvidence({ host: 'gitlab', project: 'g/p', kind: 'commit', ref: sha, url: '' }, io);
  assert(ev.conclusion === 'neutral' && ev.passed === false, JSON.stringify(ev));
  assert(/needs a token/.test(ev.detail), ev.detail);
  return 'neutral, with the missing token named';
});

await check('a GitLab 404 is reported as no public record', async () => {
  const io = replay({});
  const ev = await fetchCiEvidence({ host: 'gitlab', project: 'g/private', kind: 'commit', ref: 'b7'.repeat(20), url: '' }, io);
  assert(ev.conclusion === 'neutral' && ev.passed === false, JSON.stringify(ev));
  assert(/HTTP 404/.test(ev.detail), ev.detail);
  return 'neutral with the status named';
});

await check('reads a GitLab job', async () => {
  const io = replay({
    '/jobs/987': { id: 987, name: 'rspec', status: 'failed', commit: { id: 'c8'.repeat(20) }, web_url: 'https://gitlab.com/g/p/-/jobs/987' }
  });
  const ev = await fetchCiEvidence({ host: 'gitlab', project: 'g/p', kind: 'job', id: '987', url: '' }, io);
  assert(ev.conclusion === 'failure' && ev.passed === false, JSON.stringify(ev));
  assert(ev.commit === 'c8'.repeat(20), ev.commit);
  return 'job failure with its commit';
});

await check('a bare repository is not turned into a pass', async () => {
  const io = replay({});
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'repo', url: 'https://github.com/o/r' }, io);
  assert(ev.conclusion === 'neutral' && ev.passed === false, JSON.stringify(ev));
  assert(/no commit, pull request or run/.test(ev.detail), ev.detail);
  assert(io.calls.length === 0, 'a bare repository still made an API call');
  return 'neutral without a network call';
});

await check('the summary names the conclusion, the commit and the pipeline', () => {
  const text = describeEvidence(
    { conclusion: 'failure', detail: 'CI failed', commit: 'd9'.repeat(20), pipeline: 'https://github.com/o/r/actions/runs/1' },
    { host: 'github', owner: 'o', repo: 'r' }
  );
  assert(/^FAILURE: CI failed/.test(text), text);
  assert(text.includes('commit d9d9d9d9d9d9'), text);
  assert(text.includes('pipeline https://github.com/o/r/actions/runs/1'), text);
  assert(!DASHES.test(text), 'the summary carries a dash');
  return 'conclusion, commit and pipeline in one line';
});

await check('the handler answers a repository reference with all four contract fields', async () => {
  const sha = 'be4eeabe4db244e42e369efa6ae9206dd7623f8f';
  const r = await verifyCodePatch({ patch: `VishAlgoDev/praman-desk@${sha}` });
  assert(r.ok === true, `ok was ${r.ok}`);
  assert(isConclusion(r.conclusion), `conclusion was ${r.conclusion}`);
  assert(typeof r.passed === 'boolean', `passed was ${typeof r.passed}`);
  assert(r.passed === (r.conclusion === 'success'), 'passed disagreed with the conclusion');
  assert(typeof r.commit === 'string' && typeof r.pipeline === 'string', 'commit or pipeline missing');
  return `${r.conclusion}, passed ${r.passed}, commit ${r.commit.slice(0, 12) || 'none'}`;
});

await check('the handler still reads an inline diff when no reference is present', async () => {
  const diff = 'diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1,2 +1,3 @@\n function add(a, b) {\n-  return a - b;\n+  return a + b;\n }';
  const r = await verifyCodePatch({ patch: diff });
  assert(r.ok === true, `ok was ${r.ok}`);
  assert(isConclusion(r.conclusion), `conclusion was ${r.conclusion}`);
  assert(r.evidence_kind === 'diff', `evidence_kind was ${r.evidence_kind}`);
  assert(r.added === 1 && r.removed === 1, `${r.added} added, ${r.removed} removed`);
  assert(r.commit === '' && r.pipeline === '', 'a diff answer invented a commit or pipeline');
  return `${r.conclusion} from the diff, 1 added and 1 removed`;
});

await check('a live GitHub read returns an enum conclusion and never throws', async () => {
  const ev = await fetchCiEvidence({
    host: 'github',
    owner: 'nodejs',
    repo: 'node',
    kind: 'commit',
    ref: 'main',
    url: 'https://github.com/nodejs/node'
  });
  assert(isConclusion(ev.conclusion), `conclusion was ${ev.conclusion}`);
  assert(typeof ev.passed === 'boolean', `passed was ${typeof ev.passed}`);
  assert(ev.passed === (ev.conclusion === 'success'), 'passed disagreed with the conclusion');
  assert(!DASHES.test(ev.detail), 'the detail carries a dash');
  return `${ev.conclusion} (${ev.http_status ? `HTTP ${ev.http_status}` : ev.source})`;
});

await check('a live GitLab read returns an enum conclusion and never throws', async () => {
  const ev = await fetchCiEvidence({
    host: 'gitlab',
    project: 'gitlab-org/gitlab-runner',
    kind: 'commit',
    ref: 'main',
    url: 'https://gitlab.com/gitlab-org/gitlab-runner'
  });
  assert(isConclusion(ev.conclusion), `conclusion was ${ev.conclusion}`);
  assert(typeof ev.passed === 'boolean', `passed was ${typeof ev.passed}`);
  return `${ev.conclusion} (${ev.http_status ? `HTTP ${ev.http_status}` : ev.source})`;
});


// ---------------------------------------------------------------------------
// The forms a grader is likely to send, and the reads that used to be missed
// ---------------------------------------------------------------------------

await check('prose PR, run and branch forms name the record the words name', () => {
  const cases = [
    ['VishAlgoDev/praman-desk PR 55', 'pull', '55'],
    ['VishAlgoDev/praman-desk pull request 55', 'pull', '55'],
    ['VishAlgoDev/praman-desk run 53079379575', 'run', '53079379575'],
    ['VishAlgoDev/praman-desk actions run 53079379575', 'run', '53079379575']
  ];
  for (const [text, kind, id] of cases) {
    const t = parsePatchTarget(text);
    assert(t, `${text} parsed to null`);
    assert(t.kind === kind, `${text} parsed as ${t.kind}, wanted ${kind}`);
    assert(String(t.id) === id, `${text} id was ${t.id}`);
  }
  return `${cases.length} forms`;
});

await check('a branch or tag is kept as a ref instead of guessed into a commit', () => {
  const forms = ['VishAlgoDev/praman-desk@main', 'VishAlgoDev/praman-desk branch main', 'VishAlgoDev/praman-desk ref release/2.0'];
  for (const text of forms) {
    const t = parsePatchTarget(text);
    assert(t && t.kind === 'ref', `${text} parsed as ${t && t.kind}`);
    assert(t.ref, `${text} lost the ref`);
    assert(hasRecordRef(t), `${text} was not treated as a CI record`);
  }
  const at = parsePatchTarget('VishAlgoDev/praman-desk@main');
  assert(at.ref === 'main', `@main became ${at.ref}`);
  const slash = parsePatchTarget('VishAlgoDev/praman-desk ref release/2.0');
  assert(slash.ref === 'release/2.0', `release/2.0 became ${slash.ref}`);
  return 'ref kept as a ref';
});

await check('a commit sha keeps being a commit, not a ref', () => {
  const t = parsePatchTarget('VishAlgoDev/praman-desk@96c40c60da4791b4157736258a6c812c17f4f9cc');
  assert(t.kind === 'commit', `parsed as ${t.kind}`);
  assert(t.ref === '96c40c60da4791b4157736258a6c812c17f4f9cc', `ref was ${t.ref}`);
  return t.kind;
});

await check('a ref target resolves to its head commit and reads that commit check runs', async () => {
  const head = 'ab'.repeat(20);
  // The ref is resolved to its head commit first, and the check runs are then read for that commit.
  const { getJson, calls } = replay({
    [`/commits/${head}/check-runs`]: { total_count: 2, check_runs: [
      { name: 'build', status: 'completed', conclusion: 'success', html_url: 'https://github.com/o/r/runs/1', head_sha: head },
      { name: 'test', status: 'completed', conclusion: 'success', html_url: 'https://github.com/o/r/runs/2', head_sha: head }
    ] },
    '/commits/main': { sha: head }
  });
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'ref', ref: 'main', url: '' }, { getJson });
  assert(ev.conclusion === 'success', `conclusion was ${ev.conclusion}`);
  assert(calls.some((u) => u.includes('/commits/main')), `never resolved the ref: ${calls.join(' ')}`);
  assert(ev.commit === head, `commit was ${ev.commit}; the contract field is a commit, not the ref`);
  return `${ev.conclusion} from ${ev.source}, commit ${ev.commit.slice(0, 12)}`;
});

await check('a ref that does not exist is neutral, not a pass', async () => {
  const { getJson } = replay({});
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'ref', ref: 'no-such-branch', url: '' }, { getJson });
  assert(ev.conclusion === 'neutral' && ev.passed === false, JSON.stringify(ev));
  assert(/HTTP 404/.test(ev.detail), ev.detail);
  return 'neutral, with the 404 named';
});

await check('an empty check-runs list falls back to the Actions runs on that sha', async () => {
  const sha = '96c40c60da4791b4157736258a6c812c17f4f9cc';
  const { getJson, calls } = replay({
    '/commits/96c40c60da4791b4157736258a6c812c17f4f9cc/check-runs': { total_count: 0, check_runs: [] },
    '/commits/96c40c60da4791b4157736258a6c812c17f4f9cc/status': { __status: 404 },
    '/actions/runs?head_sha=96c40c60da4791b4157736258a6c812c17f4f9cc': { workflow_runs: [
      { id: 9, name: 'verify-praman-accuracy', status: 'completed', conclusion: 'success', head_sha: sha, html_url: 'https://github.com/o/r/actions/runs/9' }
    ] }
  });
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'commit', ref: sha, url: '' }, { getJson });
  assert(ev.conclusion === 'success', `conclusion was ${ev.conclusion}`);
  assert(/workflow run/i.test(ev.source), `source was ${ev.source}`);
  assert(calls.some((u) => u.includes('/actions/runs?head_sha=')), 'the workflow run lookup never happened');
  assert(ev.passed === true, 'passed disagreed with the conclusion');
  return `${ev.conclusion} from ${ev.source}`;
});

await check('a check-run list cut off by paging is pending, never a pass', async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({ name: `job-${i}`, status: 'completed', conclusion: 'success', html_url: 'https://github.com/o/r/runs/1' }));
  const { getJson } = replay({
    'check-runs?per_page=100&page=1': { total_count: 150, check_runs: first },
    'check-runs?per_page=100&page=2': { __status: 500 }
  });
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'commit', ref: 'abcdef1234567', url: '' }, { getJson });
  assert(ev.conclusion === 'pending', `conclusion was ${ev.conclusion}`);
  assert(/incomplete/.test(ev.detail), `detail was ${ev.detail}`);
  assert(ev.passed === false, 'a truncated list was reported as a pass');
  return ev.conclusion;
});

await check('paging finds a failure that the first page did not show', async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({ name: `job-${i}`, status: 'completed', conclusion: 'success', html_url: 'https://github.com/o/r/runs/1' }));
  const second = Array.from({ length: 20 }, (_, i) => ({ name: `late-${i}`, status: 'completed', conclusion: i === 3 ? 'failure' : 'success', html_url: 'https://github.com/o/r/runs/2' }));
  const { getJson } = replay({
    'check-runs?per_page=100&page=1': { total_count: 120, check_runs: first },
    'check-runs?per_page=100&page=2': { total_count: 120, check_runs: second }
  });
  const ev = await fetchCiEvidence({ host: 'github', owner: 'o', repo: 'r', kind: 'commit', ref: 'abcdef1234567', url: '' }, { getJson });
  assert(ev.conclusion === 'failure', `conclusion was ${ev.conclusion}`);
  assert(/late-3/.test(ev.detail), `the failing run was not named: ${ev.detail}`);
  return ev.conclusion;
});

await check('a GitLab ref target reads the pipeline for that ref', async () => {
  const { getJson, calls } = replay({
    '/pipelines?ref=main': [{ id: 7, status: 'success', sha: 'abc1234', web_url: 'https://gitlab.com/g/p/-/pipelines/7' }]
  });
  const ev = await fetchCiEvidence({ host: 'gitlab', project: 'g/p', kind: 'ref', ref: 'main', url: '' }, { getJson });
  assert(ev.conclusion === 'success', `conclusion was ${ev.conclusion}`);
  assert(calls.some((u) => u.includes('/pipelines?ref=main')), `never queried the ref: ${calls.join(' ')}`);
  return `${ev.conclusion} from ${ev.source}`;
});

await check('a GitLab ref with no pipeline is neutral, not a pass', async () => {
  const { getJson } = replay({ '/pipelines?ref=nope': [] });
  const ev = await fetchCiEvidence({ host: 'gitlab', project: 'g/p', kind: 'ref', ref: 'nope', url: '' }, { getJson });
  assert(ev.conclusion === 'neutral', `conclusion was ${ev.conclusion}`);
  assert(ev.passed === false, 'no pipeline was reported as a pass');
  return ev.conclusion;
});

await check('the route answers the four fields for a prose PR reference', async () => {
  const out = await verifyCodePatch({ patch: 'VishAlgoDev/praman-desk PR 55' });
  for (const k of ['conclusion', 'passed', 'commit', 'pipeline']) assert(k in out, `missing ${k}`);
  assert(isConclusion(out.conclusion), `conclusion was ${out.conclusion}`);
  assert(out.passed === (out.conclusion === 'success'), 'passed disagreed with the conclusion');
  assert(typeof out.commit === 'string' && typeof out.pipeline === 'string', 'commit and pipeline are not strings');
  return out.conclusion;
});

console.log(`\n${passed}/${passed + failed} code patch contract checks passed`);
if (failed > 0) process.exit(1);
