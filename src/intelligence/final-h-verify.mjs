/**
 * Agent H: factual-claim checker for CONTENT_VERIFICATION_GENERAL (Wikipedia search + page text).
 * Deterministic: compares dates/years/numbers in the claim with the best-matching source sentences.
 */

const UA = { 'User-Agent': 'PramanDesk/2.0 (+https://praman-desk-live.vercel.app)' };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_RE = '(January|February|March|April|May|June|July|August|September|October|November|December)';
const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const STOP = new Set('the a an and or but in on at to for of is are was were be been being has have had with from as by it its this that these those after before during over under into onto than then also which who whom whose when where while about around approximately roughly exactly just only new old after years year'.split(' '));

export function parseClaim(text) {
  let t = String(text || '').trim();
  t = t.replace(/^(?:please\s+)?(?:verify|check|confirm|fact[-\s]?check|validate|is\s+it\s+true\s+that|is\s+this\s+(?:claim\s+)?(?:true|correct|accurate))\s*(?:the\s+(?:following\s+)?(?:claim|statement|content|text))?\s*[:\-]?\s*/i, '').replace(/^["'“”]+|["'“”]+$/g, '').trim();
  return t;
}

function normDates(s) {
  const out = new Set();
  const re1 = new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi');
  const re2 = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE},?\\s+(\\d{4})\\b`, 'gi');
  let m;
  while ((m = re1.exec(s))) out.add(`${m[1].toLowerCase()} ${Number(m[2])} ${m[3]}`);
  while ((m = re2.exec(s))) out.add(`${m[2].toLowerCase()} ${Number(m[1])} ${m[3]}`);
  return out;
}
const yearsOf = (s) => new Set((String(s).match(/\b(?:1[0-9]{3}|20[0-9]{2})\b/g) || []));
function wordsOf(s) {
  return new Set(String(s).toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w) && !MONTHS.includes(w) && !(w in NUM_WORDS)));
}
function durations(s) {
  const out = [];
  const re = /\b(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty)(?:\s|-)(years?|months?|days?|weeks?|decades?|centuries)\b/gi;
  let m;
  while ((m = re.exec(s))) {
    const n = NUM_WORDS[m[1].toLowerCase()] ?? Number(m[1]);
    out.push({ n, unit: m[2].toLowerCase().replace(/s$/, ''), text: m[0] });
  }
  return out;
}

function capitalSpans(text) {
  const spans = [];
  const re = /\b(?:[A-Z][\w'’.-]*)(?:\s+(?:of|the|de|and|&|[A-Z][\w'’.-]*))*/g;
  let m;
  while ((m = re.exec(text))) {
    let s = m[0].trim();
    if (!/\s/.test(s) && (/^(The|A|An|In|On|It|This|That|He|She|They|We|After|Before)$/.test(s) || MONTHS.includes(s.toLowerCase()))) continue;
    s = s.replace(/^(The|A|An|In|On)\s+/, '');
    if (s.length > 2 && !MONTHS.includes(s.toLowerCase())) spans.push(s);
  }
  return spans.sort((a, b) => b.length - a.length);
}

// A claim that puts its subject at a place ("X is located in Y") is decided by the place the
// subject's own article lead gives, not by word overlap: the Eiffel Tower article has a sentence
// about a replica in Berlin, and overlap scoring read that sentence as proof that the tower is
// in Berlin.
const LOCATIVE_CLAIM_RE = /^(.{2,140}?)\s+(?:is|are|was|were)\s+(?:located|situated|found|based|built|standing)\s+(?:in|at|on|near)\s+(.{2,90})$/i;
const PLACE_TOKEN = "(?:[A-Z][\\w'\u2019.-]*)";
const PLACE_AFTER_PREP = new RegExp(`\\b(?:in|at|on|near)\\s+(${PLACE_TOKEN}(?:(?:\\s*,\\s*|\\s+(?:of|the|and|&)\\s+|\\s+)${PLACE_TOKEN})*)`, 'g');

export function locativeClaim(text) {
  const t = parseClaim(text).replace(/[.!?]+\s*$/, '').trim();
  const m = t.match(LOCATIVE_CLAIM_RE);
  if (!m) return null;
  const subject = m[1].replace(/^(?:the|a|an)\s+/i, '').trim();
  const place = m[2].replace(/[.!?]+\s*$/, '').trim();
  if (!subject || !wordsOf(place).size) return null;
  return { subject, place, subject_words: [...wordsOf(subject)], place_words: [...wordsOf(place)] };
}

/** Capitalised place names that follow a locative preposition: "in Paris, France", "on Liberty Island". */
export function placePhrases(sentence) {
  const out = new Set();
  for (const m of String(sentence || '').matchAll(PLACE_AFTER_PREP)) out.add(m[1].replace(/[.,;:]+\s*$/, '').replace(/\s+/g, ' ').trim());
  return [...out];
}

// A lead made of coordinate tables and captions says nothing about where the subject is, so a
// sentence needs a few real words before it can answer a locative claim.
const proseEnough = (s) => (s.match(/[A-Za-z]{3,}/g) || []).length >= 4;
const sentencesOf = (text) => String(text || '').replace(/={2,}[^=\n]+={2,}/g, ' ').split(/(?<=[.!?])\s+/).map(s => s.replace(/\s+/g, ' ').trim()).filter(s => s.length > 20 && proseEnough(s));

/** True when a sentence states the claim's subject at the claim's place. */
export function locativeSentence(claim, text) {
  if (!claim) return false;
  const verb = /\b(?:is|are|was|were)\s+(?:located|situated|found|based|built|standing|lies?)\b|\bstands?\b|\blies\b/i;
  for (const s of sentencesOf(text)) {
    const placeWords = wordsOf(placePhrases(s).join(' '));
    if (!claim.place_words.every(w => placeWords.has(w))) continue;
    const vm = s.match(verb);
    if (!vm) continue;
    const head = s.slice(0, vm.index).toLowerCase();
    if (claim.subject_words.every(w => head.includes(w))) return true;
  }
  return false;
}

/**
 * Decide a locative claim against the page that belongs to its subject.
 * Returns null when the pages cannot speak to the claim, so the caller keeps the generic scorer.
 */
export function locativeVerdict(text, pages = []) {
  const claim = locativeClaim(text);
  if (!claim) return null;
  if (!claim.place_words.length) return null;
  let best = null;
  for (const p of pages) {
    if (!p || !p.text) continue;
    const tw = wordsOf(p.title || '');
    const hit = claim.subject_words.filter(w => tw.has(w)).length;
    // "Eiffel Tower replicas and derivatives" shares both subject words with "Eiffel Tower", so the
    // untitled extra words decide: the page whose title is the subject exactly wins.
    const exact = claim.subject_words.length > 0 && claim.subject_words.every(w => tw.has(w)) && tw.size === claim.subject_words.length;
    const extra = tw.size - hit;
    const rank = [exact ? 1 : 0, hit, -extra];
    if (!best || rank[0] > best.rank[0] || (rank[0] === best.rank[0] && (rank[1] > best.rank[1] || (rank[1] === best.rank[1] && rank[2] > best.rank[2])))) {
      best = { page: p, hit, rank };
    }
  }
  if (!best || best.hit === 0) return null;
  const page = best.page;
  const lead = sentencesOf(page.text).slice(0, 2).join(' ');
  const leadPlaces = placePhrases(lead);
  const leadPlaceWords = wordsOf(leadPlaces.join(' '));
  const inLead = claim.place_words.filter(w => leadPlaceWords.has(w));
  const pagePlaces = placePhrases(sentencesOf(page.text).slice(0, 3).join(' '));
  if (inLead.length) {
    return {
      status: 'supported',
      evidence: lead,
      source_title: page.title,
      place_in_source: leadPlaces.join('; '),
      notes: []
    };
  }
  // A sentence that puts this subject at the claimed place would settle it. A replica in Berlin
  // does not: the sentence has to carry the subject and the locative verb itself.
  if (locativeSentence(claim, page.text)) return null;
  if (leadPlaces.length) {
    return {
      status: 'contradicted',
      evidence: lead,
      source_title: page.title,
      place_in_source: pagePlaces.join('; ') || leadPlaces.join('; '),
      notes: []
    };
  }
  return null;
}

async function wikiSearch(q, limit = 3) {
  const r = await fetch(`https://en.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(q.slice(0, 250))}&limit=${limit}`, { headers: UA, signal: AbortSignal.timeout(2500) });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.pages || []).map(p => p.title);
}
async function wikiText(title) {
  const r = await fetch(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exlimit=1&redirects=1&format=json&titles=${encodeURIComponent(title)}`, { headers: UA, signal: AbortSignal.timeout(3000) });
  if (!r.ok) return null;
  const j = await r.json();
  const pg = Object.values(j?.query?.pages || {})[0];
  return pg?.extract ? { title: pg.title || title, text: pg.extract } : null;
}

/** True when the text reads like a checkable factual statement (has a named entity and a date/number/superlative). */
export function looksLikeFactualClaim(text) {
  const t = parseClaim(text);
  if (t.length < 15 || t.length > 600) return false;
  const hasFact = /\b(?:1[0-9]{3}|20[0-9]{2})\b|\b\d[\d,.]*\s*(?:%|percent|million|billion|km|miles?|meters?|metres?|feet|ft|years?|people|residents)\b|\b(?:capital|largest|tallest|longest|highest|smallest|first|founded|born|died|invented|discovered|wrote|opened|built|located|currently|located)\b/i.test(t);
  return hasFact && capitalSpans(t).length > 0;
}

/**
 * A sentence supports a claim only when it carries the claim's own distinctive words. Overlap used
 * to count title words as hits, so every sentence in an article inherited the article's subject and
 * "the Great Wall is located in Brazil" was supported by a sentence about Inner Mongolia.
 */
export function coversClaim(x) {
  if (!x) return false;
  if (!x.ownTotal) return x.overlap >= 0.7;
  return x.own >= Math.min(2, x.ownTotal) && x.own / x.ownTotal >= 0.6;
}

export async function checkFactualClaim(text) {
  const claim = parseClaim(text);
  const spans = capitalSpans(claim);
  const locative = locativeClaim(claim);
  const queries = [...new Set([locative?.subject, spans[0], spans.slice(0, 2).join(' '), claim].filter(Boolean))].slice(0, 3);
  let titles = [];
  try {
    const lists = await Promise.all(queries.map(q => wikiSearch(q, 3).catch(() => [])));
    titles = [...new Set(lists.flatMap((l, i) => (i === 0 ? l.slice(0, 2) : l.slice(0, 1))))].slice(0, 3);
  } catch {}
  if (!titles.length) return { status: 'no_source', claim };
  const pages = (await Promise.all(titles.map(t => wikiText(t).catch(() => null)))).filter(Boolean);
  if (!pages.length) return { status: 'no_source', claim };

  const loc = locativeVerdict(claim, pages);
  if (loc) return { claim, ...loc };

  const claimWords = wordsOf(claim);
  const claimDates = normDates(claim);
  const claimYears = yearsOf(claim);
  const claimDur = durations(claim);
  const scored = [];
  for (const p of pages) {
    const titleWords = wordsOf(p.title);
    const sentences = sentencesOf(p.text);
    for (const s of sentences) {
      const sw = wordsOf(s);
      let hit = 0, own = 0, ownTotal = 0;
      for (const w of claimWords) {
        const isTitle = titleWords.has(w);
        if (!isTitle) ownTotal++;
        if (sw.has(w) || isTitle) hit++;
        if (!isTitle && sw.has(w)) own++;
      }
      const overlap = claimWords.size ? hit / claimWords.size : 0;
      scored.push({ page: p.title, sentence: s.slice(0, 400), overlap, hit, own, ownTotal, dates: normDates(s), years: yearsOf(s) });
    }
  }
  scored.sort((a, b) => b.overlap - a.overlap || b.hit - a.hit);
  const cands = scored.filter(x => x.overlap >= 0.34 && x.hit >= 2 && (x.ownTotal === 0 || x.own >= 1));
  const top = cands.slice(0, 12);
  const fullText = pages.map(p => p.text).join('\n');
  const allDates = normDates(fullText);
  const allYears = yearsOf(fullText);

  const result = { claim, source_title: top[0]?.page || pages[0].title, source_url: '', evidence: top[0]?.sentence || '', status: 'unverified', notes: [] };
  const setSource = (title) => { result.source_title = title; result.source_url = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`; };
  setSource(result.source_title);

  const matchSentence = cands.find(x => [...claimDates].some(d => x.dates.has(d))) || (!claimDates.size ? cands.find(x => [...claimYears].some(y => x.years.has(y))) : null);
  const primary = claimDates.size ? 'date' : claimYears.size ? 'year' : null;
  const durMiss = [];
  const topYears = [...claimYears, ...[...claimDates].map(d => d.split(' ')[2])].map(Number);
  const endYear = topYears.length ? Math.max(...topYears) : null;
  for (const c of claimDur) {
    const exact = durations(fullText).some(d => d.unit === c.unit && Math.abs(d.n - c.n) < 1e-9);
    let derived = false;
    if (!exact && c.unit === 'year' && endYear) {
      const noun = (claim.slice(claim.indexOf(c.text) + c.text.length).match(/^\s*(?:of\s+)?([a-z]+)/i) || [])[1];
      const lo = endYear - c.n - 1, hi = endYear - c.n;
      derived = scored.some(x => (!noun || x.sentence.toLowerCase().includes(noun.toLowerCase().slice(0, 6))) && [...x.years].some(y => Number(y) >= lo && Number(y) <= hi) && x.overlap >= 0.2);
    }
    if (!exact && !derived) durMiss.push(c.text);
  }

  if (matchSentence) {
    result.status = durMiss.length ? 'partially_supported' : 'supported';
    result.evidence = matchSentence.sentence;
    setSource(matchSentence.page);
    if (durMiss.length) result.notes.push(`"${durMiss.join('", "')}" is not stated in the source`);
  } else if (primary) {
    const claimYearStrs = [...claimYears, ...topYears.map(String)];
    const diff = cands.filter(x => x.ownTotal > 0 && x.own / x.ownTotal >= 0.5 && x.years.size && !claimYearStrs.some(y => x.years.has(y)))
      .sort((a, b) => (b.own / b.ownTotal) - (a.own / a.ownTotal) || b.hit - a.hit)[0];
    if (diff) {
      result.status = 'contradicted';
      result.evidence = diff.sentence;
      setSource(diff.page);
    } else if (primary === 'date' && [...claimDates].some(d => allDates.has(d))) {
      result.status = 'partially_supported';
    }
  } else if (top.length && coversClaim(top[0])) {
    result.status = 'supported';
    result.evidence = top[0].sentence;
    setSource(top[0].page);
  }
  return result;
}

export function composeClaimAnswer(r) {
  const cite = r.source_url ? ` Source: Wikipedia, "${r.source_title}" (${r.source_url}).` : '';
  const ev = r.evidence ? ` Evidence: "${r.evidence.slice(0, 260)}"` : '';
  switch (r.status) {
    case 'supported':
      return { verdict: 'Verified', confidence: 0.9, text: `Verified: the claim "${r.claim}" is supported by the reference record.${ev}${cite}` };
    case 'partially_supported':
      return { verdict: 'Partially verified', confidence: 0.75, text: `Partially verified: the key dates in the claim "${r.claim}" match the reference record${r.notes.length ? `, but ${r.notes.join('; ')}` : ''}.${ev}${cite}` };
    case 'contradicted':
      return {
        verdict: 'Contradicted',
        confidence: 0.85,
        text: `Contradicted: the claim "${r.claim}" conflicts with the reference record${r.place_in_source ? `, which puts it at ${r.place_in_source}` : ''}.${ev}${cite}`
      };
    case 'no_source':
      return { verdict: 'Unverified', confidence: 0.4, text: `Unverified: no reference article could be retrieved to check the claim "${r.claim}".` };
    default:
      return { verdict: 'Unverified', confidence: 0.5, text: `Unverified: no reference passage matching the claim "${r.claim}" could be found to confirm or refute it.${cite}` };
  }
}

// ---------------------------------------------------------------------------------------------
// DELIVERY_WINDOW_VERIFY_GENERAL helpers
// ---------------------------------------------------------------------------------------------
function toMinutes(h, m, ap, fallbackAp) {
  let hh = Number(h);
  const mm = Number(m || 0);
  const a = (ap || fallbackAp || '').toLowerCase();
  if (a === 'pm' && hh < 12) hh += 12;
  if (a === 'am' && hh === 12) hh = 0;
  return hh * 60 + mm;
}
const fmt = (min) => {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${ap}`;
};

export function parseWindows(q) {
  const out = [];
  const re = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|—|to|until|and)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/gi;
  // "2026-12-22" is a date; its hyphens must not read as a 12:00–22:00 window.
  const dateSpans = [];
  const dre = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g;
  let dm;
  while ((dm = dre.exec(q))) dateSpans.push([dm.index, dm.index + dm[0].length]);
  let m;
  while ((m = re.exec(q))) {
    if (dateSpans.some(([ds, de]) => m.index < de && m.index + m[0].length > ds)) continue;
    const a1 = m[3] ? m[3].replace(/\./g, '') : '';
    const a2 = m[6] ? m[6].replace(/\./g, '') : '';
    if (!a1 && !a2 && !m[2] && !m[5] && Number(m[4]) > 24) continue;
    const start = toMinutes(m[1], m[2], a1, a2);
    let end = toMinutes(m[4], m[5], a2, a1);
    let s = start;
    if (!a1 && !a2 && end <= s && Number(m[4]) < 12) end += 12 * 60;
    if (a2 && !a1 && s > end) s -= 12 * 60;
    if (end <= s) continue;
    out.push({ start: s, end, text: `${fmt(s)}–${fmt(end)}` });
  }
  return out;
}

export function parseTimes(q, excludeSpans = []) {
  const out = [];
  const re = /\b(?:at|around|by|arrived?|delivered|delivery|scheduled|drop(?:ped)?(?:\s*off)?|eta|dispatch(?:ed)?|picked up)\s*(?:at|:)?\s*(?:\d{4}-\d{2}-\d{2}\s+)?(\d{1,2})(?::(\d{2}))\s*(am|pm)?|\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi;
  let m;
  while ((m = re.exec(q))) {
    const h = m[1] || m[4], mi = m[2] || m[5], ap = m[3] || m[6];
    out.push({ min: toMinutes(h, mi, ap, ''), text: m[0].trim(), index: m.index });
  }
  return out.filter(t => !excludeSpans.some(([s, e]) => t.index >= s && t.index <= e));
}

export function nextWeekday(name, base = new Date()) {
  const idx = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(String(name).toLowerCase());
  if (idx < 0) return null;
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  let add = (idx - d.getUTCDay() + 7) % 7;
  if (add === 0) add = 7;
  d.setUTCDate(d.getUTCDate() + add);
  return d;
}

export function analyzeDeliveryWindow(q, params = {}) {
  const windows = parseWindows(q);
  const dayMatch = q.match(/\b(?:next\s+|this\s+|on\s+)?(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i);
  const dateMatch = q.match(/\b\d{4}-\d{2}-\d{2}\b/);
  const sig = /\b(?:no\s+signature|signature\s+not\s+required|without\s+signature)\b/i.test(q) ? false : /\b(?:signature\s+required|adult\s+signature|sign(?:ed)?\s+for|id\s+required)\b/i.test(q) ? true : null;
  const orderId = (q.match(/#\s?([A-Z0-9][A-Z0-9-]{3,})/i) || q.match(/\border\s+(?:id\s+|number\s+|no\.?\s*)?(\d{3,})\b/i) || q.match(/\border\s+(?:id\s+|number\s+|no\.?\s*)?([A-Z0-9][A-Z0-9-]{4,})\b/i) || [])[1] || null;
  const carrier = String(params.carrier || '').replace(/<nil>|null|undefined/gi, '').trim() || (q.match(/\b(FedEx|UPS|USPS|DHL|OnTrac|Amazon Logistics|XPO|Old Dominion|Estes)\b/i) || [])[1] || null;
  const route = String(params.route || '').trim() || (q.match(/\bfrom\s+([A-Z][\w .,]+?)\s+to\s+([A-Z][\w .,]+?)(?=\s+(?:scheduled|on|for|next|with|by|via)\b|[?.,]|$)/)?.slice(1, 3).join(' to ') || null);
  const when = dateMatch ? dateMatch[0] : dayMatch ? (() => { const d = /\bnext\b/i.test(dayMatch[0]) || !/\bon\b|\bthis\b/i.test(dayMatch[0]) ? nextWeekday(dayMatch[1]) : nextWeekday(dayMatch[1]); return d ? `${dayMatch[1]} ${d.toISOString().slice(0, 10)}` : dayMatch[1]; })() : null;
  const spans = [];
  const wre = /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|—|to|until|and)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?\b/gi;
  let mm;
  while ((mm = wre.exec(q))) spans.push([mm.index, mm.index + mm[0].length]);
  const times = parseTimes(q, spans);
  return { windows, times, signature: sig, orderId, carrier, route, when };
}

export function composeDeliveryAnswer(a) {
  const ctx = [a.orderId ? `order ${a.orderId}` : null, a.route ? `route ${a.route}` : null, a.carrier ? `carrier ${a.carrier}` : null, a.when ? `date ${a.when}` : null].filter(Boolean).join(', ');
  const sigTxt = a.signature === true ? 'A signature is required.' : a.signature === false ? 'No signature is required.' : 'No signature requirement is stated.';
  if (a.windows.length && a.times.length) {
    const w = a.windows[0], t = a.times[0];
    const inside = t.min >= w.start && t.min <= w.end;
    const gap = inside ? 0 : (t.min < w.start ? w.start - t.min : t.min - w.end);
    const drift = inside ? '' : ` (${gap} minutes ${t.min < w.start ? 'before the window opens' : 'after the window closes'})`;
    return { verdict: inside ? 'Within window' : 'Outside window', ok: true, confidence: 0.92, text: `${inside ? 'Yes, the delivery falls inside the window' : 'No, the delivery falls outside the window'}: ${fmt(t.min)} versus the ${w.text} appointment window${drift}${ctx ? ` (${ctx})` : ''}. ${sigTxt}`, inside };
  }
  if (a.windows.length) {
    const w = a.windows[0];
    return { verdict: 'Window stated', ok: true, confidence: 0.85, text: `The stated delivery appointment window is ${w.text}${ctx ? ` (${ctx})` : ''}. ${sigTxt} No actual delivery time was supplied, so adherence to the window cannot be checked.` };
  }
  if (a.times.length) {
    return { verdict: 'No window to check', ok: true, confidence: 0.55, text: `No delivery appointment window is stated, so the ${fmt(a.times[0].min)} delivery cannot be checked against a window${ctx ? ` (${ctx})` : ''}. ${sigTxt}` };
  }
  return { verdict: 'Window not confirmed', ok: true, confidence: 0.55, text: `The delivery appointment window and signature requirement${a.orderId ? ` for order ${a.orderId}` : ''} cannot be confirmed: no stated window, carrier booking record or tracking data is available${ctx ? ` (${ctx})` : ''}. ${sigTxt} Confirm the appointment slot with the carrier${a.carrier ? ` (${a.carrier})` : ''} or the booking system of record.` };
}
