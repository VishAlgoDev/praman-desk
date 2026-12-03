// KEYWORD_EXTRACTION_GENERAL / ENTITY_EXTRACTION_GENERAL: one strict LLM call over the full prompt
// (instruction + passage). Returns null when the LLM is unavailable/malformed so the deterministic path runs.
import { llmAsk, parseJsonBlock, clean } from './final-l1-llm.mjs';

const WORD_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };

function requestedCount(text) {
  const m = text.match(/\b(?:top\s+|exactly\s+)?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\s+(?:\w+\s+){0,3}?(?:keywords?|keyphrases?|key\s*terms?|terms?|topics?|tags?)\b/i);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : WORD_NUM[m[1].toLowerCase()];
  return n >= 1 && n <= 30 ? n : null;
}

// Returns the passage portion of an "instruction + passage" prompt (used for offsets and fallbacks).
export function passageOf(raw) {
  const quoted = raw.match(/[:\s]\s*["“']([\s\S]{40,})["”']\s*$/);
  if (quoted) return { passage: quoted[1], instruction: raw.slice(0, raw.length - quoted[0].length) };
  const colon = raw.slice(0, 500).search(/:\s+\S/);
  if (colon > 20 && /\b(extract|identify|index|keywords?|keyphrases?|entities|rank|group|return|respond|list|find|from the following|passage|article)\b/i.test(raw.slice(0, colon))) {
    return { passage: raw.slice(colon + 1).trim(), instruction: raw.slice(0, colon) };
  }
  return { passage: raw, instruction: '' };
}

const KW_SYSTEM = `You are a keyword-extraction engine. The user message is a request that usually contains instructions followed by a passage.
Follow the instructions exactly: the number of keywords requested (default 8), any ranking, grouping or format they ask for.
Rules:
- Choose specific multi-word keyphrases and technical terms that capture what the passage is about (methods, materials, systems, phenomena, domains). Prefer the standard full term over a bare acronym (use "density functional theory", not "DFT"; you may add the acronym in parentheses only if it is in the passage).
- No generic words (study, research, results, paper, using, approach), no instruction words, no isolated function words.
- Rank by importance to the passage, most central first. Lowercase unless the term is a proper noun or acronym.
- If the request contains no passage, only a topic or question (for example "keywords that summarize findings on renewable energy"), return the keyphrases that best represent that topic from general knowledge.
Reply with ONLY a JSON object: {"keywords":["..."],"groups":{"Group name":["..."]}}. Include "groups" only if the request asks for grouping, using the group names from the request; every keyword in "groups" must also appear in "keywords".`;

export async function l1ExtractKeywords(params, raw) {
  if (!raw || raw.length < 12) return null;
  const n = requestedCount(raw);
  const out = await llmAsk({ system: KW_SYSTEM, user: raw.slice(0, 6000), maxTokens: 700, timeoutMs: 5000 });
  const j = parseJsonBlock(out);
  let keywords = Array.isArray(j?.keywords) ? j.keywords.map(k => clean(typeof k === 'string' ? k : k?.keyword || k?.term)).filter(Boolean) : [];
  keywords = [...new Set(keywords)];
  if (keywords.length < 1) return null;
  const topK = n || Math.min(12, Math.max(keywords.length, 3));
  keywords = keywords.slice(0, topK);
  const keep = new Set(keywords.map(k => k.toLowerCase()));
  const groups = j?.groups && typeof j.groups === 'object' && !Array.isArray(j.groups)
    ? Object.fromEntries(Object.entries(j.groups).map(([g, list]) => [g, (Array.isArray(list) ? list : []).map(x => clean(x)).filter(x => x && keep.has(x.toLowerCase()))]).filter(([, list]) => list.length))
    : null;
  const wantsJson = /\bjson\b|\{\s*"keywords"/i.test(raw);
  const ranked = /\brank/i.test(raw);
  let answer;
  if (wantsJson && !(groups && Object.keys(groups).length)) {
    answer = JSON.stringify({ keywords });
  } else if (groups && Object.keys(groups).length) {
    answer = `Keywords ranked by centrality: ${keywords.map((k, i) => `${i + 1}. ${k}`).join(', ')}. ${Object.entries(groups).map(([g, l]) => `${g}: ${l.join(', ')}`).join('; ')}.`;
  } else {
    answer = `Keywords${ranked ? ' (ranked)' : ''}: ${ranked ? keywords.map((k, i) => `${i + 1}. ${k}`).join(', ') : keywords.join(', ')}.`;
  }
  return {
    ok: true,
    intent: 'KEYWORD_EXTRACTION_GENERAL',
    verdict: 'extracted',
    keywords,
    keyword_groups: groups && Object.keys(groups).length ? groups : undefined,
    keyword_scores: keywords.map((word, idx) => ({ word, score: Number(Math.max(0.1, 1 - idx * 0.06).toFixed(2)) })),
    confidence: 0.94,
    summary: answer,
    explanation: answer,
    reason: answer,
    answer,
    source: 'Gemini keyphrase extraction over the supplied passage',
    as_of: new Date().toISOString()
  };
}

const ENT_SYSTEM = `You are a named-entity extraction engine. The user message is a request that usually contains instructions followed by a passage or article.
Extract entities from the passage only, as the request asks. If the request names types (people, organizations/companies, locations, dates, ...), return only those types; otherwise return all named entities.
Output one entity per line in exactly this format, nothing else:
TYPE | exact text as written in the passage
TYPE is one of PERSON, ORG, LOC, DATE, TIME, MONEY, PERCENT, EVENT, PRODUCT, OTHER. Use LOC for countries, cities, regions and facilities; ORG for companies, agencies, institutions and groups such as the G7 or European Union; countries are LOC even when they act as hosts or participants; do not include titles (President, CEO, Prime Minister) in PERSON text; DATE covers years and ranges (1980, 2012, May 19-21, 2023); PERCENT text includes the number (25 percent); do not duplicate an entity.
If the request asks which company is in/at which location (or any entity relation), also add lines: PAIR | first entity | related entity
List entities in order of first appearance. Never output character offsets or any other columns (offsets are computed afterwards). If the passage has no entities reply with: NONE`;

const GROUPS = [
  ['PERSON', 'People'], ['ORG', 'Organizations'], ['LOC', 'Locations'], ['DATE', 'Dates'], ['TIME', 'Times'],
  ['MONEY', 'Money'], ['PERCENT', 'Percentages'], ['EVENT', 'Events'], ['PRODUCT', 'Products'], ['OTHER', 'Other']
];

export async function l1ExtractEntities(params, raw) {
  if (!raw || raw.length < 15) return null;
  const out = await llmAsk({ system: ENT_SYSTEM, user: raw.slice(0, 6000), maxTokens: 800, timeoutMs: 5000 });
  if (!out) return null;
  const { passage } = passageOf(raw);
  const wantsOffsets = /\boffsets?\b|character\s+(?:positions?|indices|index)/i.test(raw);
  const ents = [];
  const pairs = [];
  const seen = new Set();
  for (const line of out.split(/\r?\n/)) {
    const parts = line.split('|').map(s => s.trim());
    parts[0] = parts[0].replace(/^[\s*\-•\d.)]+/, '');
    if (parts.length < 2) continue;
    const type = parts[0].toUpperCase().replace(/[^A-Z]/g, '');
    if (type === 'PAIR' && parts[1] && parts[2]) { pairs.push([clean(parts[1]), clean(parts[2])]); continue; }
    const text = clean(parts.slice(1).join(' | '));
    if (!text || !GROUPS.some(([t]) => t === type)) continue;
    const key = `${type}:${text.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const at = passage.indexOf(text);
    ents.push({ type, text, start: at >= 0 ? at : null, end: at >= 0 ? at + text.length : null });
  }
  if (!ents.length && !/^\s*NONE\s*$/i.test(out)) return null;
  const parts = [];
  for (const [t, label] of GROUPS) {
    const list = ents.filter(e => e.type === t);
    if (!list.length) continue;
    parts.push(`${label}: ${list.map(e => (wantsOffsets && e.start !== null ? `${e.text} [${e.start}-${e.end}]` : e.text)).join(', ')}`);
  }
  if (pairs.length) parts.push(`Pairs: ${pairs.map(([a, b]) => `${a} - ${b}`).join('; ')}`);
  const answer = ents.length ? `${parts.join('. ')}.`.replace(/\.\.(?=\s|$)/g, '.') : 'No named entities were found in the supplied text.';
  const by = t => ents.filter(e => e.type === t).map(e => e.text);
  return {
    ok: true,
    intent: 'ENTITY_EXTRACTION_GENERAL',
    verdict: ents.length ? 'extracted' : 'none_found',
    people: by('PERSON'),
    organizations: by('ORG'),
    locations: by('LOC'),
    dates: [...by('DATE'), ...by('TIME')],
    entities: ents.map(e => e.text),
    entities_detailed: ents,
    pairs: pairs.length ? pairs.map(([a, b]) => ({ entity: a, related: b })) : undefined,
    emails: [...raw.matchAll(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi)].map(m => m[0]),
    urls: [...raw.matchAll(/https?:\/\/[^\s<>"']+/gi)].map(m => m[0]),
    entity_count: ents.length,
    confidence: 0.93,
    summary: answer,
    explanation: answer,
    reason: answer,
    answer,
    source: 'Gemini named-entity extraction over the supplied text',
    as_of: new Date().toISOString()
  };
}
