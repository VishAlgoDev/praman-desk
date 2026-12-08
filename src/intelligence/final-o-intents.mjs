/**
 * Agent O: three judgment fixes that must never fabricate.
 *  - EVENT_OUTCOME_RESOLUTION_GENERAL: exact-title Polymarket "Up or Down" lookup, past sports fixtures
 *    (OpenLigaDB / ESPN via the game-result logic) with the stated condition evaluated.
 *  - CODE_PATCH_VERIFY_GENERAL: answer from CI evidence stated in the prompt, else public GitHub API.
 *  - CONTENT_VERIFICATION_GENERAL: SEC EDGAR accession lookup and survey-style claim fact-check.
 * Every function returns null when the prompt is not in its scope so the caller falls through.
 */
import { handleFinalD } from './final-d-intents.mjs';
import { llmAsk, parseKeyed, clean } from './final-l1-llm.mjs';

const UA = { 'User-Agent': 'PramanDesk/2.0 (+https://praman-desk-live.vercel.app)' };

function pack(intent, verdict, text, extra = {}) {
  return {
    ok: true,
    intent,
    verdict,
    confidence: 0.9,
    summary: text,
    explanation: text,
    reason: text,
    answer: text,
    as_of: new Date().toISOString(),
    ...extra
  };
}

async function getJson(url, ms = 3500, headers = UA) {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(ms) });
    if (!r.ok) return { __status: r.status };
    return await r.json();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// EVENT OUTCOME
// ---------------------------------------------------------------------------------------------
const EVENT = 'EVENT_OUTCOME_RESOLUTION_GENERAL';

export function normTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s*-\s*/g, '-')
    .replace(/[,.()]/g, ' ')
    .replace(/\bet\b/g, ' ')
    .replace(/\b(20\d\d)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractUpDownTitle(params) {
  const cands = [params.event, params.query, params.question, params.prompt].map(v => clean(v)).filter(Boolean);
  for (const c of cands) {
    if (!/up or down/i.test(c)) continue;
    const m = c.match(/[A-Za-z][A-Za-z0-9 ]{1,30}?\s+Up or Down\s*[-\u2010-\u2015\u2212]\s*[A-Za-z]+\.?\s+\d{1,2}(?:\s*,\s*\d{4})?(?:\s*,\s*\d{1,2}(?::\d{2})?\s*[AP]M(?:\s*[-\u2010-\u2015\u2212]\s*\d{1,2}(?::\d{2})?\s*[AP]M)?)?(?:\s*ET)?/i);
    if (m) return clean(m[0]);
  }
  return '';
}

async function resolveUpDown(params) {
  const title = extractUpDownTitle(params);
  if (!title) return null;
  const want = normTitle(title);
  const slug = title.toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const [search, bySlug] = await Promise.all([
    getJson(`https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(title)}`, 3500),
    getJson(`https://gamma-api.polymarket.com/events?slug=${encodeURIComponent(slug)}`, 3500)
  ]);
  const events = [...(Array.isArray(search?.events) ? search.events : []), ...(Array.isArray(bySlug) ? bySlug : [])];
  let hit = null;
  for (const ev of events) {
    if (normTitle(ev?.title) === want) {
      hit = (Array.isArray(ev.markets) ? ev.markets.find(m => normTitle(m?.question) === want) || ev.markets[0] : null);
      if (hit) { hit = { m: hit, ev }; break; }
    }
    for (const m of (Array.isArray(ev?.markets) ? ev.markets : [])) {
      if (normTitle(m?.question) === want) { hit = { m, ev }; break; }
    }
    if (hit) break;
  }
  if (!hit) {
    const text = `Unresolved: no settled Polymarket market with the exact title "${title}" (same date and time window) was found, so no Up or Down outcome is reported. Other markets with similar names cover different dates and were not used.`;
    return pack(EVENT, 'Unresolved', text, { resolved: false, outcome: 'UNRESOLVED', asked_title: title, source: 'Polymarket Gamma API (exact-title match required)', confidence: 0.7 });
  }
  const { m, ev } = hit;
  let outcomes = ['Up', 'Down'];
  let prices = [];
  try { outcomes = m.outcomes ? JSON.parse(m.outcomes) : outcomes; } catch {}
  try { prices = m.outcomePrices ? JSON.parse(m.outcomePrices) : []; } catch {}
  const idx = prices.findIndex(p => Number(p) >= 0.99);
  const closed = Boolean(m.closed || ev?.closed);
  const mTitle = clean(m.question || ev?.title);
  if (closed && idx >= 0) {
    const outcome = String(outcomes[idx]);
    const text = `${outcome}. The Polymarket market "${mTitle}" settled ${outcome}.`;
    return pack(EVENT, outcome, text, { resolved: true, outcome, market_question: mTitle, source: 'Polymarket Gamma API', source_url: ev?.slug ? `https://polymarket.com/event/${ev.slug}` : undefined, confidence: 0.95 });
  }
  const text = `Unresolved: the Polymarket market "${mTitle}" exists but has not settled to a final Up or Down outcome yet.`;
  return pack(EVENT, 'Unresolved', text, { resolved: false, outcome: 'UNRESOLVED', market_question: mTitle, source: 'Polymarket Gamma API', confidence: 0.75 });
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function parseDates(text) {
  const out = [];
  for (const m of text.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)) out.push(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])));
  for (const m of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+(20\d\d)\b/gi)) out.push(new Date(Date.UTC(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1])));
  for (const m of text.matchAll(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b/gi)) out.push(new Date(Date.UTC(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2])));
  return out.filter(d => !Number.isNaN(d.getTime()));
}

function condText(text) {
  // Keep only the condition clause when present, else the whole text.
  const m = text.match(/(?:does the condition hold|condition)\s*[:?-]?\s*([^?]*)\?/i);
  return m ? m[1] : text;
}

function teamIn(name, g) {
  const n = String(name || '').toLowerCase().trim();
  if (!n) return null;
  const sides = [['home', g.home_team, g.home_score, g.away_score, g.away_team], ['away', g.away_team, g.away_score, g.home_score, g.home_team]];
  for (const [, team, own, opp, other] of sides) {
    const t = String(team || '').toLowerCase();
    if (t && (t.includes(n) || n.includes(t) || t.split(/\s+/).pop() === n.split(/\s+/).pop())) return { team, own: Number(own), opp: Number(opp), other };
  }
  return null;
}

async function evaluateCondition(text, g, fixtureLabel) {
  const score = `${g.home_team} ${g.home_score}-${g.away_score} ${g.away_team}`;
  const where = [g.competition, g.date].filter(Boolean).join(', ');
  const base = `Final score: ${score}${where ? ` (${where})` : ''}.`;
  const spread = text.match(/([A-Z][\w.'\u00c0-\u024f -]*?)\s+([-+]\d+(?:\.\d+)?)\s*(?:points?|goals?)?\s*(?:cover|covered|spread|line|handicap)/);
  if (spread) {
    const side = teamIn(spread[1].trim(), g);
    const line = Number(spread[2]);
    if (side) {
      const adj = side.own - side.opp + line;
      const margin = side.own - side.opp;
      const covered = adj > 0;
      const push = adj === 0;
      const verdict = push ? 'Push' : covered ? 'Covered' : 'Did not cover';
      const mtxt = margin > 0 ? `won by ${margin}` : margin < 0 ? `lost by ${-margin}` : 'drew';
      const t = `${side.team} ${push ? 'pushed' : covered ? 'covered' : 'did not cover'} the ${spread[2]} spread. ${base} ${side.team} ${mtxt}, so the adjusted margin is ${adj > 0 ? '+' : ''}${adj}.`;
      return { verdict, text: t, holds: covered, extra: { spread_line: line, margin, covered } };
    }
  }
  const cond = condText(text);
  if (/\bdraw\b/i.test(cond)) {
    const holds = g.home_score === g.away_score;
    const t = `${holds ? 'The condition holds' : 'The condition does not hold'}: the match ${holds ? 'ended' : 'did not end'} in a full-time draw. ${base}`;
    return { verdict: holds ? 'Condition holds' : 'Condition does not hold', text: t, holds, extra: { condition_holds: holds } };
  }
  const winM = cond.match(/\b([A-Z][\w.'\u00c0-\u024f 0-9-]*?)\s+(?:to\s+)?(?:win|wins|won|beat|beats)\b/);
  if (winM) {
    const side = teamIn(winM[1].trim(), g);
    if (side) {
      const holds = side.own > side.opp;
      const t = `${holds ? 'The condition holds' : 'The condition does not hold'}: ${side.team} ${holds ? 'won' : 'did not win'}. ${base}`;
      return { verdict: holds ? 'Condition holds' : 'Condition does not hold', text: t, holds, extra: { condition_holds: holds } };
    }
  }
  const llm = await llmAsk({
    system: 'You judge whether a stated condition holds given a final sports score. Reply with exactly two lines. Line 1: HOLDS: YES or NO or UNKNOWN. Line 2: REASON: one sentence using only the score given.',
    user: `Question: ${text}\nFinal score (home first): ${score}. Regulation and final scores are the same unless stated.`,
    maxTokens: 120,
    timeoutMs: 3000
  });
  const k = parseKeyed(llm, ['HOLDS', 'REASON']);
  const h = String(k.HOLDS || '').toUpperCase();
  if (h.startsWith('YES') || h.startsWith('NO')) {
    const holds = h.startsWith('YES');
    return { verdict: holds ? 'Condition holds' : 'Condition does not hold', text: `${holds ? 'The condition holds' : 'The condition does not hold'}. ${clean(k.REASON)} ${base}`.trim(), holds, extra: { condition_holds: holds } };
  }
  const winner = g.home_score === g.away_score ? 'Draw' : `${g.home_score > g.away_score ? g.home_team : g.away_team} won`;
  return { verdict: winner, text: `${winner}. ${base}`, holds: null, extra: {} };
}

async function resolvePastFixture(params) {
  const text = clean([params.event, params.query, params.question, params.prompt].filter(Boolean).join(' '));
  if (!text) return null;
  const today = new Date();
  const olId = text.match(/OpenLigaDB\s+(?:(?:match|record|game|fixture|id)\s*)*#?(\d{3,9})/i);
  const dates = parseDates(text);
  const sportsHint = /\b(?:NHL|NBA|NFL|MLB|MLS|Bundesliga|Premier League|La Liga|Serie A|Ligue 1|Champions League|fixture|match|game|final score|spread|full-time|kickoff)\b/i.test(text);
  const pairHint = /\bvs\.?\s|\bv\s|\bhosting\b|\bagainst\b|\bversus\b/i.test(text);
  let g = null;
  let source = '';
  if (olId) {
    const j = await getJson(`https://api.openligadb.de/getmatchdata/${olId[1]}`, 3500);
    if (j && j.matchID && j.matchIsFinished) {
      const res = (j.matchResults || []).find(r => r.resultTypeID === 2) || (j.matchResults || []).slice(-1)[0];
      if (res) {
        g = { home_team: j.team1?.teamName, away_team: j.team2?.teamName, home_score: res.pointsTeam1, away_score: res.pointsTeam2, date: String(j.matchDateTimeUTC || j.matchDateTime || '').slice(0, 10), competition: j.leagueName };
        source = `OpenLigaDB match ${olId[1]}`;
      }
    }
  }
  const isPast = dates.length > 0 && dates.every(d => d.getTime() < Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  if (!g) {
    if (!(isPast && sportsHint && pairHint)) return null;
    let r = null;
    try { r = await handleFinalD('/api/miner/game-result', { query: text }); } catch {}
    if (!r || !r.finished || r.home_score == null || r.away_score == null) return null;
    g = { home_team: r.home_team, away_team: r.away_team, home_score: Number(r.home_score), away_score: Number(r.away_score), date: r.date, competition: r.competition };
    source = r.source || 'ESPN public scoreboard';
  }
  if (!Number.isFinite(Number(g.home_score)) || !Number.isFinite(Number(g.away_score))) return null;
  g.home_score = Number(g.home_score);
  g.away_score = Number(g.away_score);
  const ev = await evaluateCondition(text, g);
  return pack(EVENT, ev.verdict, ev.text, {
    resolved: true,
    outcome: ev.verdict,
    final_score: `${g.home_score}-${g.away_score}`,
    home_team: g.home_team,
    away_team: g.away_team,
    home_score: g.home_score,
    away_score: g.away_score,
    date: g.date,
    competition: g.competition,
    source,
    ...ev.extra,
    confidence: 0.94
  });
}

export async function oEventOutcome(params = {}) {
  const ud = await resolveUpDown(params);
  if (ud) return ud;
  return resolvePastFixture(params);
}

// ---------------------------------------------------------------------------------------------
// CODE PATCH (CI evidence)
// ---------------------------------------------------------------------------------------------
const PATCH = 'CODE_PATCH_VERIFY_GENERAL';
const GH_CACHE = new Map();

async function ghGet(path) {
  if (GH_CACHE.has(path)) return GH_CACHE.get(path);
  const headers = { ...UA, Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const v = await getJson(`https://api.github.com${path}`, 4000, headers);
  if (v && !v.__status) GH_CACHE.set(path, v);
  return v;
}

function patchResult(verdict, text, extra = {}) {
  const passed = verdict === 'Passed';
  const conclusion = passed ? 'success' : verdict === 'Failed' ? 'failure' : 'neutral';
  return pack(PATCH, verdict, text, { found: true, valid: passed, passed, conclusion, status: passed ? 'valid' : verdict === 'Failed' ? 'invalid' : 'unverified', ...extra });
}

function statedEvidence(text) {
  const noConclusion = /\bno\s+conclusion\b|\b(?:still|currently)\s+(?:queued|pending|in[_ ]progress|running|waiting)\b|\b(?:is|are)\s+(?:queued|pending|in[_ ]progress|running)\b/i.test(text) && !/conclusion\s*(?:of|is|:)?\s*(?:success|failure)/i.test(text);
  if (noConclusion) return { kind: 'pending', detail: /queued/i.test(text) ? 'queued' : 'pending' };
  const failedCount = text.match(/\b(\d+)\s+(?:jobs?\s+)?(?:failed|failing|failures?)\b/i);
  if (failedCount && Number(failedCount[1]) > 0) return { kind: 'failure', detail: `${failedCount[1]} failed` };
  const concl = text.match(/conclusion\s*(?:of|is|:|=)?\s*["']?(success|failure|failed|cancelled|canceled|timed_out|neutral|skipped|action_required|startup_failure)\b/i);
  if (concl) {
    const c = concl[1].toLowerCase();
    const ok = c === 'success';
    const check = text.match(/([A-Z][\w .-]*\([\w .-]+\))\s+(?:completed|finished|concluded)/);
    return { kind: ok ? 'success' : (c === 'neutral' || c === 'skipped' ? 'neutral' : 'failure'), detail: `conclusion ${c}`, check: check ? check[1].trim() : '' };
  }
  const pipe = text.match(/\b(?:pipeline|check\s*run|check|job|build|workflow)\s*(?:#?\d+)?\s*(?:status\s*)?[:=-]?\s*(success(?:ful)?|passed|green|failed|failure|errored|cancel+ed)\b/i);
  if (pipe) {
    const w = pipe[1].toLowerCase();
    const ok = /^(success|passed|green)/.test(w);
    const jobs = text.match(/(\d+)\s+jobs?,\s*(\d+)\s+success(?:ful)?(?:,\s*(\d+)\s+manual)?/i);
    return { kind: ok ? 'success' : 'failure', detail: pipe[0].trim(), jobs: jobs ? { total: +jobs[1], success: +jobs[2], manual: jobs[3] ? +jobs[3] : 0 } : null };
  }
  return null;
}

function parseRepo(text) {
  let m = text.match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?=[\/\s,.:;)]|$)/i);
  if (m) return { owner: m[1], repo: m[2].replace(/\.git$/, '') };
  m = text.match(/\b([\w.-]+)\/([\w.-]+)@[0-9a-f]{7,40}\b/i);
  if (m) return { owner: m[1], repo: m[2] };
  m = text.match(/\bfrom\s+([\w.-]+)\/([\w.-]+)\s*\(/i);
  if (m) return { owner: m[1], repo: m[2] };
  m = text.match(/\b(?:in|repo(?:sitory)?|of)\s+([\w.-]+)\/([\w.-]+)\b/i);
  if (m && !/^(?:and|or|the)$/i.test(m[1])) return { owner: m[1], repo: m[2] };
  return null;
}

export async function oCodePatch(params = {}) {
  const text = clean([params.patch, params.query, params.question, params.prompt, params.code, params.text].filter(Boolean).join(' ')).replace(/\\n/g, ' ');
  if (!text) return null;
  if (/diff --git|^@@ |\s@@\s*-\d+/m.test(text)) return null; // real diff supplied: existing static path
  const ev = statedEvidence(text);
  if (ev) {
    if (ev.kind === 'pending') {
      return patchResult('Not verified (pending)', `Not verified: the check run is still ${ev.detail} and has no conclusion yet, so the patch cannot be called verified until it completes.`, { confidence: 0.92 });
    }
    if (ev.kind === 'success') {
      const manual = ev.jobs && ev.jobs.manual ? ` Of ${ev.jobs.total} jobs, ${ev.jobs.success} succeeded and ${ev.jobs.manual} are manual (not run), which are not failures.` : '';
      const scope = ev.check ? ` This covers only the "${ev.check}" check, not the whole pipeline.` : '';
      return patchResult('Passed', `Passed: the stated CI evidence reports success (${ev.detail}).${manual}${scope}`, { confidence: 0.93 });
    }
    if (ev.kind === 'failure') {
      return patchResult('Failed', `Failed: the stated CI evidence reports a failure (${ev.detail}), so the patch is not verified.`, { confidence: 0.93 });
    }
    return patchResult('Not verified', `Not verified: the stated CI evidence (${ev.detail}) is neutral or skipped, which is not a pass.`, { confidence: 0.85 });
  }
  const repo = parseRepo(text);
  const runId = (text.match(/\bRun\s*ID\s*[:#]?\s*(\d{6,})/i) || text.match(/actions\/runs\/(\d+)/i) || [])[1];
  const shaM = text.match(/\b([0-9a-f]{40})\b/i) || (repo ? text.match(new RegExp(`${repo.owner}/${repo.repo}\\s*@?\\s*([0-9a-f]{7,40})\\b`, 'i')) : null);
  const sha = shaM ? shaM[1].toLowerCase() : '';
  if (!repo || (!runId && !sha)) return null;
  const base = `/repos/${repo.owner}/${repo.repo}`;
  const slug = `${repo.owner}/${repo.repo}`;
  const couldNot = (why) => patchResult('Not verified', `Not verified: CI evidence for ${slug}${sha ? ` at ${sha.slice(0, 12)}` : ''}${runId ? ` (run ${runId})` : ''} could not be fetched (${why}), so no pass or fail is claimed.`, { found: false, confidence: 0.5 });
  if (runId) {
    const r = await ghGet(`${base}/actions/runs/${runId}`);
    if (r && !r.__status && r.id) {
      const verdict = r.status !== 'completed' ? 'Not verified (pending)' : r.conclusion === 'success' ? 'Passed' : (r.conclusion === 'failure' || r.conclusion === 'timed_out' || r.conclusion === 'cancelled' || r.conclusion === 'startup_failure') ? 'Failed' : 'Not verified';
      const rev = r.head_sha || sha;
      const mismatch = sha && r.head_sha && !r.head_sha.startsWith(sha.slice(0, 7)) ? ` Note: the run's revision ${r.head_sha.slice(0, 12)} differs from the revision named in the request.` : '';
      const t = r.status !== 'completed'
        ? `Not verified: run ${runId} (${r.name}) of ${slug} is ${r.status} with no conclusion yet.`
        : `${verdict}: GitHub Actions run ${runId} ("${r.name}", run #${r.run_number}) of ${slug} on revision ${String(rev).slice(0, 12)} completed with conclusion ${r.conclusion}.${mismatch}`;
      return patchResult(verdict, t, { conclusion: r.conclusion || 'neutral', run_id: runId, workflow: r.name, tested_revision: rev, run_url: r.html_url, source: 'GitHub Actions API', confidence: 0.95 });
    }
    if (r && r.__status === 403) return couldNot('GitHub API rate limit reached, HTTP 403');
    if (!sha) return couldNot(r?.__status ? `HTTP ${r.__status}` : 'GitHub API unreachable');
  }
  const c = await ghGet(`${base}/commits/${sha}/check-runs?per_page=100`);
  if (c && !c.__status && Array.isArray(c.check_runs)) {
    const runs = c.check_runs;
    if (!runs.length) return patchResult('Not verified', `Not verified: GitHub reports no check runs for ${slug} at ${sha.slice(0, 12)}, so there is no CI evidence to confirm the patch.`, { source: 'GitHub check-runs API', tested_revision: sha, confidence: 0.8 });
    const named = text.match(/([A-Z][\w .-]*\([\w .-]+\))/);
    const pick = named ? runs.filter(x => x.name.toLowerCase() === named[1].toLowerCase()) : [];
    const scope = pick.length ? pick : runs;
    const bad = scope.filter(x => x.status === 'completed' && ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure'].includes(x.conclusion));
    const pending = scope.filter(x => x.status !== 'completed');
    const okc = scope.filter(x => x.status === 'completed' && ['success', 'neutral', 'skipped'].includes(x.conclusion));
    const verdict = bad.length ? 'Failed' : pending.length ? 'Not verified (pending)' : 'Passed';
    const t = bad.length
      ? `Failed: ${bad.length} of ${scope.length} check runs for ${slug} at ${sha.slice(0, 12)} did not succeed (${bad.slice(0, 3).map(x => `${x.name}: ${x.conclusion}`).join('; ')}).`
      : pending.length
        ? `Not verified: ${pending.length} of ${scope.length} check runs for ${slug} at ${sha.slice(0, 12)} have not completed yet.`
        : `Passed: all ${okc.length} ${pick.length ? `"${named[1]}" ` : ''}check run(s) for ${slug} at ${sha.slice(0, 12)} completed with success, neutral or skipped conclusions.`;
    return patchResult(verdict, t, { tested_revision: sha, check_runs: scope.length, source: 'GitHub check-runs API', confidence: 0.93 });
  }
  if (c && c.__status === 403) return couldNot('GitHub API rate limit reached, HTTP 403');
  return couldNot(c?.__status ? `HTTP ${c.__status}` : 'GitHub API unreachable');
}

// ---------------------------------------------------------------------------------------------
// CONTENT VERIFICATION (SEC accession, survey claims)
// ---------------------------------------------------------------------------------------------
const CONTENT = 'CONTENT_VERIFICATION_GENERAL';
const SEC_UA = { 'User-Agent': 'Praman Desk Miner support@praman-desk-live.vercel.app', Accept: 'application/json' };

function stated(text) {
  const iso = text.match(/\b(20\d\d-\d\d-\d\d)\b/);
  if (iso) return iso[1];
  const d = parseDates(text)[0] || (() => {
    const m = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b/i);
    return m ? new Date(Date.UTC(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2])) : null;
  })();
  return d ? d.toISOString().slice(0, 10) : '';
}

async function secLookup(acc) {
  const cik = String(Number(acc.slice(0, 10)));
  const padded = acc.slice(0, 10);
  const j = await getJson(`https://data.sec.gov/submissions/CIK${padded}.json`, 4500, SEC_UA);
  if (!j || j.__status) return { error: j?.__status ? `HTTP ${j.__status}` : 'unreachable', cik };
  const files = [j.filings?.recent, ...[]].filter(Boolean);
  const scan = f => {
    const i = (f.accessionNumber || []).indexOf(acc);
    if (i < 0) return null;
    return { form: f.form[i], filingDate: f.filingDate[i], reportDate: f.reportDate?.[i], doc: f.primaryDocument?.[i], desc: f.primaryDocDescription?.[i] };
  };
  let rec = scan(files[0] || {});
  if (!rec && Array.isArray(j.filings?.files)) {
    const yy = Number(acc.slice(11, 13));
    for (const f of j.filings.files.slice(0, 4)) {
      const to = Number(String(f.filingTo || '').slice(2, 4));
      const from = Number(String(f.filingFrom || '').slice(2, 4));
      if (yy && from && to && (yy < from || yy > to)) continue;
      const older = await getJson(`https://data.sec.gov/submissions/${f.name}`, 3500, SEC_UA);
      if (older && !older.__status) { rec = scan(older); if (rec) break; }
    }
  }
  return { name: j.name, cik, rec };
}

export async function oContentVerify(params = {}, deps = {}) {
  const text = clean([params.content, params.query, params.question, params.prompt, params.text].filter(Boolean).join(' '));
  if (!text) return null;
  const acc = (text.match(/\b(\d{10}-\d{2}-\d{6})\b/) || [])[1];
  if (acc) {
    const info = await secLookup(acc);
    if (info.error) {
      return pack(CONTENT, 'Not verified', `Not verified: SEC EDGAR could not be queried for accession ${acc} (${info.error}), so its authenticity is not confirmed.`, { verified: false, accession: acc, source: 'SEC EDGAR', confidence: 0.4 });
    }
    if (!info.rec) {
      return pack(CONTENT, 'Not found', `Not found: accession ${acc} does not appear in the EDGAR filing index for ${info.name || `CIK ${info.cik}`}, so it cannot be confirmed as an official filing.`, { verified: false, accession: acc, cik: info.cik, source: 'SEC EDGAR submissions API', confidence: 0.85 });
    }
    const { rec } = info;
    const wantDate = stated(text);
    const wantForm = (text.match(/\b(10-K|10-Q|8-K|20-F|40-F|S-1|DEF 14A|424B\d|6-K)\b/i) || [])[1];
    const issues = [];
    if (wantDate && wantDate !== rec.filingDate) issues.push(`the stated filing date ${wantDate} does not match the EDGAR filing date ${rec.filingDate}`);
    if (wantForm && wantForm.toUpperCase() !== String(rec.form).toUpperCase()) issues.push(`the stated form ${wantForm.toUpperCase()} does not match the EDGAR form type ${rec.form}`);
    const filerM = text.match(/\bfrom\s+([A-Z][\w&'-]+)/);
    if (filerM && !String(info.name || '').toLowerCase().includes(filerM[1].toLowerCase())) issues.push(`the stated filer ${filerM[1]} does not match the EDGAR filer ${info.name}`);
    const url = `https://www.sec.gov/Archives/edgar/data/${info.cik}/${acc.replace(/-/g, '')}/`;
    const fact = `accession ${acc} exists on EDGAR as a ${rec.form} filed by ${info.name} (CIK ${info.cik}) on ${rec.filingDate}${rec.reportDate ? ` for the period ending ${rec.reportDate}` : ''}`;
    const tail = ' EDGAR is the authoritative record, but this check cannot confirm that a copy you hold is byte-identical without comparing it to the EDGAR document.';
    if (issues.length) {
      return pack(CONTENT, 'Mismatch', `Mismatch: ${fact}, but ${issues.join('; ')}.${tail}`, { verified: false, accession: acc, form: rec.form, filer: info.name, cik: info.cik, filing_date: rec.filingDate, stated_date: wantDate || null, source: 'SEC EDGAR submissions API', source_url: url, confidence: 0.92 });
    }
    return pack(CONTENT, 'Verified', `Verified: ${fact}.${tail}`, { verified: true, accession: acc, form: rec.form, filer: info.name, cik: info.cik, filing_date: rec.filingDate, source: 'SEC EDGAR submissions API', source_url: url, confidence: 0.93 });
  }
  // "I have a copy of X, is it the official unaltered record?" with no reference supplied: cannot be confirmed.
  if (/\b(?:I have|here is|attached is|my)\s+(?:a\s+)?cop(?:y|ies)\b/i.test(text) && /\b(?:official|unaltered|authentic|original|modified|tamper\w*)\b/i.test(text) && !/\b(?:https?:\/\/|sha-?256|md5|hash)\b/i.test(text)) {
    const subject = clean((text.match(/\bcop(?:y|ies)\s+of\s+(?:the\s+)?(.{5,120}?)(?:[.?]|\s+Can you|\s+Please|$)/i) || [])[1]);
    return pack(CONTENT, 'Cannot verify', `Cannot verify: whether your copy${subject ? ` of ${subject}` : ''} is the official, unaltered record cannot be determined from the request alone, because no copy text, hash, signature or issuer URL was supplied to compare against the company's released original. Send the document text (or its SHA-256) together with the issuer's official source to get a match or tamper result.`, { verified: false, found: false, source: 'Praman content integrity policy', confidence: 0.85 });
  }
  // Survey / study style claims: fact-check with the LLM, plain-label verdict.
  const looksSurvey = /\b(?:survey|poll|study|studies|research|report|statistic|data)\b/i.test(text) && /\b(?:show(?:ed|s|n)?|found|find|indicat\w*|conclude\w*|prove\w*|reveal\w*|claim\w*)\b/i.test(text);
  const hasDoc = /\b(?:I have a copy|attached|this (?:document|excerpt|press release)|minutes|sha-?256|md5|hash|digest|original\s*[:=])/i.test(text);
  if (looksSurvey && !hasDoc) {
    const llm = await llmAsk({
      system: 'You fact-check claims about survey or study findings using only well-established knowledge. Reply in exactly this format. Line 1: VERDICT: SUPPORTED or REFUTED or MIXED or UNVERIFIED. Line 2: REASON: one to two plain sentences naming the best-known study, survey or source and what it found. Do not invent studies; if unsure use UNVERIFIED.',
      user: text,
      maxTokens: 220,
      timeoutMs: 4000
    });
    const k = parseKeyed(llm, ['VERDICT', 'REASON']);
    const v = String(k.VERDICT || '').toUpperCase().match(/SUPPORTED|REFUTED|MIXED|UNVERIFIED/);
    if (v && k.REASON) {
      const label = { SUPPORTED: 'Supported', REFUTED: 'Refuted', MIXED: 'Mixed evidence', UNVERIFIED: 'Unverified' }[v[0]];
      return pack(CONTENT, label, `${label}: ${clean(k.REASON)}`, { verified: v[0] === 'SUPPORTED', claim_status: v[0].toLowerCase(), source: 'Gemini fact-check (no document supplied)', confidence: v[0] === 'UNVERIFIED' ? 0.5 : 0.8 });
    }
  }
  return null;
}
