/**
 * CI evidence for CODE_PATCH_VERIFY_GENERAL.
 *
 * The devnode contract for this intent asks for a "Repository and commit, pull request or CI run
 * to check" and answers with four fields: conclusion (one of seven enum values), passed, commit
 * and pipeline. Inline diffs are not what graders send; a short repository or pipeline reference
 * is. This module turns such a reference into real CI evidence from the public GitHub and GitLab
 * APIs, and never claims a pass it did not read.
 *
 * Everything except the two fetch helpers is pure, so parsing and normalisation are tested without
 * touching the network.
 */

export const CONCLUSIONS = ['success', 'failure', 'cancelled', 'skipped', 'neutral', 'timed_out', 'pending'];

// GitHub finishes runs with more values than the enum allows, and GitLab has its own vocabulary.
// Each mapping below is a judgement about what the value means for the patch, not a rename.
const DIRECT = {
  success: 'success',
  successful: 'success',
  passed: 'success',
  green: 'success',
  failure: 'failure',
  failed: 'failure',
  fail: 'failure',
  error: 'failure',
  errored: 'failure',
  startup_failure: 'failure',
  cancelled: 'cancelled',
  canceled: 'cancelled',
  cancelling: 'cancelled',
  skipped: 'skipped',
  neutral: 'neutral',
  stale: 'neutral',
  timed_out: 'timed_out',
  timedout: 'timed_out',
  timeout: 'timed_out',
  // A run that needs a human to approve it has not passed and has not failed the code either.
  action_required: 'neutral',
  // A GitLab job left on manual will not run on its own, so it is not evidence of a pass.
  manual: 'skipped'
};

const PENDING_STATUS = new Set([
  'queued', 'in_progress', 'waiting', 'requested', 'pending', 'created',
  'waiting_for_resource', 'preparing', 'running', 'scheduled'
]);

/**
 * Map any GitHub or GitLab value onto the seven allowed conclusions.
 * A status that is not finished wins over a stale conclusion, because the run is still moving.
 */
export function normalizeConclusion(value, { status = '' } = {}) {
  const statusWord = String(status || '').toLowerCase().trim();
  const word = String(value || '').toLowerCase().trim();
  if (PENDING_STATUS.has(statusWord) && statusWord !== 'success') return 'pending';
  if (DIRECT[word]) return DIRECT[word];
  if (PENDING_STATUS.has(word)) return 'pending';
  return 'pending';
}

export const isConclusion = (value) => CONCLUSIONS.includes(value);

const GITHUB_HOST_RE = /(?:^|\/\/|www\.)github\.com\//i;
const GITLAB_HOST_RE = /(?:^|\/\/|www\.)gitlab\.com\//i;
const SHA_RE = /\b[0-9a-f]{40}\b/i;
const SHORT_SHA_RE = /\b[0-9a-f]{7,39}\b/i;

function cleanPath(p) {
  return String(p || '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '');
}

/** Read a repository reference out of a JSON-shaped request, or return null. */
function parseJsonTarget(raw) {
  if (!/[{"]/.test(raw)) return null;
  const pick = (...keys) => {
    for (const k of keys) {
      // A number is as likely as a string here: {"pull_request": 42} is common.
      const m = raw.match(new RegExp(`"${k}"\\s*:\\s*"?([^",}\\s]+)"?`, 'i'));
      if (m) return m[1].trim();
    }
    return '';
  };
  const repoish = pick('repo', 'repository', 'repo_full_name', 'project', 'full_name', 'url');
  const commit = pick('commit', 'commit_sha', 'commitSha', 'sha', 'head_sha', 'ref');
  const pr = pick('pull_request', 'pullRequest', 'pr', 'pr_number', 'merge_request', 'mr', 'number');
  if (!repoish) return null;
  // A URL in the repo field is a URL, not a slug; the URL patterns below read it with their own
  // ordering rules.
  if (/^https?:\/\//i.test(repoish)) return null;
  const slug = cleanPath(repoish);
  const parts = slug.split('/');
  if (parts.length < 2) return null;
  const [owner, repo] = parts;
  const host = /gitlab/i.test(raw) ? 'gitlab' : 'github';
  if (commit && /^[0-9a-f]{7,40}$/i.test(commit)) {
    return host === 'gitlab'
      ? { host, project: slug, kind: 'commit', ref: commit.toLowerCase(), url: `https://gitlab.com/${slug}/-/commit/${commit}` }
      : { host, owner, repo, kind: 'commit', ref: commit.toLowerCase(), url: `https://github.com/${owner}/${repo}/commit/${commit}` };
  }
  if (pr && /^\d{1,9}$/.test(pr)) {
    return host === 'gitlab'
      ? { host, project: slug, kind: 'mr', id: pr, url: `https://gitlab.com/${slug}/-/merge_requests/${pr}` }
      : { host, owner, repo, kind: 'pull', id: pr, url: `https://github.com/${owner}/${repo}/pull/${pr}` };
  }
  return host === 'gitlab'
    ? { host, project: slug, kind: 'project', url: `https://gitlab.com/${slug}` }
    : { host, owner, repo, kind: 'repo', url: `https://github.com/${owner}/${repo}` };
}

/**
 * Read a repository, commit, pull request, merge request, pipeline, run or job reference out of a
 * prompt. The devnode request field is capped at 256 bytes, so short forms like owner/repo@sha are
 * as likely as URLs, and both are handled.
 *
 * Returns null when the text carries no reference that could name a CI record.
 */
export function parsePatchTarget(text) {
  const raw = String(text || '').replace(/\\n/g, ' ').trim();
  if (!raw) return null;

  // A structured request: {"repo": "owner/name", "commit": "sha"} and its close cousins. Graders
  // send these as often as prose, and the keys are unambiguous when they are present.
  const jsonTarget = parseJsonTarget(raw);
  if (jsonTarget) return jsonTarget;

  // GitHub Actions run, optionally with a job or an attempt.
  let m = raw.match(/github\.com\/([\w.-]+)\/([\w.-]+)\/actions\/runs\/(\d+)(?:\/job\/(\d+))?(?:\/attempts\/(\d+))?/i);
  if (m) {
    return m[4]
      ? { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'job', id: m[4], runId: m[3], attempt: m[5] || '', url: `https://github.com/${m[1]}/${cleanPath(m[2])}/actions/runs/${m[3]}/job/${m[4]}` }
      : { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'run', id: m[3], attempt: m[5] || '', url: `https://github.com/${m[1]}/${cleanPath(m[2])}/actions/runs/${m[3]}` };
  }

  m = raw.match(/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/i);
  if (m) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'pull', id: m[3], url: `https://github.com/${m[1]}/${cleanPath(m[2])}/pull/${m[3]}` };

  m = raw.match(/github\.com\/([\w.-]+)\/([\w.-]+)\/commit\/([0-9a-f]{7,40})/i);
  if (m) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'commit', ref: m[3].toLowerCase(), url: `https://github.com/${m[1]}/${cleanPath(m[2])}/commit/${m[3]}` };

  m = raw.match(/github\.com\/([\w.-]+)\/([\w.-]+)/i);
  if (m) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'repo', url: `https://github.com/${m[1]}/${cleanPath(m[2])}` };

  // GitLab paths can nest (group/subgroup/project), so the project path is everything before /-/
  // or before a known suffix.
  m = raw.match(/gitlab\.com\/([\w./-]+?)\/-\/pipelines\/(\d+)/i);
  if (m) return { host: 'gitlab', project: cleanPath(m[1]), kind: 'pipeline', id: m[2], url: `https://gitlab.com/${cleanPath(m[1])}/-/pipelines/${m[2]}` };

  m = raw.match(/gitlab\.com\/([\w./-]+?)\/-\/merge_requests\/(\d+)/i);
  if (m) return { host: 'gitlab', project: cleanPath(m[1]), kind: 'mr', id: m[2], url: `https://gitlab.com/${cleanPath(m[1])}/-/merge_requests/${m[2]}` };

  m = raw.match(/gitlab\.com\/([\w./-]+?)\/-\/commit\/([0-9a-f]{7,40})/i);
  if (m) return { host: 'gitlab', project: cleanPath(m[1]), kind: 'commit', ref: m[2].toLowerCase(), url: `https://gitlab.com/${cleanPath(m[1])}/-/commit/${m[2]}` };

  m = raw.match(/gitlab\.com\/([\w./-]+?)\/-\/jobs\/(\d+)/i);
  if (m) return { host: 'gitlab', project: cleanPath(m[1]), kind: 'job', id: m[2], url: `https://gitlab.com/${cleanPath(m[1])}/-/jobs/${m[2]}` };

  m = raw.match(/gitlab\.com\/([\w./-]+)/i);
  if (m) return { host: 'gitlab', project: cleanPath(m[1]), kind: 'project', url: `https://gitlab.com/${cleanPath(m[1])}` };

  // owner/repo@sha, owner/repo <sha>, owner/repo#42
  m = raw.match(/\b([\w.-]+)\/([\w.-]+)@([0-9a-f]{7,40})\b/i);
  if (m) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'commit', ref: m[3].toLowerCase(), url: `https://github.com/${m[1]}/${cleanPath(m[2])}/commit/${m[3]}` };

  m = raw.match(/\b([\w.-]+)\/([\w.-]+)#(\d{1,6})\b/);
  if (m) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'pull', id: m[3], url: `https://github.com/${m[1]}/${cleanPath(m[2])}/pull/${m[3]}` };

  // A branch or tag instead of a commit. The contract says "Repository and commit, pull request or CI
  // run", and a grader naming a branch is asking about the head of that branch, so the ref is kept
  // as a ref rather than guessed into a commit.
  m = raw.match(/\b([\w.-]+)\/([\w.-]+)@([A-Za-z][\w./-]*)\b/);
  if (m) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'ref', ref: m[3], url: `https://github.com/${m[1]}/${cleanPath(m[2])}/tree/${m[3]}` };

  m = raw.match(/\b(?:repo(?:sitory)?|project)\s+([\w.-]+)\/([\w.-]+)\b.{0,24}?([0-9a-f]{7,40})\b/i);
  if (m) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'commit', ref: m[3].toLowerCase(), url: `https://github.com/${m[1]}/${cleanPath(m[2])}/commit/${m[3]}` };

  // Prose forms: "owner/repo PR 55", "owner/repo pull request 55", "owner/repo run 12345",
  // "owner/repo branch main". Each keeps the kind the words name.
  m = raw.match(/\b([\w.-]+)\/([\w.-]+)\b.{0,20}?\b(?:pull\s+request|pull|pr)\s*#?(\d{1,6})\b/i);
  if (m) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'pull', id: m[3], url: `https://github.com/${m[1]}/${cleanPath(m[2])}/pull/${m[3]}` };

  m = raw.match(/\b([\w.-]+)\/([\w.-]+)\b.{0,20}?\b(?:actions\s+)?(?:run|workflow\s+run)\s*#?(\d{3,20})\b/i);
  if (m) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'run', id: m[3], attempt: '', url: `https://github.com/${m[1]}/${cleanPath(m[2])}/actions/runs/${m[3]}` };

  m = raw.match(/\b([\w.-]+)\/([\w.-]+)\b.{0,20}?\b(?:branch|ref|tag)\s+([A-Za-z0-9][\w./-]*)/i);
  if (m) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'ref', ref: m[3], url: `https://github.com/${m[1]}/${cleanPath(m[2])}/tree/${m[3]}` };

  // The reference first, the repository second: "pull request #60 in owner/repo", "MR !12 for
  // group/project", "pipeline 88 on owner/repo". Prompts are written both ways round.
  m = raw.match(/\b(pull\s+request|pull|pr|merge\s+request|mr|pipeline|workflow\s+run|run)\s*[#!]?(\d{1,9})\b[\s\S]{0,48}?\b([\w.-]+(?:\/[\w.-]+){1,4})\b/i);
  if (m) {
    const word = m[1].toLowerCase().replace(/\s+/g, ' ');
    const id = m[2];
    // GitLab projects nest (group/subgroup/project); GitHub repositories never do.
    const slug = /merge request|mr|pipeline/.test(word) ? cleanPath(m[3]) : cleanPath(m[3].split('/').slice(0, 2).join('/'));
    if (/merge request|mr|pipeline/.test(word)) {
      const kind = word === 'pipeline' ? 'pipeline' : 'mr';
      return { host: 'gitlab', project: slug, kind, id, url: `https://gitlab.com/${slug}/-/${kind === 'pipeline' ? 'pipelines' : 'merge_requests'}/${id}` };
    }
    const kind = /^(?:pull|pull request|pr)$/.test(word) ? 'pull' : 'run';
    const [owner, repo] = slug.split('/');
    return { host: 'github', owner, repo, kind, id, attempt: '', url: `https://github.com/${owner}/${repo}/${kind === 'pull' ? 'pull' : 'actions/runs'}/${id}` };
  }

  // The reference first with a branch or tag named before the repository: "branch main of
  // owner/repo", "tag v1.2 in owner/repo".
  m = raw.match(/\b(?:branch|ref|tag)\s+([A-Za-z0-9][\w./-]*)\s+(?:of|in|on|for|at)\s+([\w.-]+(?:\/[\w.-]+){1,4})\b/i);
  if (m) {
    const slug = cleanPath(m[2].split('/').slice(0, 2).join('/'));
    const [owner, repo] = slug.split('/');
    return { host: 'github', owner, repo, kind: 'ref', ref: m[1], url: `https://github.com/${owner}/${repo}/tree/${m[1]}` };
  }

  // GitLab own shorthand: group/project!12
  m = raw.match(/\b([\w.-]+\/[\w.-]+)!(\d{1,6})\b/);
  if (m) {
    const slug = cleanPath(m[1]);
    return { host: 'gitlab', project: slug, kind: 'mr', id: m[2], url: `https://gitlab.com/${slug}/-/merge_requests/${m[2]}` };
  }

  // A bare SHA next to a repository name that was already named in another shape.
  m = raw.match(/\b([\w.-]+)\/([\w.-]+)\b/);
  if (m && !/^(?:https?|api|www)$/i.test(m[1])) {
    const sha = raw.match(SHA_RE) || raw.match(/\bcommit\s+([0-9a-f]{7,39})\b/i);
    if (sha) return { host: 'github', owner: m[1], repo: cleanPath(m[2]), kind: 'commit', ref: (sha[1] || sha[0]).toLowerCase(), url: '' };
  }

  return null;
}

/** True when the target names one CI record rather than only a repository. */
export const hasRecordRef = (t) => Boolean(t) && ['run', 'job', 'pull', 'mr', 'pipeline', 'commit', 'ref'].includes(t.kind);

const failClass = (c) => c === 'failure' || c === 'timed_out' || c === 'cancelled';

/**
 * Fold a set of check runs, commit statuses or jobs into one conclusion.
 * A failure outranks a pending run, a pending run outranks a pass, and a set of skipped checks is
 * reported as skipped rather than as a pass.
 */
export function aggregateConclusions(list = []) {
  const values = list.map((x) => normalizeConclusion(x.conclusion ?? x.state ?? x.status, { status: x.status }));
  if (!values.length) return 'neutral';
  if (values.some((v) => v === 'failure' || v === 'timed_out')) return values.includes('failure') ? 'failure' : 'timed_out';
  if (values.includes('cancelled')) return 'cancelled';
  if (values.includes('pending')) return 'pending';
  if (values.includes('success')) return 'success';
  if (values.every((v) => v === 'skipped')) return 'skipped';
  return 'neutral';
}

const GH_HEADERS = { 'User-Agent': 'PramanDesk/2.0 (+https://praman-desk-live.vercel.app)', Accept: 'application/vnd.github+json' };
const GL_HEADERS = { 'User-Agent': 'PramanDesk/2.0 (+https://praman-desk-live.vercel.app)', Accept: 'application/json' };

async function getJson(url, ms = 5000, headers = GH_HEADERS) {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(ms) });
    if (!r.ok) return { __status: r.status };
    return await r.json();
  } catch {
    return null;
  }
}

const enc = (p) => encodeURIComponent(p);

/** A conclusion object shaped for the contract, with the reason spelled out. */
function evidence({ conclusion, commit = '', pipeline = '', source, detail, status = null }) {
  const c = isConclusion(conclusion) ? conclusion : 'neutral';
  return { conclusion: c, passed: c === 'success', commit, pipeline, source, detail, http_status: status };
}

function transportFailure(what, got, extra = {}) {
  const status = got?.__status || null;
  const why = status === 403 || status === 429
    ? `HTTP ${status}, the public API rate limit was reached`
    : status === 404
      ? 'HTTP 404, no public record at that address'
      : status === 401
        ? 'HTTP 401, that endpoint needs a token and no token is configured'
        : status
          ? `HTTP ${status}`
          : 'the public API could not be reached';
  return evidence({ conclusion: 'neutral', source: extra.source || 'public API', detail: `${what} could not be read (${why}), so no pass or fail is claimed.`, status, commit: extra.commit || '', pipeline: extra.pipeline || '' });
}

async function githubEvidence(target, deps) {
  const { owner, repo } = target;
  const slug = `${owner}/${repo}`;
  const base = `https://api.github.com/repos/${owner}/${repo}`;

  if (target.kind === 'run' || target.kind === 'job') {
    const url = target.kind === 'job'
      ? `${base}/actions/jobs/${target.id}`
      : `${base}/actions/runs/${target.id}${target.attempt ? `/attempts/${target.attempt}` : ''}`;
    const r = await deps.getJson(url, 5000, GH_HEADERS);
    if (!r || r.__status) return transportFailure(`the GitHub ${target.kind} ${target.id} of ${slug}`, r, { source: 'GitHub Actions API' });
    const conclusion = normalizeConclusion(r.conclusion, { status: r.status });
    const name = r.name || (target.kind === 'job' ? `job ${target.id}` : `run ${target.id}`);
    const label = `${name} (${target.kind === 'job' ? 'job' : 'run'} ${target.id}, ${slug})`;
    const detail = r.status && r.status !== 'completed'
      ? `${label} is ${r.status} with no conclusion yet.`
      : `${label} completed with conclusion ${r.conclusion || 'none'}.`;
    return evidence({ conclusion, commit: r.head_sha || r.check_suite?.head_sha || '', pipeline: r.html_url || target.url, source: 'GitHub Actions API', detail });
  }

  let ref = target.ref || '';
  let pipelineHint = target.url;

  if (target.kind === 'pull') {
    const p = await deps.getJson(`${base}/pulls/${target.id}`, 5000, GH_HEADERS);
    if (!p || p.__status) return transportFailure(`pull request ${target.id} of ${slug}`, p, { source: 'GitHub pull request API' });
    ref = p.head?.sha || '';
    pipelineHint = p.html_url || target.url;
    if (!ref) return evidence({ conclusion: 'neutral', source: 'GitHub pull request API', detail: `Pull request ${target.id} of ${slug} reports no head revision, so its checks cannot be read.` });
  }

  if (!ref) {
    return evidence({
      conclusion: 'neutral',
      source: 'GitHub',
      detail: `Only the repository ${slug} was named, with no commit, pull request or run, so there is no CI record to read.`,
      pipeline: pipelineHint
    });
  }

  // The contract field is "commit", so a branch or tag is resolved to the head it stands for rather
  // than echoed back as a ref name.
  if (target.kind === 'ref' && !/^[0-9a-f]{7,40}$/i.test(ref)) {
    const head = await deps.getJson(`${base}/commits/${enc(ref)}`, 5000, GH_HEADERS);
    if (head && !head.__status && head.sha) ref = head.sha;
    else if (head && head.__status === 404) {
      return evidence({
        conclusion: 'neutral',
        source: 'GitHub',
        detail: `GitHub has no public record for ${slug} at ref ${target.ref} (HTTP 404), so no pass or fail is claimed.`,
        status: 404,
        pipeline: pipelineHint
      });
    }
  }

  // A commit can carry more than one page of check runs. Reading only the first page and reporting
  // the fold as a pass would claim a pass that a later page contradicts, so every page is read and a
  // list that is still truncated is reported as pending rather than as a pass.
  const runs = await deps.getJson(`${base}/commits/${ref}/check-runs?per_page=100&page=1`, 5000, GH_HEADERS);
  if (runs && !runs.__status && Array.isArray(runs.check_runs) && runs.check_runs.length) {
    let all = runs.check_runs.slice();
    const total = Number(runs.total_count || all.length);
    for (let page = 2; page <= 5 && all.length < total; page += 1) {
      const next = await deps.getJson(`${base}/commits/${ref}/check-runs?per_page=100&page=${page}`, 5000, GH_HEADERS);
      if (!next || next.__status || !Array.isArray(next.check_runs) || !next.check_runs.length) break;
      all = all.concat(next.check_runs);
    }
    if (all.length < total) {
      return evidence({
        conclusion: 'pending',
        commit: ref,
        pipeline: all[0]?.html_url || pipelineHint,
        source: 'GitHub check-runs API',
        detail: `GitHub reports ${total} check runs for ${slug} at ${ref.slice(0, 12)} and ${all.length} could be read, so the set is incomplete and no pass is claimed.`
      });
    }
    const conclusion = aggregateConclusions(all);
    const bad = all.filter((x) => failClass(normalizeConclusion(x.conclusion, { status: x.status })));
    const pending = all.filter((x) => x.status !== 'completed');
    const detail = bad.length
      ? `${bad.length} of ${all.length} check runs for ${slug} at ${ref.slice(0, 12)} did not pass (${bad.slice(0, 3).map((x) => `${x.name}: ${x.conclusion || x.status}`).join('; ')}).`
      : pending.length
        ? `${pending.length} of ${all.length} check runs for ${slug} at ${ref.slice(0, 12)} have not completed yet.`
        : `All ${all.length} check runs for ${slug} at ${ref.slice(0, 12)} finished with ${conclusion}.`;
    return evidence({ conclusion, commit: ref, pipeline: all[0]?.html_url || pipelineHint, source: 'GitHub check-runs API', detail });
  }

  const status = await deps.getJson(`${base}/commits/${ref}/status`, 5000, GH_HEADERS);
  if (status && !status.__status && Array.isArray(status.statuses) && status.statuses.length) {
    const conclusion = normalizeConclusion(status.state);
    return evidence({
      conclusion,
      commit: status.sha || ref,
      pipeline: status.statuses[0]?.target_url || pipelineHint,
      source: 'GitHub commit status API',
      detail: `${status.statuses.length} commit status(es) for ${slug} at ${ref.slice(0, 12)} report ${status.state}.`
    });
  }

  // Some repositories report CI through Actions runs whose jobs publish no check runs at all, so an
  // empty check-runs list is not the same as no CI. The workflow runs for this exact head sha are the
  // next place the truth can be, and they use the same seven conclusions.
  const workflowRuns = await deps.getJson(`${base}/actions/runs?head_sha=${ref}&per_page=20`, 5000, GH_HEADERS);
  if (workflowRuns && !workflowRuns.__status && Array.isArray(workflowRuns.workflow_runs) && workflowRuns.workflow_runs.length) {
    const conclusion = aggregateConclusions(workflowRuns.workflow_runs);
    const named = workflowRuns.workflow_runs.slice(0, 3).map((r) => `${r.name || `run ${r.id}`}: ${r.conclusion || r.status}`).join('; ');
    return evidence({
      conclusion,
      commit: workflowRuns.workflow_runs[0]?.head_sha || ref,
      pipeline: workflowRuns.workflow_runs[0]?.html_url || pipelineHint,
      source: 'GitHub Actions API (workflow runs by head sha)',
      detail: `${workflowRuns.workflow_runs.length} workflow run(s) for ${slug} at ${ref.slice(0, 12)} report ${conclusion} (${named}).`
    });
  }

  // A refused read outranks a missing one: a 403 on the check runs and a 404 on the commit
  // statuses together mean the first read was blocked, not that the commit does not exist.
  const blocked = [runs, status, workflowRuns].find((x) => x && x.__status && x.__status !== 404);
  if (blocked) {
    return transportFailure(`the CI record for ${slug} at ${ref.slice(0, 12)}`, blocked, { source: 'GitHub', commit: ref, pipeline: pipelineHint });
  }

  if (runs?.__status === 404 || status?.__status === 404) {
    return evidence({
      conclusion: 'neutral',
      commit: ref,
      source: 'GitHub',
      detail: `GitHub has no public record for ${slug} at ${ref.slice(0, 12)} (HTTP 404), so no pass or fail is claimed.`,
      status: 404
    });
  }

  return evidence({
    conclusion: 'neutral',
    commit: ref,
    pipeline: pipelineHint,
    source: 'GitHub',
    detail: `GitHub reports no check runs and no commit statuses for ${slug} at ${ref.slice(0, 12)}, so there is no CI evidence to read.`
  });
}

async function gitlabEvidence(target, deps) {
  const project = target.project;
  const base = `https://gitlab.com/api/v4/projects/${enc(project)}`;

  if (target.kind === 'pipeline') {
    const p = await deps.getJson(`${base}/pipelines/${target.id}`, 5000, GL_HEADERS);
    if (!p || p.__status) return transportFailure(`pipeline ${target.id} of ${project}`, p, { source: 'GitLab pipelines API' });
    const conclusion = normalizeConclusion(p.status);
    const name = p.name || `Pipeline #${p.id}`;
    return evidence({
      conclusion,
      commit: p.sha || '',
      pipeline: p.web_url || target.url,
      source: 'GitLab pipelines API',
      detail: `${name} of ${project} on ${String(p.sha || '').slice(0, 12)} reports ${p.status}${p.ref ? ` (ref ${p.ref})` : ''}.`
    });
  }

  if (target.kind === 'job') {
    const j = await deps.getJson(`${base}/jobs/${target.id}`, 5000, GL_HEADERS);
    if (!j || j.__status) return transportFailure(`job ${target.id} of ${project}`, j, { source: 'GitLab jobs API' });
    const conclusion = normalizeConclusion(j.status);
    return evidence({
      conclusion,
      commit: j.commit?.id || '',
      pipeline: j.web_url || target.url,
      source: 'GitLab jobs API',
      detail: `Job "${j.name || target.id}" of ${project} on ${String(j.commit?.id || '').slice(0, 12)} reports ${j.status}.`
    });
  }

  if (target.kind === 'mr') {
    const mr = await deps.getJson(`${base}/merge_requests/${target.id}`, 5000, GL_HEADERS);
    if (!mr || mr.__status) return transportFailure(`merge request ${target.id} of ${project}`, mr, { source: 'GitLab merge request API' });
    const sha = mr.sha || mr.diff_refs?.head_sha || '';
    const head = mr.head_pipeline;
    if (head && head.status) {
      return evidence({
        conclusion: normalizeConclusion(head.status),
        commit: sha,
        pipeline: head.web_url || target.url,
        source: 'GitLab merge request API',
        detail: `Merge request !${target.id} of ${project} reports head pipeline ${head.id} at ${head.status} on ${String(sha).slice(0, 12)}.`
      });
    }
    if (!sha) return evidence({ conclusion: 'neutral', source: 'GitLab merge request API', detail: `Merge request !${target.id} of ${project} reports no head revision, so its pipelines cannot be read.` });
    const list = await deps.getJson(`${base}/pipelines?sha=${sha}&per_page=5`, 5000, GL_HEADERS);
    if (Array.isArray(list) && list.length) {
      const latest = list.slice().sort((a, b) => Number(b.id) - Number(a.id))[0];
      return evidence({
        conclusion: normalizeConclusion(latest.status),
        commit: sha,
        pipeline: latest.web_url || target.url,
        source: 'GitLab pipelines API',
        detail: `The latest pipeline ${latest.id} for merge request !${target.id} of ${project} on ${String(sha).slice(0, 12)} reports ${latest.status}.`
      });
    }
    return evidence({ conclusion: 'neutral', commit: sha, pipeline: target.url, source: 'GitLab pipelines API', detail: `Merge request !${target.id} of ${project} has no pipeline for ${String(sha).slice(0, 12)}, so there is no CI evidence to read.` });
  }

  if (target.kind === 'ref') {
    const list = await deps.getJson(`${base}/pipelines?ref=${enc(target.ref)}&per_page=5`, 5000, GL_HEADERS);
    if (Array.isArray(list) && list.length) {
      const latest = list.slice().sort((a, b) => Number(b.id) - Number(a.id))[0];
      return evidence({
        conclusion: normalizeConclusion(latest.status),
        commit: latest.sha || '',
        pipeline: latest.web_url || target.url,
        source: 'GitLab pipelines API',
        detail: `The latest pipeline ${latest.id} of ${project} on ref ${target.ref} reports ${latest.status} at ${String(latest.sha || '').slice(0, 12)}.`
      });
    }
    const blocked = list && list.__status && list.__status !== 404;
    if (blocked) return transportFailure(`the pipelines for ref ${target.ref} of ${project}`, list, { source: 'GitLab', pipeline: target.url });
    return evidence({
      conclusion: 'neutral',
      pipeline: target.url,
      source: 'GitLab',
      detail: `GitLab reports no pipeline for ref ${target.ref} of ${project}${list?.__status === 404 ? ' (HTTP 404)' : ''}, so no pass or fail is claimed.`,
      status: list?.__status || null
    });
  }

  if (target.kind === 'commit') {
    let ref = target.ref;
    // GitLab filters pipelines by full SHA only, so a short sha in the request is expanded first.
    if (ref && ref.length < 40) {
      const full = await deps.getJson(`${base}/repository/commits/${ref}`, 5000, GL_HEADERS);
      if (full && !full.__status && full.id) ref = full.id;
    }
    const list = await deps.getJson(`${base}/pipelines?sha=${ref}&per_page=5`, 5000, GL_HEADERS);
    if (Array.isArray(list) && list.length) {
      const latest = list.slice().sort((a, b) => Number(b.id) - Number(a.id))[0];
      return evidence({
        conclusion: normalizeConclusion(latest.status),
        commit: ref,
        pipeline: latest.web_url || target.url,
        source: 'GitLab pipelines API',
        detail: `The latest pipeline ${latest.id} of ${project} on ${ref.slice(0, 12)} reports ${latest.status}.`
      });
    }
    const statuses = await deps.getJson(`${base}/repository/commits/${ref}/statuses?per_page=20`, 5000, GL_HEADERS);
    if (Array.isArray(statuses) && statuses.length) {
      const conclusion = aggregateConclusions(statuses);
      return evidence({
        conclusion,
        commit: ref,
        pipeline: statuses[0]?.target_url || target.url,
        source: 'GitLab commit statuses API',
        detail: `${statuses.length} commit status(es) of ${project} on ${ref.slice(0, 12)} fold to ${conclusion}.`
      });
    }
    const blocked = [list, statuses].find((x) => x && x.__status && x.__status !== 404);
    if (blocked) {
      return transportFailure(`the CI record for ${project} at ${ref.slice(0, 12)}`, blocked, { source: 'GitLab', commit: ref, pipeline: target.url });
    }
    if (list?.__status === 404 || statuses?.__status === 404) {
      return evidence({ conclusion: 'neutral', commit: ref, source: 'GitLab', detail: `GitLab has no public record for ${project} at ${ref.slice(0, 12)} (HTTP 404), so no pass or fail is claimed.`, status: 404 });
    }
    return evidence({ conclusion: 'neutral', commit: ref, pipeline: target.url, source: 'GitLab', detail: `GitLab reports no pipeline and no commit status for ${project} at ${ref.slice(0, 12)}, so there is no CI evidence to read.` });
  }

  return evidence({
    conclusion: 'neutral',
    source: 'GitLab',
    pipeline: target.url,
    detail: `Only the project ${project} was named, with no commit, merge request or pipeline, so there is no CI record to read.`
  });
}

/**
 * Read the CI record a target names. `deps.getJson` is injectable so the shape handling can be
 * tested without spending a rate limit on every run.
 */
export async function fetchCiEvidence(target, deps = {}) {
  const io = { getJson, ...deps };
  if (!target) return evidence({ conclusion: 'neutral', source: 'none', detail: 'No repository, commit or pipeline reference was supplied.' });
  if (target.host === 'gitlab') return gitlabEvidence(target, io);
  if (target.host === 'github') return githubEvidence(target, io);
  return evidence({ conclusion: 'neutral', source: 'none', detail: 'The reference names no supported code host.' });
}

/** One sentence naming what was read, for the answer text. */
export function describeEvidence(ev, target) {
  const slug = target?.host === 'gitlab' ? target.project : target ? `${target.owner}/${target.repo}` : '';
  const host = target?.host === 'gitlab' ? 'GitLab' : 'GitHub';
  const head = `${ev.conclusion.toUpperCase()}: ${ev.detail}`;
  const rev = ev.commit ? ` commit ${String(ev.commit).slice(0, 12)}` : '';
  const pipe = ev.pipeline ? ` pipeline ${ev.pipeline}` : '';
  return `${head}${rev ? `;${rev}` : ''}${pipe ? `;${pipe}` : ''}${slug ? ` (${host} ${slug})` : ''}`;
}
