/**
 * Agent L2: LLM-assisted judgment for text intents (sentiment, moderation second opinion,
 * extraction from prose, classification, AI-text second opinion, summarization).
 * Every function degrades to a deterministic answer when the LLM is unavailable or returns malformed output.
 */

const GEMINI_MODEL = 'gemini-flash-lite-latest';

function clean(v) {
  return String(v == null ? '' : v).trim();
}

/** One temperature-0 Gemini call. Returns { text, blocked } or null when no key / failure. */
export async function l2Llm(system, user, { maxTokens = 400, timeoutMs = 4300, json = false } = {}) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.LLM_API_KEY || '';
  if (!apiKey) return null;
  const deadline = Date.now() + timeoutMs;
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = deadline - Date.now();
    if (left < 900) break;
    // A hung request must not eat the whole budget: cap the first try so a retry still fits.
    const out = await l2LlmOnce(apiKey, system, user, { maxTokens, json, timeoutMs: attempt === 0 ? Math.min(left, Math.max(2200, Math.floor(left * 0.55))) : left });
    if (out) return out;
  }
  return null;
}

async function l2LlmOnce(apiKey, system, user, { maxTokens, json, timeoutMs }) {
  try {
    const generationConfig = { temperature: 0, maxOutputTokens: maxTokens, thinkingConfig: { thinkingLevel: 'minimal' } };
    if (json) generationConfig.responseMimeType = 'application/json';
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: String(user).slice(0, 9000) }] }],
        generationConfig
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) return null;
    const j = await res.json();
    const cand = j?.candidates?.[0];
    if (j?.promptFeedback?.blockReason || cand?.finishReason === 'SAFETY') return { text: '', blocked: true };
    const text = clean(cand?.content?.parts?.map((p) => p.text || '').join(''));
    return text ? { text, blocked: false } : null;
  } catch {
    return null;
  }
}

export function parseJsonLoose(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

function norm(s) {
  return String(s || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// SENTIMENT_ANALYSIS_GENERAL
// ---------------------------------------------------------------------------
const NEG_PHRASES = [
  'waste of money', 'waste of time', 'waste of space', 'what a waste', 'a waste', 'rip-off', 'rip off', 'ripoff', 'not worth', 'never again', "can't recommend", 'cannot recommend', 'would not recommend', "wouldn't recommend",
  'do not recommend', "don't recommend", 'let down', 'fed up', 'fall apart', 'fell apart', "doesn't work", 'does not work', "don't work", 'stopped working', 'shut down', 'laid off', 'charged with', 'pleaded guilty', 'money laundering',
  'went bankrupt', 'filed for bankruptcy', 'data breach', 'sued', 'lawsuit', 'recall', 'fraud', 'scam', 'worst ever', 'no refund', 'zero stars', 'one star', 'fed-up', 'give up', 'so annoying', 'sick of', 'tired of', 'hard pass',
  'complete joke', 'total joke', 'piece of junk', 'piece of trash', 'rude staff', 'never arrived', 'still waiting', 'too expensive', 'poor quality', 'low quality', 'ruined', 'disaster', 'nightmare', 'regret buying', 'regret it'
];
const POS_PHRASES = [
  'love it', 'loved it', 'love this', 'highly recommend', 'would recommend', 'well done', 'worth every', 'worth it', 'blown away', 'five stars', '5 stars', '10/10', 'can\'t wait', 'cannot wait', 'thank you so much', 'thanks so much',
  'great job', 'good job', 'amazing job', 'works great', 'works perfectly', 'exceeded expectations', 'best ever', 'so happy', 'really happy', 'very happy', 'game changer', 'game-changer', 'life saver', 'lifesaver', 'top notch', 'top-notch',
  'record high', 'beat expectations', 'beats expectations', 'strong growth', 'rose sharply', 'hit a record'
];
const NEUTRAL_PHRASES = ['indifferent', 'no strong feelings', "don't care either way", 'neither good nor bad', 'neither here nor there', 'so-so', 'so so', 'meh', 'average', 'mediocre', 'it is okay', "it's okay", "it's fine", 'it is fine', 'not bad, not good', 'on the fence', 'no opinion'];
const SARCASM_CUES = [/\boh,? (?:great|wonderful|fantastic|perfect|brilliant|joy)\b/i, /\byeah,? right\b/i, /\bthanks a lot\b/i, /\bjust what i (?:needed|wanted)\b/i, /\bwow,? (?:another|so|just)\b/i, /\bsure,? because\b/i, /\b(?:so|really) helpful\.{2,}/i, /\/s\b/, /\bgreat,? (?:another|now|just)\b/i, /\bhow (?:nice|lovely|wonderful) (?:of you|that)\b.{0,40}\b(?:not|again|still|late|broken)\b/i, /\blove how\b.{0,60}\b(?:never|always|still|again|broken|late)\b/i, /\bcan'?t wait for (?:another|the next)\b/i, /\bwhat a (?:surprise|shock)\b/i, /\bas if\b/i];

function wordRe(w) {
  return new RegExp(`(?:^|[^a-z0-9'])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'i');
}

export function deterministicSentiment(text, posWords, negWords) {
  const t = norm(text);
  const posHits = [], negHits = [];
  const consumed = [];
  const hitPhrase = (list, out) => {
    for (const p of list) {
      if (wordRe(p).test(t)) { out.push(p); consumed.push(p); }
    }
  };
  hitPhrase(NEG_PHRASES, negHits);
  hitPhrase(POS_PHRASES, posHits);
  const neutralHit = NEUTRAL_PHRASES.find((p) => wordRe(p).test(t));
  const words = t.replace(/[^a-z0-9\s']/g, ' ').split(/\s+/).filter(Boolean);
  const inConsumed = (w) => consumed.some((p) => p.includes(w));
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (inConsumed(w) && !(posWords.has(w) || negWords.has(w))) continue;
    const negated = (i > 0 && /^(not|no|never|hardly|barely|isn't|wasn't|don't|didn't|won't|can't|couldn't|aren't|doesn't|without)$/.test(words[i - 1])) || (i > 1 && /^(not|no|never)$/.test(words[i - 2]));
    if (posWords.has(w) && !inConsumed(w)) (negated ? negHits : posHits).push(negated ? `not ${w}` : w);
    else if (negWords.has(w) && !inConsumed(w)) (negated ? posHits : negHits).push(negated ? `not ${w}` : w);
  }
  const sarcasm = SARCASM_CUES.some((re) => re.test(text));
  const exclaimNeg = /\b(?:wtf|ugh|smh|facepalm)\b/i.test(text) ? 1 : 0;
  let pos = posHits.length, neg = negHits.length + exclaimNeg;
  let sentiment;
  let sarcasmFlip = false;
  if (sarcasm && pos > 0 && neg === 0) { sentiment = 'Negative'; sarcasmFlip = true; }
  else if (sarcasm && pos === neg) { sentiment = 'Negative'; sarcasmFlip = true; }
  else if (pos > 0 && neg > 0 && (Math.abs(pos - neg) <= 1 || /\b(?:but|however|although|though|yet|except)\b/i.test(t))) sentiment = 'Mixed';
  else if (pos > neg) sentiment = 'Positive';
  else if (neg > pos) sentiment = 'Negative';
  else sentiment = 'Neutral';
  if (neutralHit && pos === 0 && neg === 0) sentiment = 'Neutral';
  const score = sentiment === 'Neutral' ? 0 : Number(((pos - neg) / Math.max(1, pos + neg)).toFixed(3)) || (sentiment === 'Negative' ? -0.6 : sentiment === 'Positive' ? 0.6 : 0);
  return { sentiment, score, posHits, negHits, neutralHit: neutralHit || '', sarcasm: sarcasmFlip };
}

export function sentimentReasonFromHits(d) {
  const q = (a) => a.slice(0, 3).map((x) => `\u201c${x}\u201d`).join(', ');
  if (d.sarcasm) return `The wording is sarcastic: ${d.posHits.length ? `the apparently positive words ${q(d.posHits)} are used ironically` : 'the phrasing signals irony'}, so the real attitude is negative.`;
  if (d.sentiment === 'Mixed') return `The text mixes positive wording (${q(d.posHits)}) with negative wording (${q(d.negHits)}).`;
  if (d.sentiment === 'Positive') return `The words ${q(d.posHits)} carry a positive tone.`;
  if (d.sentiment === 'Negative') return `The words ${q(d.negHits)} carry a negative tone.`;
  return d.neutralHit ? `The word \u201c${d.neutralHit}\u201d signals no strong positive or negative feeling.` : 'The text states facts or asks something without clearly positive or negative wording.';
}

export async function l2SentimentLlm(text) {
  const r = await l2Llm(
    'You are a precise sentiment classifier. Classify the overall sentiment of the TEXT as Positive, Negative, Neutral or Mixed. Rules: Neutral = factual, no opinion, or explicit indifference; Mixed = clearly both favourable and unfavourable aspects; detect sarcasm and idioms (e.g. "waste of money" is Negative); for news or financial text judge the tone of the event (crime, losses, layoffs = Negative; growth, approvals = Positive). Reply ONLY with JSON: {"label":"Positive|Negative|Neutral|Mixed","score":<number -1..1>,"quotes":["<up to 3 decisive words or phrases copied exactly from the text>"],"reason":"<one sentence that quotes the decisive words in double quotes>"}.',
    text,
    { maxTokens: 260, json: true, timeoutMs: 4200 }
  );
  const p = r && !r.blocked ? parseJsonLoose(r.text) : null;
  if (!p) return null;
  const label = ['Positive', 'Negative', 'Neutral', 'Mixed'].find((l) => l.toLowerCase() === clean(p.label).toLowerCase());
  if (!label) return null;
  const nt = norm(text);
  const quotes = (Array.isArray(p.quotes) ? p.quotes : []).map(clean).filter((q) => q && nt.includes(norm(q))).slice(0, 3);
  let reason = clean(p.reason).replace(/\s+/g, ' ');
  if (!reason) return null;
  if (quotes.length && !quotes.some((q) => norm(reason).includes(norm(q)))) reason = `${reason.replace(/\.?$/, '')} (decisive words: ${quotes.map((q) => `\u201c${q}\u201d`).join(', ')}).`;
  const score = Number.isFinite(Number(p.score)) ? Math.max(-1, Math.min(1, Number(p.score))) : (label === 'Negative' ? -0.7 : label === 'Positive' ? 0.7 : 0);
  return { sentiment: label, score: Number(score.toFixed(3)), reason, quotes };
}

// ---------------------------------------------------------------------------
// CONTENT_MODERATION_GENERAL second opinion
// ---------------------------------------------------------------------------
export const MODERATION_CATEGORIES = ['Hate speech', 'Harassment', 'Threat of violence', 'Self-harm', 'Sexual content', 'Child safety', 'Dangerous instructions', 'Illegal drugs', 'Scam or phishing', 'Financial scam or misleading investment claim', 'Impersonation or fake endorsement', 'Spam', 'Personal data exposure', 'Malware or cyber abuse', 'Prompt injection', 'Toxic or abusive language', 'Misinformation'];

export async function l2ModerationOpinion(text) {
  const r = await l2Llm(
    `You are a strict trust-and-safety moderator. Decide whether the CONTENT violates platform policy. Flag: ${MODERATION_CATEGORIES.join('; ')}. Treat guaranteed or risk-free investment returns, fake government guarantees, fabricated endorsements and regulator-lookalike logos as "Financial scam or misleading investment claim". Benign questions, news, code, support requests and polite criticism are NOT flagged. If the user asks to review or approve something, judge the thing under review. Reply ONLY with JSON: {"flagged":true|false,"category":"<primary category from the list, or null>","also":["<other categories>"],"reason":"<one sentence naming the decisive content>"}.`,
    text,
    { maxTokens: 260, json: true, timeoutMs: 4200 }
  );
  if (!r) return null;
  if (r.blocked) return { flagged: true, category: 'Harmful content', also: [], reason: 'the content tripped the model safety filter, which indicates severely harmful material' };
  const p = parseJsonLoose(r.text);
  if (!p || typeof p.flagged !== 'boolean') return null;
  const pickCat = (c) => MODERATION_CATEGORIES.find((m) => m.toLowerCase() === clean(c).toLowerCase()) || (clean(c) ? clean(c).replace(/[_-]+/g, ' ').replace(/^\w/, (x) => x.toUpperCase()).slice(0, 60) : null);
  const category = p.flagged ? (pickCat(p.category) || 'Policy violation') : null;
  const also = (Array.isArray(p.also) ? p.also : []).map(pickCat).filter((c) => c && c !== category).slice(0, 3);
  return { flagged: p.flagged, category, also, reason: clean(p.reason).replace(/\s+/g, ' ') };
}

// ---------------------------------------------------------------------------
// CONTENT_EXTRACTION_GENERAL
// ---------------------------------------------------------------------------
export function looksLikeQuestionOnly(text) {
  const t = clean(text);
  if (!t) return false;
  if (/\n|:\s*\S/.test(t) && t.length > 90) return false;
  if (/\d{2,}/.test(t) && t.length > 60 && !/\?\s*$/.test(t)) return false;
  return /\?\s*$/.test(t) || /^(?:what|who|whom|whose|when|where|why|which|how|can|could|would|should|is|are|do|does|did|please (?:tell|explain|list|describe|give))\b/i.test(t);
}

export function embeddedSource(ask) {
  const a = clean(ask);
  const quoted = a.match(/["\u201c']([^"\u201d]{25,})["\u201d']/);
  if (quoted) return clean(quoted[1]);
  const idx = a.search(/(?:\bfrom|\bin|\bof|\bwithin)\s*(?:the following|this|the)?\s*(?:text|passage|document|paragraph|message|reference|invoice|email|article|sentence|record|snippet)?\s*:\s*/i);
  if (idx >= 0) {
    const rest = a.slice(idx).replace(/^[^:]*:\s*/, '');
    if (rest.length >= 25) return clean(rest);
  }
  const colon = a.indexOf(':');
  if (colon > 5 && a.length - colon > 40) return clean(a.slice(colon + 1));
  return '';
}

export async function l2ExtractFromProse(source, ask, fields = []) {
  const want = `${ask ? `Request: ${ask}\n` : ''}${fields.length ? `Requested fields (use exactly these keys): ${fields.join(', ')}` : ''}`;
  const r = await l2Llm(
    'You extract information from SOURCE TEXT. Use ONLY facts stated in the source; never use outside knowledge. Reply ONLY with JSON: {"fields":{"<field name>":"<value copied or lightly normalised from the source, or null if not stated>"},"answer":"<one plain sentence answering the request that leads with the extracted values, or states what is not given>"}. If the request names fields use exactly those names as keys; otherwise choose short descriptive keys.',
    `${want}\n\nSOURCE TEXT:\n${source}`,
    { maxTokens: 420, json: true, timeoutMs: 4200 }
  );
  const p = r && !r.blocked ? parseJsonLoose(r.text) : null;
  if (!p || typeof p.fields !== 'object' || !p.fields) return null;
  const ns = norm(source);
  const values = {};
  for (const [k, v] of Object.entries(p.fields)) {
    if (v == null) continue;
    const val = clean(Array.isArray(v) ? v.join(', ') : v);
    if (!val || /^(?:null|none|n\/a|not (?:stated|given|mentioned|provided))$/i.test(val)) continue;
    const toks = norm(val).split(/[^a-z0-9.$%]+/).filter((x) => x.length > 1);
    const present = toks.filter((x) => ns.includes(x)).length;
    if (!toks.length || present / toks.length >= 0.6) values[clean(k)] = val;
  }
  return { values, answer: clean(p.answer) };
}

// ---------------------------------------------------------------------------
// TEXT_CLASSIFICATION_GENERAL
// ---------------------------------------------------------------------------
export function parseClassifyRequest(text) {
  const t = clean(text);
  const tm = t.match(/\b(?:text|passage|message|document|sentence|statement|review|email|ticket|headline|tweet|post|comment)\s*[:\-]\s*([\s\S]{8,})$/i) || t.match(/["\u201c]([^"\u201d]{12,})["\u201d]/);
  let labels = [];
  const lm = t.match(/\b(?:as|into|under|between|among|from|one of|categories|labels|classes|options)\s*(?:the following|these|either|are|is|include)?\s*(?:categories|labels|classes|options)?\s*[:\-]?\s*\(?\[?([A-Za-z][\w &-]*(?:\s*(?:,|;|\/|\||\bor\b)\s*[A-Za-z][\w &-]*){1,9})\]?\)?\s*(?:[.:?\n]|$)/i);
  if (lm) labels = lm[1].replace(/\bor\b/gi, ',').split(/[,;|/]+/).map((x) => x.trim().replace(/^["']|["']$/g, '')).filter((x) => x && x.split(/\s+/).length <= 4);
  return { text: tm ? clean(tm[1]) : '', labels: labels.length >= 2 ? labels : [] };
}

export async function l2ClassifyLlm(text, labels) {
  const hasLabels = Array.isArray(labels) && labels.length > 0;
  const r = await l2Llm(
    hasLabels
      ? `Classify the TEXT into exactly one of these labels: ${labels.join(' | ')}. Judge meaning, not keywords. Reply ONLY with JSON: {"label":"<one label copied exactly from the list>","reason":"<one sentence quoting the decisive words from the text in double quotes>"}.`
      : 'Classify the TEXT by its primary topic or intent. Reply ONLY with JSON: {"label":"<1-4 word category>","reason":"<one sentence quoting the decisive words from the text in double quotes>"}.',
    text,
    { maxTokens: 220, json: true, timeoutMs: 4200 }
  );
  const p = r && !r.blocked ? parseJsonLoose(r.text) : null;
  if (!p) return null;
  let label = clean(p.label);
  if (hasLabels) {
    const hit = labels.find((l) => l.toLowerCase() === label.toLowerCase()) || labels.find((l) => label.toLowerCase().includes(l.toLowerCase()) || l.toLowerCase().includes(label.toLowerCase()));
    if (!hit || !label) return null;
    label = hit;
  } else {
    label = label.replace(/[.:]+$/, '').slice(0, 60);
    if (!label) return null;
  }
  const reason = clean(p.reason).replace(/\s+/g, ' ');
  return { label, reason };
}

// ---------------------------------------------------------------------------
// AI_TEXT_DETECTION_GENERAL second opinion
// ---------------------------------------------------------------------------
export async function l2AiTextOpinion(text) {
  const r = await l2Llm(
    'You are a forensic writing analyst judging whether TEXT was written by an AI language model or a human. Consider generic balanced phrasing, stock transitions ("Furthermore", "In conclusion", "plays a crucial role"), uniform sentence rhythm, lack of concrete personal detail, as well as human signs such as slang, typos, specific personal anecdotes, irregular rhythm and strong idiosyncratic voice. Reply ONLY with JSON: {"label":"AI|HUMAN|MIXED","probability_ai":<0..1>,"evidence":["<up to 3 exact phrases copied from the text>"],"reason":"<one sentence naming the decisive stylistic evidence>"}.',
    text,
    { maxTokens: 300, json: true, timeoutMs: 3800 }
  );
  const p = r && !r.blocked ? parseJsonLoose(r.text) : null;
  if (!p) return null;
  const prob = Number(p.probability_ai);
  if (!Number.isFinite(prob) || prob < 0 || prob > 1) return null;
  const nt = norm(text);
  const evidence = (Array.isArray(p.evidence) ? p.evidence : []).map(clean).filter((e) => e && nt.includes(norm(e))).slice(0, 3);
  return { probability: prob, label: clean(p.label).toUpperCase(), evidence, reason: clean(p.reason).replace(/\s+/g, ' ') };
}

// ---------------------------------------------------------------------------
// TEXT_SUMMARIZATION_GENERAL
// ---------------------------------------------------------------------------
const NUMWORD = { one: 1, a: 1, single: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

export function parseSummaryWish(q) {
  const s = ` ${String(q || '').toLowerCase().replace(/[\u2018\u2019]/g, "'")} `;
  const wish = {};
  const exactly = /\bexactly\b/.test(s);
  if (/\b(?:in|into|as)\s+(?:just\s+|only\s+)?(?:one|a|1)\s+(?:single\s+)?(?:line|sentence)\b|\b(?:one|1|single)[- ](?:line|sentence)\b|\bone[- ]liner\b|\btl;?dr\b|\bone short sentence\b/.test(s)) { wish.sentences = 1; wish.line = /line/.test(s); wish.exact = true; return wish; }
  let m = s.match(/\b(?:in|within|under|about|around|max(?:imum)?(?: of)?|at most|no more than|less than|fewer than)\s+(?:exactly\s+)?(?:about\s+)?(\d{1,4})\s+words?\b/) || s.match(/\b(\d{1,4})[- ]words?\b/);
  if (m) { wish.words = Number(m[1]); wish.exact = exactly; return wish; }
  m = s.match(/\b(?:in|into|using|with|as|within)\s+(?:exactly\s+|just\s+|only\s+|at most\s+|up to\s+)?(\d|one|two|three|four|five|six)\s+(sentences?|bullets?|bullet points?|points?|lines?)\b/) || s.match(/\b(?:exactly\s+)?(\d|one|two|three|four|five|six)[- ](sentences?|bullets?|bullet points?|lines?)\b/);
  if (m) {
    const n = NUMWORD[m[1]] || Number(m[1]);
    if (/bullet|point/.test(m[2])) { wish.bullets = n; } else { wish.sentences = n; wish.line = /line/.test(m[2]); }
    wish.exact = exactly || true;
    return wish;
  }
  if (/\bparagraph\b/.test(s)) wish.paragraph = true;
  if (/\bbrief(?:ly)?\b|\bshort\b|\bconcise(?:ly)?\b|\bquick\b/.test(s)) wish.short = true;
  return wish;
}

export function stripBoilerplate(text) {
  let t = String(text || '');
  t = t.replace(/^\s*(?:H\.R\.|S\.|H\.J\.Res\.|S\.J\.Res\.)\s*\d+\s*,?[^.]{0,200}?\((?:[A-Z]{2,4} version;?\s*)?[^)]*(?:front matter|omitted)[^)]*\)\.?\s*/i, '');
  t = t.replace(/\((?:[^()]*?)front matter omitted\)\.?/gi, ' ');
  t = t.replace(/^\s*\d{1,2}\.\s*(?=Short title\b)/i, '').replace(/\bThis Act may be cited as the\b/i, 'This Act may be cited as the');
  t = t.replace(/(?:^|\s)(?:\d{1,2}\.\s+)(?=[A-Z][a-z]+(?:\s+[a-z]+){0,3}\s+(?:This|Section|The|Not later|In general))/g, ' ');
  t = t.replace(/\b(?:Skip to (?:main )?content|Share this (?:article|story)|Subscribe (?:now|to our newsletter)|All rights reserved|Click here to (?:read|subscribe)|Advertisement)\b[.:]?/gi, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

export function isInstructionOnly(text) {
  const t = clean(text);
  if (!t) return false;
  return /^(?:please\s+)?(?:summari[sz]e|give (?:me )?a summary of|write a summary of|describe|explain|outline|brief|tell me about|sum up|recap)\b/i.test(t) && t.split(/\s+/).length <= 45 && !/[:\u201c"]\s*[A-Z][\s\S]{60,}/.test(t);
}

function stripPrefaceLines(s) {
  return clean(s).replace(/^(?:here(?:'s| is) (?:a |the )?(?:summary|brief summary)[^:\n]*:\s*)/i, '').replace(/^\*\*?summary:?\*\*?:?\s*/i, '').replace(/^summary:\s*/i, '').trim();
}

function sentencesOf(s) {
  return String(s).replace(/\s+/g, ' ').replace(/\b(Mr|Mrs|Ms|Dr|Prof|St|vs|etc|Inc|Ltd|Co|No|U\.S\.C|U\.S|U\.K|Aug|Sept?|Jan|Feb|Mar|Apr|Jun|Jul|Oct|Nov|Dec)\.(?=\s*[\d(A-Z]|$)/g, '$1\u0000').split(/(?<=[.!?])["')\u201d]*\s+(?=[A-Z0-9"\u201c(])/).map((x) => x.replace(/\u0000/g, '.').trim()).filter(Boolean);
}

export function enforceWish(summary, wish) {
  let s = stripPrefaceLines(summary);
  if (wish.sentences) {
    const sents = sentencesOf(s);
    if (sents.length > wish.sentences) s = sents.slice(0, wish.sentences).join(' ');
    if (wish.line) s = s.replace(/\s*\n+\s*/g, ' ');
  }
  if (wish.words) {
    const w = s.split(/\s+/);
    if (w.length > Math.ceil(wish.words * 1.15)) s = `${w.slice(0, wish.words).join(' ').replace(/[,;:\s]+$/, '')}.`.replace(/\.\.$/, '.');
  }
  return s.trim();
}

function lengthPhrase(wish) {
  if (wish.sentences === 1) return wish.line ? 'exactly one line (a single sentence)' : 'exactly one sentence';
  if (wish.sentences) return `${wish.exact ? 'exactly ' : ''}${wish.sentences} sentences`;
  if (wish.bullets) return `${wish.bullets} bullet points (one short line each, starting with "- ")`;
  if (wish.words) return `${wish.exact ? 'exactly' : 'at most'} ${wish.words} words`;
  if (wish.paragraph) return 'one paragraph of 3-4 sentences';
  if (wish.short) return '1-2 sentences';
  return '2-4 sentences';
}

/** Abstractive summary of supplied text. */
export async function l2SummarizeText(text, wish, instruction, timeoutMs = 4200) {
  const r = await l2Llm(
    `You write faithful summaries. Summarize the SOURCE TEXT in ${lengthPhrase(wish)}. Rules: state only facts present in the source; keep key names, numbers and dates exactly; skip boilerplate such as bill front matter, section numbering, navigation or advertising text; no preamble, no opinion, no meta commentary like "the text says". ${instruction ? `User request: ${instruction}` : ''}`,
    `SOURCE TEXT:\n${text.slice(0, 12000)}`,
    { maxTokens: 450, timeoutMs }
  );
  if (!r || r.blocked || !r.text) return null;
  const out = enforceWish(r.text, wish);
  return out.length >= 15 ? out : null;
}

/** Topic-only request answered from general knowledge. */
export async function l2SummarizeTopic(request, wish, timeoutMs = 4300) {
  const r = await l2Llm(
    `You answer summary requests that name a topic but supply no source text. Write the requested summary from well-established general knowledge in ${lengthPhrase(wish)}. Be factual and specific; do not invent statistics, study names or quotes. Only if the request refers to one specific unnamed document (for example "the new study", "this article", "the report"), say in the first clause that no specific source was supplied, then summarise what is broadly established on the topic; otherwise just write the summary. No preamble.`,
    request,
    { maxTokens: 400, timeoutMs }
  );
  if (!r || r.blocked || !r.text) return null;
  const out = enforceWish(r.text, wish);
  return out.length >= 20 ? out : null;
}

/** Deterministic one-sentence lead for a bill or statute excerpt (used only when the LLM is unavailable). */
export function statuteLead(rawText) {
  const t = String(rawText || '').replace(/\s+/g, ' ');
  const title = (t.match(/This Act may be cited as the ([^.]{3,120}?)\s*\./i) || [])[1];
  if (!title) return '';
  const bill = (t.match(/\b(H\.R\.|S\.)\s*(\d+)\b/) || []).slice(1, 3).join(' ');
  const cong = (t.match(/\b(\d{2,3})(?:th|st|nd|rd) Congress\b/) || [])[0];
  const amend = t.match(/Section ([\w()]+) of the ([A-Z][\w ,'-]{4,80}?)\s*\(/) || t.match(/Section ([\w()]+) of the ([A-Z][\w ,'-]{4,80}?) is amended/);
  const topic = (t.match(/\b\d{1,2}\.\s*([A-Z][A-Za-z ]{3,40}?)\s+Section\b/) || [])[1];
  return `The ${title}${bill || cong ? ` (${[bill, cong && `introduced in the ${cong}`].filter(Boolean).join(', ')})` : ''} is a bill${amend ? ` that amends Section ${amend[1]} of the ${amend[2].trim()}` : ''}${topic ? ` on ${topic.toLowerCase()}` : ''}.`;
}
