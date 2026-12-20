// Deterministic comparison of two named things on one measurable dimension.
// The generic fact-check path abstains on comparatives because prose overlap
// cannot decide "taller than"; this reads the number out of each subject's own
// article and compares them.

const COMPARATIVES = {
  taller: 'elevation', higher: 'elevation', tallest: 'elevation', highest: 'elevation',
  shorter: 'elevation', lower: 'elevation', lowest: 'elevation'
};

const INVERSE = new Set(['shorter', 'lower', 'smallest', 'lowest', 'lighter', 'younger', 'smaller', 'slower']);

const PATTERN = /^(.+?)\s+(?:is|was|are|were)\s+(not\s+)?(taller|higher|shorter|lower|tallest|highest|lowest)\s+than\s+(.+?)[.?!]*$/i;

export function parseComparativeClaim(claim) {
  const m = PATTERN.exec(String(claim || '').trim());
  if (!m) return null;
  const comparative = m[3].toLowerCase();
  const dimension = COMPARATIVES[comparative];
  if (!dimension) return null;
  const subject = m[1].replace(/^(?:the|a|an)\s+/i, '').trim();
  const object = m[4].replace(/^(?:the|a|an)\s+/i, '').trim();
  if (!subject || !object) return null;
  return { subject, object, comparative, dimension, negated: Boolean(m[2]), inverse: INVERSE.has(comparative) };
}

const metresFrom = (value) => Number(String(value).replace(/,/g, ''));

export function extractElevationMeters(text) {
  const src = String(text || '').slice(0, 1600);
  const metres = [...src.matchAll(/(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(?:m|metres?|meters?)\b/gi)]
    .map((m) => metresFrom(m[1]))
    .filter((v) => v >= 100 && v <= 12000);
  if (metres.length) return metres[0];
  const feet = [...src.matchAll(/(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(?:ft|feet)\b/gi)]
    .map((m) => metresFrom(m[1]) * 0.3048)
    .filter((v) => v >= 100 && v <= 12000);
  return feet.length ? Number(feet[0].toFixed(1)) : null;
}

export function decideComparative(claim, left, right) {
  const parsed = typeof claim === 'string' ? parseComparativeClaim(claim) : claim;
  if (!parsed) return null;
  if (!left || !right || !Number.isFinite(left.value) || !Number.isFinite(right.value)) return null;
  const greater = left.value > right.value;
  const decided = parsed.inverse ? !greater : greater;
  const verdict = (parsed.negated ? !decided : decided) ? 'SUPPORTED' : 'REFUTED';
  const unit = 'm';
  const reason = `${left.name} ${left.value.toLocaleString('en-US')} ${unit} vs ${right.name} ${right.value.toLocaleString('en-US')} ${unit}: `
    + `${left.name} is ${greater ? 'higher' : 'lower'} by ${Math.abs(left.value - right.value).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${unit}.`;
  return {
    verdict,
    dimension: parsed.dimension,
    subject_value: left.value,
    object_value: right.value,
    summary: `${verdict === 'SUPPORTED' ? 'True' : 'False'}: ${reason}`
  };
}

const UA = 'praman-desk/1.0 (fact-check; contact: miner-6314)';

async function fetchIntro(name, fetchImpl, timeoutMs) {
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(name)}&gsrlimit=1&prop=extracts&exintro=1&explaintext=1&format=json`;
    const r = await fetchImpl(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    const j = await r.json();
    const page = Object.values(j?.query?.pages || {})[0];
    if (!page?.extract) return null;
    return { name, title: page.title, value: extractElevationMeters(page.extract) };
  } catch {
    return null;
  }
}

export async function checkComparativeClaim(claim, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs || 2500;
  const parsed = parseComparativeClaim(claim);
  if (!parsed) return null;
  const [left, right] = await Promise.all([
    fetchIntro(parsed.subject, fetchImpl, timeoutMs),
    fetchIntro(parsed.object, fetchImpl, timeoutMs)
  ]);
  const decided = decideComparative(parsed, left, right);
  if (!decided) return null;
  const wiki = (t) => `https://en.wikipedia.org/wiki/${encodeURIComponent(String(t).replace(/ /g, '_'))}`;
  return {
    ok: true,
    intent: 'FACT_CHECK_GENERAL',
    claim,
    verdict: decided.verdict,
    confidence: 0.9,
    method: 'comparative-elevation',
    dimension: decided.dimension,
    subject: { name: left.name, title: left.title, value_m: left.value },
    object: { name: right.name, title: right.title, value_m: right.value },
    evidence_title: left.title,
    summary: `${decided.summary} (Source: Wikipedia, "${left.title}" and "${right.title}".)`,
    explanation: decided.summary,
    reason: decided.summary,
    answer: decided.summary,
    source: `${wiki(left.title)} | ${wiki(right.title)}`,
    as_of: new Date().toISOString()
  };
}
