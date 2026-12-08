// FACT_CHECK_GENERAL: Wikipedia evidence + one strict LLM verdict. Returns null when the LLM is unavailable
// or malformed so the caller can fall back to the deterministic path (with the evidence already fetched).
import { llmAsk, parseKeyed, clean } from './final-l1-llm.mjs';

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)' };

export async function wikiEvidence(claim, ms = 1300) {
  const searchQuery = claim
    .replace(/[?.!,;:]+/g, ' ')
    .replace(/\b(?:is|are|was|were|did|does|do|true|false|fact\s*check|verify|whether|the|a|an|that|at|of|in|on|with|than|more|less|degrees?|celsius|fahrenheit|taller|higher|larger|bigger|smaller)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const caps = (claim.replace(/[?.!,;:]+/g, ' ').match(/\b[A-Z][a-zA-Z0-9-]+(?:\s+[A-Z0-9][a-zA-Z0-9-]*){0,2}\b/g) || [])
    .filter(p => p.length >= 2 && !/^(?:Is|Are|Was|Were|Did|Does|Do|The|Fact|Check|Verify|True|False|In|On|At|If|It)$/.test(p));
  const phrases = [...new Set([...caps.slice(0, 2), searchQuery || claim])].slice(0, 3);
  const results = await Promise.all(phrases.map(q =>
    fetch(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=2&prop=extracts&exintro=1&explaintext=1&format=json&origin=*`, {
      headers: UA,
      signal: AbortSignal.timeout(ms)
    }).then(r => (r.ok ? r.json() : null)).catch(() => null)
  ));
  const seen = new Set();
  const extracts = [];
  for (const rj of results) {
    for (const p of Object.values(rj?.query?.pages || {})) {
      if (p?.pageid && !seen.has(p.pageid) && clean(p.extract)) {
        seen.add(p.pageid);
        extracts.push({ title: p.title, extract: clean(p.extract) });
      }
    }
  }
  return extracts;
}

const SYSTEM = `You are a careful fact-checker. Decide whether the user's claim (or yes/no question, treated as a claim) is true.
Use the evidence excerpts only if they are relevant; they may come from unrelated articles, so ignore irrelevant ones and rely on well-established knowledge.
Rules:
- SUPPORTED only if every material part is correct, including numbers, dates, ordinals (ninth vs fifteenth), "first/only/most", causes and qualifiers.
- REFUTED if any material part is wrong. Say what is correct instead (the right number, date, name or reason).
- UNVERIFIED only if it is genuinely unknowable, too vague, or about events you cannot know.
- For a question such as "Did X do Y?", SUPPORTED means yes and REFUTED means no.
Reply in exactly this format, nothing else:
VERDICT: SUPPORTED|REFUTED|UNVERIFIED
REASON: one or two plain sentences that state the correct fact directly, with the key figure, name or date.
SOURCE: exact title of the excerpt you relied on (only if that article is about the claim's subject), or NONE`;

export async function factVerdict(claim, extracts) {
  const evidence = extracts.length
    ? extracts.slice(0, 4).map(e => `[${e.title}]: ${e.extract.slice(0, 600)}`).join('\n').slice(0, 2200)
    : 'No Wikipedia excerpt matched.';
  const raw = await llmAsk({ system: SYSTEM, user: `Claim: ${claim}\n\nEvidence excerpts:\n${evidence}`, maxTokens: 450, timeoutMs: 4700 });
  const k = parseKeyed(raw, ['VERDICT', 'REASON', 'SOURCE']);
  const verdict = clean(k.VERDICT).toUpperCase().match(/SUPPORTED|REFUTED|UNVERIFIED/)?.[0];
  const reason = clean(k.REASON);
  if (!verdict || reason.length < 8) return null;
  const srcTitle = clean(k.SOURCE).replace(/^\[|\]$/g, '');
  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const claimToks = new Set(norm(claim).split(/\W+/).filter(w => w.length >= 4));
  const matched = extracts.find(e => e.title.toLowerCase() === srcTitle.toLowerCase() && norm(e.title).split(/\W+/).some(w => w.length >= 4 && claimToks.has(w))) || null;
  return { verdict, reason, source_title: matched?.title || null };
}

export function buildFactAnswer(claim, verdict, reason, sourceTitle, topTitle) {
  const plainLabel = verdict === 'SUPPORTED' ? 'True' : verdict === 'REFUTED' ? 'False' : 'Unverified';
  const cite = sourceTitle ? ` (Source: Wikipedia, "${sourceTitle}".)` : '';
  const summary = `${plainLabel}: ${reason}${cite}`;
  const src = sourceTitle || topTitle;
  return {
    ok: true,
    intent: 'FACT_CHECK_GENERAL',
    claim,
    verdict,
    evidence_title: sourceTitle || topTitle || null,
    confidence: verdict === 'UNVERIFIED' ? 0.72 : 0.9,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    source: src ? `https://en.wikipedia.org/wiki/${encodeURIComponent(src.replace(/ /g, '_'))}` : 'Wikipedia Search + Gemini Verification',
    as_of: new Date().toISOString()
  };
}

// Claims with numbers/years/ordinals that the evidence never mentions cannot be called SUPPORTED by word overlap.
export function claimNumbersCovered(claim, evidenceText) {
  const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, fifteenth: 15, twentieth: 20 };
  const nums = (claim.match(/\b\d[\d,.]*\b/g) || []).map(n => n.replace(/[,.]+$/, ''));
  const ords = (claim.toLowerCase().match(/\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|fifteenth|twentieth)\b/g) || []);
  const ev = evidenceText.toLowerCase();
  return nums.every(n => ev.includes(n.toLowerCase())) && ords.every(o => ev.includes(o) || ev.includes(String(ORD[o])));
}
