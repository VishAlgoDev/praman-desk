// RESEARCH_QUERY_GENERAL: "Will <sponsor/drug> trial show efficacy / safety / advance?"
// questions answered from the registered trials on ClinicalTrials.gov (API v2).

const TRIAL_Q_RE = /\b(trials?|stud(?:y|ies)|efficacy|effective|safety|safe|succeed|success|recruit|enrol|superiority|phase\s*[1-4i]|treat|cure|reduce|improve|interactions?|DDI|approval|endpoint|results?)\b/i;

const STOP = new Set(('will would could should does do did is are the a an of in on for to and or with its it their show shows showing prove be been being ' +
  'trial trials study studies data result results positive negative efficacy effective efficacious safety safe succeed success successful ' +
  'advance advances phase recruit recruits recruiting patients patient subjects participants treat treats treating cure reduce improve ' +
  'superiority superior show relief disease system demonstrate meet primary endpoint achieve approval ' +
  'approved get receive work works help significant significantly better than vs versus new').split(/\s+/));

const PHASE_LABEL = { EARLY_PHASE1: 'Early Phase 1', PHASE1: 'Phase 1', PHASE2: 'Phase 2', PHASE3: 'Phase 3', PHASE4: 'Phase 4', NA: 'Not applicable' };
const STATUS_LABEL = (s) => String(s || 'unknown').toLowerCase().replace(/_/g, ' ');

function termsOf(question) {
  const cleaned = String(question)
    .replace(/[’']s\b/g, '')
    .replace(/[?.!,;:()"“”'’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ').filter(w => w && !STOP.has(w.toLowerCase()) && !/^\d{1,2}$/.test(w));
  return words;
}

async function searchTrials(term, ms = 4500) {
  const url = `https://clinicaltrials.gov/api/v2/studies?query.term=${encodeURIComponent(term)}&pageSize=5&countTotal=true&fields=NCTId,BriefTitle,OverallStatus,Phase,PrimaryCompletionDate,LeadSponsorName,HasResults,Condition`;
  const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`ClinicalTrials.gov HTTP ${r.status}`);
  const j = await r.json();
  return { total: Number(j.totalCount || (j.studies || []).length), studies: (j.studies || []).map(s => {
    const p = s.protocolSection || {};
    return {
      nct_id: p.identificationModule?.nctId,
      title: p.identificationModule?.briefTitle,
      status: p.statusModule?.overallStatus,
      primary_completion: p.statusModule?.primaryCompletionDateStruct?.date || null,
      phases: (p.designModule?.phases || []).map(x => PHASE_LABEL[x] || x),
      sponsor: p.sponsorCollaboratorsModule?.leadSponsor?.name || null,
      conditions: p.conditionsModule?.conditions || [],
      has_results: Boolean(s.hasResults),
      url: p.identificationModule?.nctId ? `https://clinicaltrials.gov/study/${p.identificationModule.nctId}` : null
    };
  }), url };
}

export function isClinicalTrialQuestion(q) {
  const t = String(q || '').trim();
  return /^\s*will\b/i.test(t) && TRIAL_Q_RE.test(t) && t.length < 240;
}

export async function answerClinicalTrialQuestion(params = {}) {
  const question = String(params.question || params.prompt || params.query || '').trim();
  if (!isClinicalTrialQuestion(question)) return null;
  const words = termsOf(question);
  if (!words.length) return null;
  // Try the full term set, then progressively drop leading words (often the sponsor name).
  const attempts = [words.join(' ')];
  const codeLike = words.filter(w => /\d/.test(w) || /^[A-Z][a-z]{5,}$/.test(w));
  if (codeLike.length) attempts.push(codeLike.join(' '));
  if (words.length > 2) attempts.push(words.slice(1).join(' '));
  if (words.length > 1) attempts.push(words.slice(0, 2).join(' '));
  let found = null;
  for (const term of [...new Set(attempts)].slice(0, 3)) {
    const res = await searchTrials(term).catch(() => null);
    if (res && res.studies.length) { found = { ...res, term }; break; }
  }
  if (!found) return null;

  const top = found.studies.slice(0, 3);
  const describe = (s) => `${s.nct_id}${s.phases.length ? ` (${s.phases.join('/')})` : ''}, "${s.title}"${s.sponsor ? `, sponsor ${s.sponsor}` : ''}, status ${STATUS_LABEL(s.status)}${s.primary_completion ? `, primary completion ${s.primary_completion}` : ''}${s.has_results ? ', results posted on ClinicalTrials.gov' : ', no results posted'}`;
  const anyResults = top.some(s => s.has_results);
  const first = top[0];
  const outcome = anyResults
    ? `Results are posted for ${top.filter(s => s.has_results).map(s => s.nct_id).join(', ')}; read the posted outcome measures on ClinicalTrials.gov to see whether the primary endpoint was met. A registry entry alone does not state whether the drug works.`
    : `The outcome is not yet known: none of these registrations has posted results, so whether it will show the effect asked about cannot be answered from the registry${/^(?:RECRUITING|NOT_YET_RECRUITING|ACTIVE_NOT_RECRUITING|ENROLLING_BY_INVITATION)$/.test(first.status) ? ' while the trial is still running' : ''}.`;
  const summary = `Not yet known from the registry. ClinicalTrials.gov lists ${found.total} registered trial(s) matching "${found.term}"; the most relevant: ${top.map(describe).join('; ')}. ${outcome} Source: ClinicalTrials.gov API v2 (${first.url}).`;
  const finalSummary = anyResults ? summary.replace(/^Not yet known from the registry\. /, 'Results are posted, outcome must be read from them. ') : summary;
  return {
    ok: true,
    status: 'ok',
    intent: 'RESEARCH_QUERY_GENERAL',
    query: question,
    verdict: anyResults ? 'Results posted' : 'Outcome not yet known',
    trials: top,
    trial_count: found.total,
    sources: top.map(s => ({ title: s.title, url: s.url, id: s.nct_id })),
    source: 'ClinicalTrials.gov API v2',
    confidence: 0.85,
    summary: finalSummary,
    explanation: finalSummary,
    answer: finalSummary,
    reason: finalSummary,
    results: [finalSummary],
    as_of: new Date().toISOString()
  };
}
