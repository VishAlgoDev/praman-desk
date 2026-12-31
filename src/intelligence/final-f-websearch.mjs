/**
 * WEB_SEARCH_GENERAL answer layer.
 * Returns: verdict (short label), a direct 1-3 sentence answer to the exact question, then 2-3 sources with titles and URLs.
 * Sources of evidence (all keyless): Gemini with Google Search grounding (when GEMINI_API_KEY / LLM_API_KEY is present),
 * Wikipedia search + MediaWiki revision API, Stack Exchange, Google News RSS. Degrades to deterministic sentence ranking.
 */
import { answerTelegraphKnowledge } from './telegraph-knowledge.mjs';

const UA = { 'User-Agent': 'PramanMiner/1.0 (https://praman-desk-live.vercel.app)' };
const STOP = new Set('a an the of in on at to for from by with and or is are was were be been being what which who whom whose when where why how does do did can could should would will may might must it its this that these those as about into over under than then there their them they you your we our i me my give find tell please clear short description named name include included using use'.split(' '));

const clean = s => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const tokens = s => String(s).toLowerCase().replace(/[^a-z0-9\s.-]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));
const stem = w => w.replace(/(ing|ed|es|s)$/, '');

async function getJson(url, ms = 3500) {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}
async function getText(url, ms = 3500) {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
    return r.ok ? await r.text() : null;
  } catch { return null; }
}

function splitSentences(text) {
  return clean(text).split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/).filter(s => s.length > 25);
}

function pickSentences(query, docs, max = 2) {
  const qTok = new Set(tokens(query).map(stem));
  if (!qTok.size) return [];
  const scored = [];
  docs.forEach((d, di) => {
    const titleTok = tokens(d.title).map(stem);
    splitSentences(d.text).forEach((s, si) => {
      const st = new Set([...tokens(s).map(stem), ...titleTok]);
      let hit = 0;
      for (const t of qTok) if (st.has(t)) hit++;
      if (!hit) return;
      if (hit < Math.min(2, qTok.size)) return;
      const score = hit / qTok.size + (di === 0 ? 0.1 : 0) - si * 0.02;
      scored.push({ s, score, di, si });
    });
  });
  scored.sort((a, b) => b.score - a.score);
  const top = scored.filter(x => x.score >= scored[0].score * 0.75).slice(0, max);
  if (!top.length || top[0].score < 0.4) return [];
  top.sort((a, b) => a.di - b.di || a.si - b.si);
  const res = top.map(x => x.s);
  res.top = scored[0].score;
  return res;
}

function wikiQuery(q) {
  let t = String(q).replace(/\b(?:please|kindly)\b/gi, ' ')
    .replace(/^(?:find|give me|tell me|show me|search for|look up)\s+(?:a\s+)?(?:clear\s+)?(?:description|explanation|summary|overview)?\s*(?:of\s+)?/i, '')
    .replace(/\b(?:what|which|who|when|where|why|how)\s+(?:is|are|was|were|does|do|did|kinds?|three|two|four|many|much)?\s*(?:of\s+)?/gi, ' ')
    .replace(/[?"]/g, ' ');
  const toks = tokens(t);
  return (toks.length ? toks.slice(0, 9).join(' ') : q).slice(0, 120);
}

function entities(q) {
  const out = [];
  for (const m of String(q).matchAll(/"([^"]{3,60})"|'([^']{3,60})'/g)) out.push(m[1] || m[2]);
  const re = /\b((?:[A-Z][\w.&'-]*|\d{4})(?:\s+(?:of|the|and|for)?\s*(?:[A-Z][\w.&'-]*))*)/g;
  for (const m of String(q).replace(/[?,:;()]/g, ' , ').matchAll(re)) {
    const e = m[1].trim().replace(/['’]s$/, '');
    if (/^(?:What|Which|Who|When|Where|Why|How|Find|Give|Tell|Please|Does|Do|Can|Is|Are|A|An|The|In|On|For|Rank|Report|Explain|Compare|List)$/i.test(e)) continue;
    if (e.length >= 3 && !out.includes(e)) out.push(e);
  }
  return out.slice(0, 4);
}

async function wikiSearch(q) {
  const out = [];
  const seen = new Set();
  const add = p => { if (p?.extract && !seen.has(p.title) && !/\bmay (?:also )?refer to\b|disambiguation/i.test(p.extract.slice(0, 300) + p.title)) { seen.add(p.title); out.push({ title: p.title, url: p.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(String(p.title).replace(/ /g, '_'))}`, text: p.extract }); } };
  const ents = entities(q).filter(e => !/^\d+$/.test(e));
  const base = 'https://en.wikipedia.org/w/api.php?action=query&prop=extracts%7Cinfo&exintro=1&explaintext=1&exchars=2500&inprop=url&format=json&origin=*&redirects=1';
  const [byTitle, bySearch] = await Promise.all([
    ents.length ? getJson(`${base}&titles=${encodeURIComponent(ents.slice(0, 3).join('|'))}`) : null,
    getJson(`${base}&generator=search&gsrlimit=4&gsrsearch=${encodeURIComponent((ents.length ? ents.join(' ') + ' ' : '') + wikiQuery(q))}`)
  ]);
  const t = Object.values(byTitle?.query?.pages || {}).filter(p => !p.missing);
  t.forEach(add);
  Object.values(bySearch?.query?.pages || {}).sort((a, b) => (a.index || 99) - (b.index || 99)).forEach(add);
  if (!out.length) {
    const alt = tokens(q).filter(w => w.length > 4).slice(0, 5).join(' ');
    if (alt) {
      const j = await getJson(`${base}&generator=search&gsrlimit=3&gsrsearch=${encodeURIComponent(alt)}`);
      Object.values(j?.query?.pages || {}).sort((a, b) => (a.index || 99) - (b.index || 99)).forEach(add);
    }
  }
  return out;
}

async function wikiRevision(q) {
  const m = q.match(/\b(?:revision|revid|edition|edit|diff|oldid)\D{0,25}?(\d{7,12})\b/i) || q.match(/\b(\d{9,12})\b/);
  if (!m) return null;
  const id = m[1];
  for (const host of ['en.wikipedia.org', 'www.wikidata.org', 'commons.wikimedia.org']) {
    const j = await getJson(`https://${host}/w/api.php?action=query&revids=${id}&prop=revisions&rvprop=ids%7Ctimestamp%7Csize%7Cuser%7Ccomment%7Ccontentmodel&format=json&formatversion=2`, 3500);
    const page = j?.query?.pages?.[0];
    const rev = page?.revisions?.[0];
    if (rev && !page.missing) return { id, host, title: page.title, rev, url: `https://${host}/w/index.php?oldid=${id}` };
  }
  return null;
}

async function stackAnswer(q) {
  const kw = tokens(q).filter(w => !/^(why|give|link|relevant|documentation|please)$/.test(w)).slice(0, 7).join(' ');
  const j = await getJson(`https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=votes&q=${encodeURIComponent(kw)}&accepted=True&site=stackoverflow&pagesize=3`, 3500);
  const item = j?.items?.find(i => i.accepted_answer_id);
  if (!item) return null;
  const a = await getJson(`https://api.stackexchange.com/2.3/answers/${item.accepted_answer_id}?site=stackoverflow&filter=withbody`, 3500);
  const body = a?.items?.[0]?.body;
  if (!body) return null;
  return { title: clean(item.title), url: item.link, text: clean(body).slice(0, 900) };
}

async function newsItems(q) {
  const xml = await getText(`https://news.google.com/rss/search?q=${encodeURIComponent(q.slice(0, 150))}&hl=en-US&gl=US&ceid=US:en`, 3500);
  if (!xml) return [];
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 4).map(m => {
    const b = m[1];
    return { title: clean((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1]), url: clean((b.match(/<link>([\s\S]*?)<\/link>/) || [])[1]), date: clean((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]) };
  }).filter(i => i.title && i.url);
}

async function resolveRedirect(u) {
  if (!/vertexaisearch\.cloud\.google\.com|grounding-api-redirect/.test(u)) return u;
  try {
    const r = await fetch(u, { redirect: 'manual', headers: UA, signal: AbortSignal.timeout(1500) });
    return r.headers.get('location') || u;
  } catch { return u; }
}

let lastLlmStatus = 'not_called';
async function geminiGrounded(q) {
  const key = process.env.GEMINI_API_KEY || process.env.LLM_API_KEY;
  if (!key) { lastLlmStatus = 'no_key'; return null; }
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'You answer web search questions. Lead with the direct answer to the exact question in one to three plain sentences. Use exact names, numbers and dates found on the web. If the question refers to a specific page or document, report what that page says. No preamble, no markdown, no list of sources.' }] },
        contents: [{ role: 'user', parts: [{ text: q }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 350 }
      }),
      signal: AbortSignal.timeout(5200)
    });
    lastLlmStatus = res.ok ? 'http_200' : `http_${res.status}`;
    if (!res.ok) return null;
    const j = await res.json();
    const cand = j?.candidates?.[0];
    const text = clean((cand?.content?.parts || []).map(p => p.text || '').join(' '));
    if (!text || text.length < 15) return null;
    const chunks = (cand?.groundingMetadata?.groundingChunks || []).map(c => c.web).filter(w => w?.uri).slice(0, 3);
    const sources = await Promise.all(chunks.map(async w => ({ title: w.title || w.uri, url: await resolveRedirect(w.uri) })));
    return { text, sources };
  } catch { return null; }
}

async function answerFromPassages(q, passages) {
  const key = process.env.GEMINI_API_KEY || process.env.LLM_API_KEY;
  if (!key) return null;
  const ctx = passages.map((p, i) => `[${i + 1}] ${clean(p.title || '')}: ${clean(p.text || '').slice(0, 1500)}`).join('\n\n');
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'Answer the question in one to three plain sentences using only the numbered passages. Lead with the direct answer (exact names, numbers, dates). If the passages do not contain the answer, reply exactly NO_ANSWER. No preamble, no markdown, no citations list.' }] },
        contents: [{ role: 'user', parts: [{ text: `Question: ${q}\n\nPassages:\n${ctx}` }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 220 }
      }),
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) { lastLlmStatus = `passages_http_${res.status}`; return null; }
    const j = await res.json();
    const text = clean((j?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join(' '));
    lastLlmStatus = 'passages_http_200';
    if (!text || /NO_ANSWER/.test(text) || text.length < 10) return null;
    return text;
  } catch { return null; }
}

function fmtSources(list) {
  return list.slice(0, 3).map(s => `${s.title} (${s.url})`).join('; ');
}

function shape(q, verdict, answer, sources, confidence, found) {
  const srcLine = sources.length ? ` Sources: ${fmtSources(sources)}.` : '';
  const text = `${answer}${srcLine}`.trim();
  return {
    ok: true,
    found,
    verdict,
    answer: text,
    summary: text,
    reason: text,
    explanation: text,
    direct_answer: answer,
    sources: sources.map(s => s.url),
    source_details: sources.slice(0, 3),
    brief: String(answer).replace(/\s+/g, ' ').slice(0, 80),
    results: [text],
    status: found ? 'ok' : 'not_found',
    llm_status: lastLlmStatus,
    llm_pool_cooling: globalThis.__geminiPoolState ? [...globalThis.__geminiPoolState.entries()].filter(([, t]) => t > Date.now()).map(([m]) => m) : null,
    confidence
  };
}

// The route answers WEB_SEARCH_GENERAL whatever source produced the answer. A delegated handler
// stamps its own intent (telegraph-knowledge stamps TELEGRAPH_KNOWLEDGE_GENERAL), and an answer
// the platform attributes to another intent cannot be scored against the question asked, so the
// route re-stamps once here instead of trusting every branch to do it.
export function asWebSearchAnswer(answer) {
  return answer && typeof answer === 'object' ? { ...answer, intent: 'WEB_SEARCH_GENERAL' } : answer;
}

export async function answerWebSearch(params = {}, baseFn = null, deps = {}) {
  const telegraphKnowledge = deps.answerTelegraphKnowledge || answerTelegraphKnowledge;
  const q = String(params.question || params.query || params.prompt || params.text || params.q || '').trim();
  if (!q) return baseFn ? baseFn(params) : shape('', 'No query', 'No search query was provided. Send the question as ?question= or ?query=.', [], 0, false);

  if (/\b(?:telegraph\s+protocol|anjoman\.ai|devnode\.telegraphprotocol)\b/i.test(q)) {
    const tk = await telegraphKnowledge({ question: q });
    if (tk?.ok && tk.answer) {
      const srcs = (tk.sources || []).map(u => ({ title: new URL(u).hostname.replace(/^www\./, ''), url: u }));
      return asWebSearchAnswer({ ...tk, ...shape(q, 'Found', tk.answer, srcs, tk.confidence ?? 0.9, true), sources: tk.sources });
    }
  }

  // Live-data questions (weather, spot price) and mining-survey dossiers stay with the specialised base handler.
  const live = /\b(?:weather|temperature|forecast)\b|\b(?:price|spot|trading at|worth)\b.*\b(?:btc|bitcoin|eth|ethereum|sol|solana|bnb|xrp|doge|ada|avax)\b|\b(?:btc|bitcoin|eth|ethereum|sol|solana|bnb|xrp|doge|ada|avax)\b.*\b(?:price|spot|trading at)\b/i.test(q);
  const mining = /\b(?:lode|reef|mine|mining|goldfield|gsq|geological survey)\b/i.test(q) && /\b(?:queensland|qld|gold|survey|site|tyrconnel|hodgkinson|ml\s?\d+)\b/i.test(q);
  if ((live || mining) && baseFn) {
    const b = await baseFn(params);
    if (b && b.found && b.answer && !/^Web search verification/.test(b.answer)) {
      const first = String(b.answer).split(/\n\s*\n/)[0];
      const srcs = (b.sources || []).map(u => ({ title: new URL(u).hostname.replace(/^www\./, ''), url: u }));
      return { ...b, ...shape(q, live ? 'Found (live data)' : 'Found', first, srcs, b.confidence ?? 0.9, true), sources: b.sources };
    }
  }

  // Wikipedia / Wikidata revision lookups ("revision 1381515403 size in bytes")
  const rv = /\b(?:revision|revid|oldid|edition|edit)\b/i.test(q) ? await wikiRevision(q) : null;
  if (rv) {
    const r = rv.rev;
    const ans = `Revision ${rv.id} of the page "${rv.title}" has a size of ${r.size?.toLocaleString('en-US')} bytes, was saved by ${r.user || 'an unlisted user'} on ${r.timestamp}${r.comment ? ` with the edit summary "${clean(r.comment).slice(0, 120)}"` : ''}.`;
    return shape(q, 'Found', ans, [{ title: `${rv.title} (revision ${rv.id})`, url: rv.url }, { title: `${rv.title}`, url: `https://${rv.host}/wiki/${encodeURIComponent(String(rv.title).replace(/ /g, '_'))}` }], 0.97, true);
  }

  const codeLike = /\b(?:python|javascript|typescript|java|rust|golang|c\+\+|sql|git|npm|node|docker|regex|pandas|numpy|compile|exception|traceback|function|syntax|error|\.sort\(|\bdef\b)\b/i.test(q);
  const newsLike = /\b(?:latest|news|announc|announced|reported|today|this week|breaking|headline|announcement|award|selected|selection|funding|\$\s?\d|million|billion|20(?:2[5-9]|3\d))\b/i.test(q);
  const [gem, wiki, stack, news] = await Promise.all([
    process.env.WEB_SEARCH_GROUNDING === '1' ? geminiGrounded(q) : null, // grounding quota is 0 on the free tier; passages + plain LLM call below
    wikiSearch(q),
    codeLike ? stackAnswer(q) : null,
    newsLike ? newsItems(q) : []
  ]);

  const sources = [];
  const addSrc = s => { if (s?.url && !sources.some(x => x.url === s.url)) sources.push({ title: clean(s.title), url: s.url }); };

  if (gem) {
    gem.sources.forEach(addSrc);
    if (sources.length < 2) { if (stack) addSrc(stack); wiki.slice(0, 2).forEach(addSrc); (news || []).slice(0, 2).forEach(addSrc); }
    return shape(q, 'Found', gem.text, sources, 0.93, true);
  }

  const docs = [];
  if (stack) docs.push(stack);
  docs.push(...wiki);
  const sents = pickSentences(q, docs, 2);
  if (stack) addSrc(stack);
  wiki.slice(0, 2).forEach(addSrc);
  (news || []).slice(0, 2).forEach(addSrc);

  // Grounded search unavailable (quota): answer from the retrieved passages with a plain LLM call.
  const passages = [...(stack ? [stack] : []), ...wiki.slice(0, 4), ...(news || []).slice(0, 3)].filter(d => d && (d.text || d.title));
  if (passages.length) {
    const ctx = await answerFromPassages(q, passages);
    if (ctx) return shape(q, 'Found', ctx, sources, 0.85, true);
  }

  if (sents.length) {
    // order sources so the document the answer came from is first
    if (sents.top < 0.75) return shape(q, 'Partial match', `The closest passage found does not fully answer the question: ${sents.join(' ')}`, sources, 0.4, true);
    return shape(q, 'Found', sents.join(' '), sources, stack ? 0.8 : 0.75, true);
  }
  if ((news || []).length) {
    const heads = news.slice(0, 3).map(n => `${n.title}${n.date ? ` (${n.date.slice(0, 16)})` : ''}`).join('; ');
    return shape(q, 'Found', `Most relevant recent reporting: ${heads}.`, news.slice(0, 3), 0.6, true);
  }
  const ents = entities(q).map(e => e.toLowerCase());
  if (wiki.length && ents.some(e => wiki[0].title.toLowerCase().includes(e) || e.includes(wiki[0].title.toLowerCase()))) {
    const first = splitSentences(wiki[0].text).slice(0, 2).join(' ');
    return shape(q, 'Partial match', `No source states a direct answer to this exact question. The closest match is "${wiki[0].title}": ${first}`, sources, 0.4, true);
  }
  return shape(q, 'No match', `No public source returned a direct answer to "${q.slice(0, 160)}". Nothing is inferred beyond what a source states.`, [], 0.25, false);
}
