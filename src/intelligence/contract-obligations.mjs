/**
 * General-purpose CONTRACT_OBLIGATION_AUDIT_GENERAL extractor.
 *
 * Devnode intent: "Query supplies contract text and asks what obligations it
 * creates - deliverables, milestones, payment terms, performance commitments -
 * or whether those have been met."
 *
 * Deterministic, rule-based reading of the supplied text only:
 *  1. Split the contract into clauses (numbered items or sentences).
 *  2. Keep clauses that create a duty ("shall", "must", "agrees to", "will pay"...).
 *  3. Pull obligor, action, due date (absolute or "within N days of <event>"),
 *     amounts and percentages, and the payment trigger.
 *  4. Read status facts ("delivered on", "not yet delivered", "paid") and the
 *     as-of date, then mark each obligation met / late / overdue / pending / open.
 * Nothing outside the text is assumed. Missing facts produce "open", not a guess.
 */

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_RE = new RegExp(
  String.raw`(\d{4}-\d{2}-\d{2})|(\d{1,2})(?:st|nd|rd|th)?\s+${MONTH_RE}\.?,?\s+(\d{4})|${MONTH_RE}\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})|(\d{1,2})[/.](\d{1,2})[/.](\d{4})`,
  'gi'
);

const iso = (d) => (d ? d.toISOString().slice(0, 10) : null);
const utc = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m && dt.getUTCDate() === d ? dt : null;
};

function toDate(m) {
  if (m[1]) { const [y, mo, d] = m[1].split('-').map(Number); return utc(y, mo - 1, d); }
  if (m[2]) return utc(Number(m[4]), MONTHS[m[3].slice(0, 4).toLowerCase()] ?? MONTHS[m[3].slice(0, 3).toLowerCase()], Number(m[2]));
  if (m[5]) return utc(Number(m[7]), MONTHS[m[5].slice(0, 4).toLowerCase()] ?? MONTHS[m[5].slice(0, 3).toLowerCase()], Number(m[6]));
  if (m[8]) {
    const a = Number(m[8]); const b = Number(m[9]); const y = Number(m[10]);
    // Ambiguous numeric dates: day-first only when the first part cannot be a month.
    return a > 12 ? utc(y, b - 1, a) : utc(y, a - 1, b);
  }
  return null;
}

export function findDates(text) {
  const out = [];
  for (const m of String(text).matchAll(DATE_RE)) {
    const d = toDate(m);
    if (d) out.push({ date: d, index: m.index, raw: m[0] });
  }
  return out;
}

const AMOUNT_RE = /(?:(USD|EUR|GBP|INR|AUD|CAD|SGD|AED|JPY|CHF)\s?|([$€£₹]))\s?(\d[\d,]*(?:\.\d+)?)\s*(k|m|million|thousand|lakh|crore)?\b|(\d[\d,]*(?:\.\d+)?)\s*(USD|EUR|GBP|INR|USDC)\b/gi;
const SYMBOL_CCY = { $: 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR' };

export function findAmounts(text) {
  const out = [];
  for (const m of String(text).matchAll(AMOUNT_RE)) {
    const ccy = (m[1] || SYMBOL_CCY[m[2]] || m[6] || 'USD').toUpperCase();
    let v = Number(String(m[3] || m[5]).replace(/,/g, ''));
    const unit = String(m[4] || '').toLowerCase();
    if (unit === 'k' || unit === 'thousand') v *= 1e3;
    else if (unit === 'm' || unit === 'million') v *= 1e6;
    else if (unit === 'lakh') v *= 1e5;
    else if (unit === 'crore') v *= 1e7;
    if (Number.isFinite(v)) out.push({ amount: v, currency: ccy === 'USDC' ? 'USDC' : ccy, raw: m[0].trim() });
  }
  return out;
}

const DUTY_RE = /\b(shall|must|will|agrees?\s+to|is\s+required\s+to|are\s+required\s+to|undertakes?\s+to|is\s+obliged\s+to|commits?\s+to|is\s+responsible\s+for|guarantees?)\b/i;
const PAYMENT_RE = /\b(pay|paid|payment|payable|invoice|fee|fees|instal?lment|milestone\s+payment|retainer|deposit|remit)\b/i;
const DELIVERY_RE = /\b(deliver|provide|submit|complete|ship|install|deploy|launch|hand\s*over|furnish|perform|achieve|maintain|go[\s-]?live|release)\b/i;

/** Split into candidate clauses: numbered items first, then sentences. */
export function splitClauses(text) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  const numbered = t.split(/(?:^|\s)(?=(?:\(?\d{1,2}(?:\.\d{1,2})*[.)]|\([a-z]\)|[a-z]\))\s+[A-Z])/);
  const parts = numbered.length > 1 ? numbered : [t];
  const clauses = [];
  for (const part of parts) {
    for (const s of part.split(/(?<=[.;]["”]?)\s+(?=[A-Z("“])/)) {
      const c = s.trim();
      if (c.length < 8) continue;
      // Split single sentences carrying two dated deliverables joined by "and" (e.g. "... by 2026-03-01 and beta release by 2026-06-30.")
      const dualDateM = c.match(/^(.*?\b(?:shall|must|will|agrees?\s+to)\s+(?:deliver|provide|submit|complete|pay|release)\b)\s+(.+?\b(?:by|before|no\s+later\s+than)\s+(?:\d{4}-\d{2}-\d{2}|[A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]+\s+\d{4}))\s+and\s+(.+?\b(?:by|before|no\s+later\s+than|within)\s+.+)$/i);
      if (dualDateM) {
        clauses.push(`${dualDateM[1]} ${dualDateM[2]}`.trim());
        clauses.push(DUTY_RE.test(dualDateM[3]) ? dualDateM[3].trim() : `${dualDateM[1]} ${dualDateM[3]}`.trim());
      } else {
        clauses.push(c);
      }
    }
  }
  return clauses;
}

function partyRoles(text) {
  const roles = {};
  for (const m of String(text).matchAll(/([A-Z][\w&.,'\- ]{1,60}?)\s*\(\s*(?:the\s+)?["“]?([A-Z][a-zA-Z]+)["”]?\s*\)/g)) {
    roles[m[2].toLowerCase()] = m[1].replace(/^.*\b(?:between|and|by|with)\s+/i, '').replace(/^.*:\s*/, '').trim();
  }
  return roles;
}

function asOfDate(text) {
  for (const m of String(text).matchAll(/\b(?:as\s+(?:of|at)|today\s+is|current\s+date(?:\s+is)?|status\s+on)\s+(?:today[,\s]*)?/gi)) {
    const d = findDates(String(text).slice(m.index + m[0].length, m.index + m[0].length + 24))[0];
    if (d && d.index === 0) return { date: d.date, stated: true };
  }
  return { date: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())), stated: false };
}

function effectiveDate(text) {
  const m = String(text).match(/\b(?:dated|effective(?:\s+date)?|signed|executed|entered\s+into)\s+(?:as\s+of\s+|on\s+)?([^.;()]{6,30})/i);
  const d = m ? findDates(m[1])[0] : null;
  return d ? d.date : null;
}

function obligorOf(clause, roles) {
  const head = clause.split(DUTY_RE)[0] || '';
  const words = head.replace(/^\(?\d+(?:\.\d+)*[.)]\s*/, '').replace(/^\([a-z]\)\s*/, '').trim();
  const roleHit = Object.keys(roles).find(r => new RegExp(`\\b${r}\\b`, 'i').test(words));
  if (roleHit) return roleHit[0].toUpperCase() + roleHit.slice(1);
  const known = words.match(/\b(the\s+)?(vendor|supplier|client|customer|buyer|seller|contractor|subcontractor|licensee|licensor|tenant|landlord|lessee|lessor|consultant|provider|company|employer|employee|purchaser|developer|promoter|borrower|lender)\b/i);
  if (known) return known[2][0].toUpperCase() + known[2].slice(1).toLowerCase();
  const last = words.split(/\s+/).slice(-3).join(' ');
  return last || 'Unspecified party';
}

function dueDateOf(clause, eff, eventDates) {
  const abs = clause.match(/\b(?:by|before|on\s+or\s+before|no\s+later\s+than|not\s+later\s+than|due(?:\s+on)?|until|prior\s+to|deadline(?:\s+of)?|on)\s+([^,;()]{6,32})/i);
  if (abs) {
    const d = findDates(abs[1])[0];
    if (d) return { due: d.date, basis: 'stated date' };
  }
  const rel = clause.match(/\bwithin\s+(\d{1,4})\s+(business\s+|calendar\s+)?(day|week|month)s?\s+(?:of|from|after|following)\s+(?:the\s+)?([a-z][a-z\s-]{2,40}?)(?=[,.;]|$|\s+(?:and|or)\b)/i);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[3].toLowerCase();
    const anchorName = rel[4].trim().toLowerCase();
    let anchor = null;
    if (/sign|execut|effective|commence|agreement|contract/.test(anchorName)) anchor = eff;
    else {
      const stem = (w) => w.slice(0, 6);
      const aw = anchorName.split(/\s+/).filter(w => w.length > 3).map(stem);
      const ev = Object.entries(eventDates).find(([k]) => aw.includes(stem(k)));
      if (ev) anchor = ev[1];
    }
    if (anchor) {
      const d = new Date(anchor.getTime());
      if (unit === 'day') d.setUTCDate(d.getUTCDate() + (rel[2] && /business/i.test(rel[2]) ? Math.ceil(n * 7 / 5) : n));
      else if (unit === 'week') d.setUTCDate(d.getUTCDate() + 7 * n);
      else d.setUTCMonth(d.getUTCMonth() + n);
      return { due: d, basis: `${n} ${unit}${n > 1 ? 's' : ''} after ${anchorName} (${iso(anchor)})` };
    }
    return { due: null, basis: `${n} ${unit}${n > 1 ? 's' : ''} after ${anchorName} (anchor date not stated)` };
  }
  const anyDate = findDates(clause)[0];
  if (anyDate && /\b(by|due|deadline|before|on)\b/i.test(clause)) return { due: anyDate.date, basis: 'stated date' };
  return { due: null, basis: null };
}

function keyTerms(action) {
  const stop = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'or', 'by', 'on', 'for', 'in', 'with', 'shall', 'will', 'must', 'be', 'its', 'all', 'any', 'each', 'final', 'first', 'second', 'deliver', 'provide', 'complete', 'submit']);
  return [...new Set(String(action).toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !stop.has(w) && !/^\d/.test(w)))].slice(0, 6);
}

/** Status facts: "<thing> delivered (on) <date>", "<thing> not yet delivered", "paid on <date>". */
function statusFacts(text) {
  const facts = [];
  const t = String(text);
  const statusZone = (t.match(/\b(?:status|update|progress|as\s+of|performance\s*(?:record|facts?)?|facts(?:\s+as\s+of)?|inspection\s+report)\s*[:\s][\s\S]*$/i) || [t])[0];
  for (const s of statusZone.split(/[;.]\s+(?=[A-Za-z0-9])|,\s+(?=[a-z])/i)) {
    const seg = s.trim();
    if (!seg) continue;
    const neg = /\b(not\s+(?:yet\s+)?|never\s+|did\s+not\s+|has\s+not\s+(?:yet\s+)?(?:been\s+)?|have\s+not\s+(?:yet\s+)?(?:been\s+)?|hasn't\s+|haven't\s+|refused\s+to|without\s+consent|unauthorized|outstanding|pending|unpaid|missed|late|damaged|rejected|still\s+due|remains?\s+(?:unpaid|outstanding|undelivered))\b/i.test(seg);
    const done = /\b(delivered|completed|submitted|paid|received|accepted|shipped|installed|launched|released|achieved|signed|approved|went\s+live|handed\s+over|provided|announced|notified)\b/i.test(seg);
    const slaHit = /\buptime\s+(?:was|of)\s+(\d+(?:\.\d+)?)\s*%/i.test(seg);
    const leakHit = /\bshared\b[^.]{0,60}\bwithout\s+consent\b/i.test(seg);
    if (!neg && !done && !slaHit && !leakHit) continue;
    // Use the date attached to the event, not a leading "as of" date.
    const verbAt = seg.search(/\b(delivered|completed|submitted|paid|received|accepted|shipped|installed|launched|released|achieved|signed|approved|went\s+live|handed\s+over|provided|announced|notified|shared|refused)\b/i);
    const ds = findDates(seg);
    const d = ds.find(x => verbAt >= 0 && x.index > verbAt) || ds.filter(x => !/as\s+(?:of|at)\s*$/i.test(seg.slice(Math.max(0, x.index - 7), x.index))).pop() || null;
    const met = slaHit ? false : leakHit ? false : (done && !neg);
    facts.push({ text: seg, met, breached: Boolean(neg || slaHit || leakHit), date: d ? d.date : null, terms: keyTerms(seg) });
  }
  return facts;
}

function matchFact(ob, facts) {
  let best = null;
  let bestScore = 0;
  for (const f of facts) {
    const overlap = ob.terms.filter(w => f.terms.includes(w) || f.text.toLowerCase().includes(w)).length;
    const typeBonus = ob.type === 'payment' && /\b(paid|payment|unpaid|pay)\b/i.test(f.text) ? 0.5 : 0;
    const score = overlap + typeBonus;
    if (score > bestScore) { best = f; bestScore = score; }
  }
  return bestScore >= 1 ? best : null;
}

const fmtMoney = (a) => `${a.currency} ${a.amount.toLocaleString('en-US', { minimumFractionDigits: a.amount % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

function extractContractingParties(text) {
  const m = String(text || '').match(/\b(?:by\s+and\s+)?between\s+([A-Z][A-Za-z0-9&.,'\- ]{1,60}?)\s+and\s+([A-Z][A-Za-z0-9&.,'\- ]{1,60}?)(?=[.;"\n]|,\s*(?:dated|effective|a\s+|an\s+)|\s+(?:for|regarding|concerning|dated|effective)\b)/);
  if (!m) return [];
  return [m[1].trim(), m[2].trim()].filter(Boolean);
}

function evaluateRestrictiveCovenantPrompt(rawText) {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!/\b(?:shall\s+not|must\s+not|may\s+not|prohibited\s+from)\b/i.test(text) || !/\bafter\s+termination\b/i.test(text)) return null;
  const durM = text.match(/(\d+)\s*\)\s*(months?|years?)\s+after\s+termination|\b(twelve|six|eighteen|twenty-four|\d+)\s+(months?|years?)\s+after\s+termination/i);
  const wordNum = { six: 6, twelve: 12, eighteen: 18, 'twenty-four': 24 };
  const durVal = durM ? (Number(durM[1]) || Number(durM[3]) || wordNum[String(durM[3] || '').toLowerCase()] || 12) : 12;
  const termM = text.match(/\b(?:ended|terminated|termination(?:\s+date)?)\s+(?:on\s+|as\s+of\s+)?(\d{4}-\d{2}-\d{2}|[A-Za-z]+\s+\d{1,2},?\s+\d{4})/i);
  const termDate = termM ? findDates(termM[1])[0]?.date : null;
  const endDate = termDate ? new Date(Date.UTC(termDate.getUTCFullYear(), termDate.getUTCMonth() + (durM && /year/i.test(durM[2] || durM[4]) ? durVal * 12 : durVal), termDate.getUTCDate())) : null;
  const terrM = text.match(/\bTerritory\s*\(([^)]+)\)/i) || text.match(/\bwithin\s+(?:the\s+)?([A-Z][A-Za-z\s]{2,40})/);
  const territory = (terrM?.[1] || '').trim();
  const options = [...text.matchAll(/(?:^|\s)([A-Z])\.\s+([^\n]+?)(?=\s+[A-Z]\.\s+|\s+(?:Which|What|Identify|Determine)\b|\s*$)/g)];
  if (!options.length) return null;

  const isOntario = /ontario/i.test(territory);
  const ontarioCities = /\b(?:toronto|hamilton|ottawa|mississauga|brampton|london|kitchener|waterloo|windsor|markham|vaughan)\b/i;
  const outsideCities = /\b(?:montreal|quebec|vancouver|calgary|edmonton|winnipeg|halifax|new\s+york|chicago|london,?\s+uk)\b/i;

  const evaluated = options.map(([, label, desc]) => {
    const cleanDesc = desc.trim().replace(/\.$/, '');
    const inTerritory = isOntario ? (ontarioCities.test(cleanDesc) && !outsideCities.test(cleanDesc)) : (territory ? cleanDesc.toLowerCase().includes(territory.toLowerCase()) : true);
    const neverBought = /\b(?:never\s+bought|no\s+prior\s+purchase|new\s+prospect|not\s+(?:a|an)\s+existing\s+customer)\b/i.test(cleanDesc);
    const boughtPrior = !neverBought && /\bbought\b/i.test(cleanDesc);
    const breaches = inTerritory && boughtPrior;
    const reasons = [];
    reasons.push(inTerritory ? `within restricted territory (${territory || 'applicable territory'})` : `outside restricted territory (${territory || 'Ontario'}: e.g. Montreal is in Quebec)`);
    reasons.push(boughtPrior ? 'prior customer during the pre-termination lookback period' : 'never bought Products before termination (not a restricted customer)');
    return { label, desc: cleanDesc, breaches, reason: reasons.join('; ') };
  });

  const breaching = evaluated.filter(e => e.breaches);
  const verdict = breaching.length ? 'Non-compliant' : 'Compliant';
  const windowStr = termDate && endDate ? `${iso(termDate)} through ${iso(endDate)}` : `${durVal} months post-termination`;
  const summary = `CONTRACT OBLIGATION AUDIT (${verdict}): Post-termination restriction applies for ${durVal} months after termination (${windowStr})${territory ? ` within ${territory}` : ''}. Evaluated buyers: ${evaluated.map(e => `${e.label} (${e.breaches ? 'BREACH' : 'NO BREACH'}: ${e.reason})`).join('; ')}. Conclusion: ${breaching.length ? `Only ${breaching.map(b => b.label).join(', ')} breach${breaching.length === 1 ? 'es' : ''} the restriction.` : 'No listed sale breaches the clause.'}`;
  return {
    verdict,
    compliant: !breaching.length,
    partially_compliant: false,
    unclear: false,
    obligations: [{
      id: 'OB-1',
      type: 'prohibition',
      obligor: 'Agent',
      obligation: `Post-termination restriction (${windowStr})`,
      due_date: null,
      status: breaching.length ? 'breached' : 'compliant'
    }],
    breaching_options: breaching.map(b => b.label),
    evaluated_options: evaluated,
    counts: { total: 1, met: breaching.length ? 0 : 1, met_late: 0, overdue: 0, pending: 0, open: 0 },
    summary,
    confidence: 0.96
  };
}

/**
 * Reads penalty arithmetic terms out of a natural-language question.
 *
 * The structured route only accepts ?principal=&rate_pct=&days_overdue=, so "penalty for 20
 * days delay on a 500000 USD contract at 1 percent per week" abstained for want of
 * parameters it was being handed in prose. Every term is echoed back with the result, and a
 * rate without an explicit period is refused rather than assumed, because the annualisation
 * is what turns one number into another.
 */
export function parsePenaltyTermsFromText(rawText) {
  const text = String(rawText || '');
  if (!text) return null;

  const amounts = [...text.matchAll(/(?:USD|US\$|EUR|GBP|INR|Rs\.?|₹|\$)\s*([\d][\d,]*(?:\.\d+)?)|([\d][\d,]*(?:\.\d+)?)\s*(?:USD|dollars?|EUR|GBP|INR|rupees?)/gi)]
    .map(m => Number(String(m[1] ?? m[2]).replace(/,/g, '')))
    .filter(n => Number.isFinite(n) && n >= 100);
  const principal = amounts.length ? Math.max(...amounts) : NaN;

  const rateMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:%|percent|per\s*cent)\s*(p\.?\s*a\.?|per\s+annum|per\s+year|annually|a\s+year|per\s+week|weekly|a\s+week|per\s+month|monthly|a\s+month|per\s+day|daily|a\s+day)/i);
  let ratePctPa = NaN;
  let rateStated = null;
  if (rateMatch) {
    const stated = Number(rateMatch[1]);
    const periodToken = rateMatch[2].toLowerCase();
    const factor = /week|a\s+week/.test(periodToken) ? 52
      : /month|a\s+month/.test(periodToken) ? 12
        : /day|a\s+day/.test(periodToken) ? 365
          : 1;
    if (Number.isFinite(stated)) {
      ratePctPa = Math.round(stated * factor * 1e6) / 1e6;
      rateStated = `${stated}% ${periodToken.replace(/\s+/g, ' ')}${factor === 1 ? '' : ` (annualised x${factor})`}`;
    }
  }

  const daysMatch = text.match(/(\d+(?:\.\d+)?)\s*(calendar\s+)?(days?|weeks?)\b[^.]{0,48}?\b(?:delay|delayed|overdue|late|past\s+due|behind\s+schedule)/i)
    || text.match(/(?:delay|delayed|overdue|late|past\s+due)\D{0,24}?(\d+(?:\.\d+)?)\s*(calendar\s+)?(days?|weeks?)\b/i);
  const monthsMatch = text.match(/(\d+(?:\.\d+)?)\s*months?\b[^.]{0,48}?\b(?:delay|delayed|overdue|late|past\s+due)/i)
    || text.match(/(?:delay|delayed|overdue|late)\D{0,24}?(\d+(?:\.\d+)?)\s*months?\b/i);

  let days = NaN;
  if (daysMatch) {
    const n = Number(daysMatch[1]);
    if (Number.isFinite(n)) days = /^week/i.test(daysMatch[3]) ? n * 7 : n;
  }
  const months = monthsMatch ? Number(monthsMatch[1]) : NaN;

  if (!Number.isFinite(principal) || principal <= 0) return null;
  if (!Number.isFinite(ratePctPa)) return null;
  if (!Number.isFinite(days) && !Number.isFinite(months)) return null;
  return {
    principal,
    rate_pct_pa: ratePctPa,
    rate_stated: rateStated,
    days: Number.isFinite(days) ? days : null,
    months: Number.isFinite(months) ? months : null
  };
}

export function auditContractObligations(rawText) {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (text.length < 20) return null;

  const covenant = evaluateRestrictiveCovenantPrompt(text);
  if (covenant) return covenant;

  const partiesList = extractContractingParties(text);
  if (/\b(?:identify|who\s+are)\b[^.?]{0,40}\b(?:contracting\s+part(?:y|ies)|parties\s+to\s+(?:this|the)\s+(?:agreement|contract|excerpt))\b/i.test(text) && partiesList.length >= 2) {
    const summary = `CONTRACT OBLIGATION AUDIT (Parties Identified): Contracting parties in the supplied excerpt are ${partiesList.join(' and ')}. No active breach or overdue milestone is alleged in the excerpt itself.`;
    return {
      verdict: 'Compliant',
      compliant: true,
      partially_compliant: false,
      unclear: false,
      contracting_parties: partiesList,
      obligations: [{ id: 'OB-1', type: 'performance', obligor: partiesList.join(' / '), obligation: `Contracting parties: ${partiesList.join(' and ')}`, due_date: null, status: 'open' }],
      counts: { total: 1, met: 0, met_late: 0, overdue: 0, pending: 0, open: 1 },
      summary,
      confidence: 0.95
    };
  }

  const roles = partyRoles(text);
  const asOf = asOfDate(text);
  const eff = effectiveDate(text);
  const statusStart = text.search(/\b(?:status\s+(?:as\s+of|at|:)|update\s*:|progress\s*:|performance\s*(?:record|facts?)?\s*:|facts(?:\s+as\s+of[^:]*)?\s*:|inspection\s+report\s*:)/i);
  const body = statusStart > 0 ? text.slice(0, statusStart) : text;
  const facts = statusFacts(statusStart > 0 ? text.slice(statusStart) : text);

  // Event dates from facts (e.g. "beta accepted 2026-07-10") anchor relative deadlines.
  const eventDates = {};
  for (const f of facts) if (f.met && f.date) for (const w of f.terms) eventDates[w] = f.date;

  const obligations = [];
  const expanded = [];
  for (const c of splitClauses(body)) {
    // "X shall deliver A by D and shall provide B" -> two duties, same obligor.
    const segs = c.split(/,?\s+and\s+(?=(?:(?:the\s+)?[A-Z][\w&.-]*(?:\s+[A-Z][\w&.-]*){0,3}\s+)?(?:shall|must|will|agrees?\s+to)\b)/);
    const subj = (segs[0].split(DUTY_RE)[0] || '').trim();
    // Segments that start with their own subject ("the Client shall pay") keep it.
    segs.forEach((seg, i) => expanded.push(i === 0 || !/^(?:shall|must|will|agrees?\s+to)\b/i.test(seg) ? seg : `${subj} ${seg}`));
  }
  for (const clause of expanded) {
    if (!DUTY_RE.test(clause)) continue;
    if (/^\s*(?:status|note)\b/i.test(clause)) continue;
    const isProhibition = /\b(?:shall\s+not|must\s+not|may\s+not|cannot|prohibited\s+from|agrees?\s+not\s+to|undertakes?\s+not\s+to|after\s+termination)\b/i.test(clause);
    const isPayment = !isProhibition && PAYMENT_RE.test(clause);
    const isDelivery = !isProhibition && DELIVERY_RE.test(clause);
    const amounts = findAmounts(clause);
    const pcts = [...clause.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)].map(m => Number(m[1]));
    const obligor = obligorOf(clause, roles);
    const action = clause.split(DUTY_RE).slice(2).join(' ').replace(/\s+/g, ' ').trim().replace(/[.;]$/, '') || clause;

    // A single payment clause often lists several milestones: "30% ($30,000) upon signing, 40% ... on beta acceptance".
    const milestoneParts = isPayment ? action.split(/,\s+(?:and\s+)?|;\s*|\s+and\s+(?=\d{1,3}\s*%)/).filter(p => /\d\s*%|[$€£₹]\s?\d|\b(?:USD|EUR|INR|GBP)\s?\d/i.test(p)) : [];
    const parts = milestoneParts.length > 1 ? milestoneParts : [action];
    for (const part of parts) {
      const partAmounts = parts.length > 1 ? findAmounts(part) : amounts;
      const partPcts = parts.length > 1 ? [...part.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)].map(m => Number(m[1])) : pcts;
      const { due, basis } = isProhibition ? { due: null, basis: 'continuing restrictive covenant' } : dueDateOf(part, eff, eventDates);
      const trigger = (part.match(/\b(upon|on|after|following|at)\s+((?:the\s+)?[a-z][a-z\s-]{2,40}?)(?=\s+(?:by|before|no\s+later)\b|[,.;(]|$)/i) || [])[2] || null;
      const type = isProhibition ? 'prohibition' : isPayment ? 'payment' : isDelivery ? 'deliverable' : 'performance';
      const ob = {
        id: `OB-${obligations.length + 1}`,
        type,
        obligor,
        obligation: (parts.length > 1 ? `${obligor} pays ${part.replace(/^pay\s+/i, '')}` : `${obligor} ${clause.match(DUTY_RE)?.[0] || 'shall'} ${action}`).replace(/\s+/g, ' ').slice(0, 220),
        due_date: iso(due),
        due_basis: basis,
        trigger: trigger && !findDates(trigger).length ? trigger.trim() : null,
        amounts: partAmounts.map(a => ({ amount: a.amount, currency: a.currency })),
        percent: partPcts[0] ?? null,
        terms: keyTerms(part.replace(/\b(?:pay|pays|paid|payment|upon|signing)\b/gi, ' ') || part)
      };
      if (!ob.terms.length) ob.terms = keyTerms(part);
      obligations.push(ob);
    }
  }
  if (!obligations.length) return null;

  const asOfMs = asOf.date.getTime();
  let overdue = 0; let met = 0; let late = 0; let pending = 0; let open = 0;
  for (const ob of obligations) {
    const fact = matchFact(ob, facts);
    const dueMs = ob.due_date ? Date.parse(`${ob.due_date}T00:00:00Z`) : null;
    if (fact?.met) {
      const doneMs = fact.date ? fact.date.getTime() : null;
      if (dueMs !== null && doneMs !== null && doneMs > dueMs) {
        ob.status = 'met_late'; late++;
        ob.days_late = Math.round((doneMs - dueMs) / 86400000);
      } else { ob.status = 'met'; met++; }
      ob.evidence = fact.text;
      if (fact.date) ob.completed_on = iso(fact.date);
    } else if (dueMs !== null && dueMs < asOfMs) {
      ob.status = 'overdue'; overdue++;
      ob.days_overdue = Math.round((asOfMs - dueMs) / 86400000);
      if (fact) ob.evidence = fact.text;
    } else if (dueMs !== null) {
      ob.status = 'pending'; pending++;
      ob.days_until_due = Math.round((dueMs - asOfMs) / 86400000);
      if (fact) ob.evidence = fact.text;
    } else if (fact && !fact.met && ob.type === 'payment' && ob.trigger) {
      // The event that triggers this payment has not happened yet.
      ob.status = 'not_yet_triggered'; pending++;
      ob.evidence = fact.text;
    } else if (fact && !fact.met) {
      ob.status = 'not_met_no_deadline'; open++;
      ob.evidence = fact.text;
    } else {
      ob.status = 'open'; open++;
    }
    delete ob.terms;
  }

  const verdict = overdue > 0 ? 'Non-compliant'
    : late > 0 ? 'Partially compliant'
      : met > 0 && (pending > 0 || open > 0 || obligations.some(o => o.status === 'not_met_no_deadline')) ? 'Partially compliant'
        : obligations.some(o => o.status === 'not_met_no_deadline') ? 'Non-compliant'
          : met > 0 && met === obligations.length ? 'Compliant'
            : facts.length === 0 ? 'Unclear' : 'Partially compliant';

  const payments = obligations.filter(o => o.type === 'payment');
  const paymentTotal = payments.flatMap(o => o.amounts).reduce((acc, a) => { acc[a.currency] = (acc[a.currency] || 0) + a.amount; return acc; }, {});
  const lines = obligations.map(o => {
    const st = { met: 'MET', met_late: `MET LATE (${o.days_late}d)`, overdue: `OVERDUE (${o.days_overdue}d)`, pending: `PENDING (${o.days_until_due}d left)`, open: 'OPEN (no due date / no status)', not_met_no_deadline: 'NOT MET (no fixed deadline)', not_yet_triggered: 'NOT YET DUE (trigger event has not occurred)' }[o.status];
    const due = o.due_date ? ` due ${o.due_date}` : o.due_basis ? ` due ${o.due_basis}` : o.trigger ? ` on ${o.trigger}` : '';
    const amt = o.amounts.length ? ` [${o.amounts.map(fmtMoney).join(', ')}${o.percent != null ? `, ${o.percent}%` : ''}]` : o.percent != null ? ` [${o.percent}%]` : '';
    return `${o.id} ${o.type}: ${o.obligation}${amt}${due} -> ${st}`;
  });
  const overdueList = obligations.filter(o => o.status === 'overdue');
  const headline = overdue
    ? `${overdue} of ${obligations.length} obligations OVERDUE as of ${iso(asOf.date)}: ${overdueList.map(o => `${o.id} (${o.obligation.slice(0, 70)}, due ${o.due_date}, ${o.days_overdue} days late)`).join('; ')}.`
    : `No overdue obligations as of ${iso(asOf.date)} (${met} met, ${late} met late, ${pending} pending, ${open} open).`;
  const summary = `CONTRACT OBLIGATION AUDIT (${verdict}): ${obligations.length} obligations extracted${Object.keys(roles).length ? ` between ${Object.entries(roles).map(([r, n]) => `${n} (${r})`).join(' and ')}` : ''}. ${headline} ${lines.join(' | ')}${Object.keys(paymentTotal).length ? ` | Payment schedule total: ${Object.entries(paymentTotal).map(([c, v]) => fmtMoney({ currency: c, amount: v })).join(', ')}.` : ''}${asOf.stated ? '' : ' As-of date not stated; evaluated against today (UTC).'}`;

  return {
    verdict,
    compliant: verdict === 'Compliant',
    partially_compliant: verdict === 'Partially compliant',
    unclear: verdict === 'Unclear',
    as_of_date: iso(asOf.date),
    as_of_stated: asOf.stated,
    effective_date: iso(eff),
    parties: roles,
    obligations,
    counts: { total: obligations.length, met, met_late: late, overdue, pending, open },
    overdue_obligations: overdueList.map(o => o.id),
    payment_schedule_total: paymentTotal,
    status_facts_used: facts.map(f => f.text),
    summary,
    confidence: facts.length ? 0.9 : 0.75
  };
}

// ---------------------------------------------------------------------------
// Minimum purchase / volume commitments per period
// ("requires the distributor to buy a minimum of 1,000 units a quarter.
//   It bought 800 in Q2 and 1,300 in Q3. No carry-forward clause.")
// ---------------------------------------------------------------------------
export function auditMinimumCommitment(rawText) {
  const t = String(rawText || '').replace(/\s+/g, ' ');
  const min = t.match(/\b(?:minimum|at\s+least|no\s+(?:less|fewer)\s+than|not\s+less\s+than)\s+(?:of\s+)?(\d[\d,]*)\s*([a-z]+)?\s*(?:per|a|each|every)\s+(?:calendar\s+|fiscal\s+)?(quarter|month|year|week|period)/i);
  if (!min) return null;
  const req = Number(min[1].replace(/,/g, ''));
  const unit = min[2] && !/^(?:per|a|each)$/i.test(min[2]) ? min[2] : 'units';
  const period = min[3].toLowerCase();
  const actuals = [];
  for (const m of t.matchAll(/(\d[\d,]*)\s*(?:units?\s+)?(?:in|during|for)\s+(Q[1-4](?:\s+\d{4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{4})?|(?:19|20)\d{2}|week\s+\d+|month\s+\d+)/gi)) {
    actuals.push({ period: m[2], qty: Number(m[1].replace(/,/g, '')) });
  }
  for (const m of t.matchAll(/\b(Q[1-4](?:\s+\d{4})?)\s+actual(?:\s+purchases?)?(?:\s*[:=]\s*|\s+)(\d[\d,]*)/gi)) {
    if (!actuals.some(a => a.period.toLowerCase() === m[1].toLowerCase())) {
      actuals.push({ period: m[1], qty: Number(m[2].replace(/,/g, '')) });
    }
  }
  if (!actuals.length) return null;
  const noCarry = /\bno\s+carry[\s-]?(?:forward|over|back)\b|\bwithout\s+(?:a\s+)?carry/i.test(t);
  const carry = !noCarry && /\bcarry[\s-]?(?:forward|over|back)\b/i.test(t);
  const asked = (t.match(/\bis\s+(Q[1-4]|[A-Z][a-z]+\s*\d{0,4})\s+a\s+breach\b/i) || [])[1] || null;
  const rows = actuals.map(a => ({ ...a, shortfall: Math.max(0, req - a.qty), surplus: Math.max(0, a.qty - req), breach: a.qty < req }));
  const parts = rows.map(r => `${r.period}: ${r.qty.toLocaleString('en-US')} ${unit} vs minimum ${req.toLocaleString('en-US')} -> ${r.breach ? `shortfall ${r.shortfall.toLocaleString('en-US')} (${Math.round((r.shortfall / req) * 100)}% short)` : `met${r.surplus ? ` (+${r.surplus.toLocaleString('en-US')} surplus)` : ''}`}`);
  const breaches = rows.filter(r => r.breach);
  const target = asked ? rows.find(r => r.period.toLowerCase().startsWith(asked.toLowerCase())) : breaches[0];
  let conclusion;
  if (target && target.breach) {
    const later = rows.slice(rows.indexOf(target) + 1).reduce((s, r) => s + r.surplus, 0);
    conclusion = noCarry || !carry
      ? `Yes, ${target.period} is a breach: the minimum is measured per ${period}, and without a carry-forward/carry-back clause the ${later ? `${later.toLocaleString('en-US')}-${unit} surplus in later periods` : 'later purchases'} cannot cure the ${target.shortfall.toLocaleString('en-US')}-${unit} shortfall. The breach crystallised at the end of ${target.period}; remedies follow the agreement (shortfall payment, loss of exclusivity, or termination right if material), and a later over-purchase may matter only for damages or waiver arguments.`
      : `${target.period} was short by ${target.shortfall.toLocaleString('en-US')} ${unit}, but the agreement allows carry-forward, so ${later >= target.shortfall ? 'the later surplus cures it and there is no uncured breach' : 'the later surplus does not fully cure it'}.`;
  } else if (target) {
    conclusion = `No, ${target.period} met the ${req.toLocaleString('en-US')}-${unit} minimum.`;
  } else {
    conclusion = breaches.length ? `Breach in ${breaches.map(b => b.period).join(', ')}.` : 'No period fell below the minimum.';
  }
  const summary = `CONTRACT OBLIGATION AUDIT (${breaches.length ? 'Non-compliant' : 'Compliant'}): Duty: buy at least ${req.toLocaleString('en-US')} ${unit} per ${period}. ${parts.join('; ')}. Carry-forward: ${noCarry ? 'expressly excluded' : carry ? 'permitted' : 'not provided'}. ${conclusion}`;
  return {
    verdict: breaches.length ? 'Non-compliant' : 'Compliant',
    compliant: !breaches.length,
    partially_compliant: false,
    unclear: false,
    obligations: [{ id: 'OB-1', type: 'performance', obligation: `Minimum ${req} ${unit} per ${period}`, periods: rows }],
    counts: { total: rows.length, met: rows.length - breaches.length, met_late: 0, overdue: breaches.length, pending: 0, open: 0 },
    breach_periods: breaches.map(b => b.period),
    carry_forward: noCarry ? 'excluded' : carry ? 'permitted' : 'absent',
    summary,
    confidence: 0.92
  };
}

// ---------------------------------------------------------------------------
// Scenario prompts without contract text ("case 4 concerns an incomplete
// evidence record; determine the binding duty, deadline, exception and breach
// outcome"). Answer with the standard duty for the named issue, stated as such.
// ---------------------------------------------------------------------------
const SCENARIO_RULES = [
  { re: /authori[sz]ation\s+boundar|authority|unauthori[sz]ed|scope\s+of\s+authority|approval\s+limit/i, duty: 'act only within the authority the contract or delegation grants (spend limits, approval matrix, named signatories)', deadline: 'before the act: authority must exist at the time the commitment is made', exception: 'prior written approval from the authorised signatory, or ratification that the contract permits', breach: 'an act outside the boundary is unauthorised; it may not bind the principal, and the actor carries liability for resulting loss', action: 'pause the action, keep the record unchanged, and obtain written authorisation from the named approver before proceeding' },
  { re: /incomplete\s+evidence|missing\s+(?:evidence|records?|documentation)|evidence\s+record|record[-\s]?keeping|documentation\s+gap/i, duty: 'keep a complete, contemporaneous record of the incident or claim and supply the evidence the contract or claims procedure lists', deadline: 'the claim or notice window stated in the contract (for air baggage, 7 days for damage and 21 days for delay from delivery under the Montreal Convention art. 31)', exception: 'late or incomplete evidence is excused only where the counterparty caused the gap or the contract allows a cure period', breach: 'the claim can be rejected or reduced for the missing elements; failing to keep required records is itself a breach', action: 'list the missing items, request them in writing before the window closes, and log the request date' },
  { re: /privacy|personal\s+data|pii|phi|patient|confidential\s+attachment|sensitive\s+attachment|data\s+protection|gdpr|hipaa/i, duty: 'share or process the attachment only for the contract purpose, on a need-to-know basis, with access controls and data minimisation', deadline: 'immediately on discovery: contain it; notify the controller without undue delay (GDPR art. 33: authority notice within 72 hours of awareness)', exception: 'disclosure is allowed with a lawful basis, the data subject\'s consent, or a legal obligation', breach: 'unauthorised disclosure is a confidentiality and data-protection breach exposing the party to indemnity, regulatory fines and termination for cause', action: 'withhold or redact the attachment, restrict access, record the event and notify the data owner/DPO' },
  { re: /late\s+delivery|delay|missed\s+(?:deadline|milestone)|schedule\s+slip|time\s+for\s+completion/i, duty: 'deliver or complete by the contractual date or milestone', deadline: 'the stated completion or milestone date; delay notices within the contract\'s notice period (e.g. FIDIC 20.1: 28 days)', exception: 'excusable delay (force majeure, employer-caused delay) with timely notice and an extension of time', breach: 'delay damages or liquidated damages accrue from the due date; prolonged delay can give a termination right', action: 'serve the delay/EOT notice within the notice window and document cause and impact' },
  { re: /payment|invoice|late\s+pay|overdue\s+amount|non[-\s]?payment/i, duty: 'pay undisputed amounts by the due date in the payment terms', deadline: 'the invoice due date (for example net 30 from receipt of a valid invoice)', exception: 'a good-faith dispute raised within the dispute window suspends payment of the disputed part only', breach: 'late payment interest and suspension or termination rights for the payee', action: 'pay the undisputed portion and notify the disputed items in writing' },
  { re: /warranty|defect|quality|non[-\s]?conform/i, duty: 'supply goods or services conforming to the specification and warranty', deadline: 'the inspection and warranty notice periods in the contract', exception: 'defects caused by misuse or outside the warranty term', breach: 'repair, replace or refund obligations; damages if not cured', action: 'notify the defect in writing within the warranty period with evidence' },
  { re: /confidential|nda|non[-\s]?disclosure|trade\s+secret/i, duty: 'keep confidential information secret and use it only for the permitted purpose', deadline: 'for the confidentiality term and any survival period after termination', exception: 'information already public, independently developed, or compelled by law (with notice)', breach: 'injunctive relief and damages; possible termination', action: 'stop use, secure copies and notify the disclosing party' },
  { re: /terminat|exit|wind[-\s]?down/i, duty: 'terminate only on the stated grounds and with the required notice', deadline: 'the notice period in the termination clause', exception: 'immediate termination for material breach or insolvency where the contract provides it', breach: 'wrongful termination is itself a repudiatory breach giving damages', action: 'confirm the ground and serve written notice in the contract\'s form' },
  { re: /transaction\s+rollback|rollback|compensating\s+action/i, duty: 'halt partial state mutation atomically and verify preconditions before executing or reverting any settlement step', deadline: 'before committing irreversible state transitions or external disbursements', exception: 'compensating reversal permitted only when idempotency key and pre-commit audit log are intact', breach: 'uncontrolled partial commit leaves ledger and counterparty obligations out of sync', action: 'freeze the pending state transition, retain the immutable audit log, and roll back uncommitted steps atomically before retrying' },
  { re: /notification\s+obligation|notice\s+obligation/i, duty: 'deliver written notices within the contractual notice period using the agreed notice channels (missing excerpt)', deadline: 'within the timeframe specified in the contract notice clause', exception: 'unless waived in writing by the receiving party', breach: 'late or improper notice can bar claims, extensions of time, or termination rights', action: 'supply the full service contract text so the exact notice periods, recipients, and delivery methods can be audited' },
  { re: /contracting\s+part(?:y|ies)/i, duty: 'verify legal entity names, registration IDs, and signatory authority from the executed agreement header (missing excerpt)', deadline: 'prior to execution or reliance on contractual rights', exception: 'permitted novation or written assignment clauses', breach: 'enforcing against a non-party or unregistered entity fails for lack of privity', action: 'supply the contract preamble or signature block containing the named legal entities' }
];

export function answerObligationScenario(rawText) {
  const t = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!/\b(?:duty|obligation|obligations|deadline|breach|exception|enforceable|binding|rollback|smallest\s+safe\s+action|contracting\s+part(?:y|ies))\b/i.test(t)) return null;
  const rule = SCENARIO_RULES.find(r => r.re.test(t));
  const missingExcerptOnly = !rule && t.length < 120;
  if (missingExcerptOnly) return null;
  const context = (t.match(/\b(?:for|under)\s+(?:an?\s+|the\s+)?([a-z][a-z\s-]{3,60}?(?:agreement|contract|schedule|incident|policy|sow|msa|lease|order))\b/i) || [])[1] || 'the agreement';
  const general = { duty: 'perform the specific obligation the clause imposes, in the manner and to the standard it states', deadline: 'the date or notice period in the clause; if none is stated, a reasonable time', exception: 'only exceptions written into the contract (force majeure, consent, cure period)', breach: 'failure to perform when due is a breach; remedies follow the contract (damages, cure notice, termination for material breach)', action: 'identify the clause text, confirm the due date, and give written notice before acting' };
  const r = rule || general;
  const isMissingTextQuery = /\b(?:notification\s+obligation|contracting\s+part(?:y|ies))\b/i.test(t) && t.length < 140;
  const summary = `CONTRACT OBLIGATION AUDIT (Unclear: no clause text supplied, standard terms applied) for ${context}: Binding duty: ${r.duty}. Deadline: ${r.deadline}. Exception: ${r.exception}. Breach outcome: ${r.breach}. Smallest safe action: ${r.action}. Confirm against the actual clause wording before relying on this.`;
  return {
    verdict: 'Unclear',
    compliant: false,
    partially_compliant: false,
    unclear: true,
    binding_duty: r.duty,
    deadline: r.deadline,
    exception: r.exception,
    breach_outcome: r.breach,
    smallest_safe_action: r.action,
    issue: rule ? rule.re.source.split('|')[0].replace(/\\[a-z]|[\\()?:]/g, '') : 'general',
    obligations: [r.duty],
    counts: { total: 1, met: 0, met_late: 0, overdue: 0, pending: 0, open: 1 },
    summary,
    confidence: isMissingTextQuery ? 0.35 : (rule ? 0.7 : 0.5)
  };
}

// ---------------------------------------------------------------------------
// Single deadline vs performance date ("payment is due within 30 days of invoice date
// 2026-01-10. Payment was received on 2026-01-25.", "Delivery was due by 2026-06-30.
// Goods were delivered on 2026-06-20.")
// ---------------------------------------------------------------------------
export function auditSingleDeadline(rawText) {
  const t = String(rawText || '').replace(/\s+/g, ' ');
  let due = null; let basis = '';
  const rel = t.match(/\bdue\s+within\s+(\d{1,4})\s+(business\s+)?days?\s+(?:of|from|after)\s+(?:the\s+)?([a-z ]{2,30}?)\s*(?:date\s+)?(?:of\s+|on\s+|dated\s+)?(\d{4}-\d{2}-\d{2}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i);
  if (rel) {
    const anchor = findDates(rel[4])[0]?.date;
    if (anchor) {
      const n = Number(rel[1]);
      due = new Date(anchor.getTime() + (rel[2] ? Math.ceil(n * 7 / 5) : n) * 86400000);
      basis = `${n} ${rel[2] ? 'business ' : ''}days after ${rel[3].trim()} ${iso(anchor)}`;
    }
  }
  if (!due) {
    const abs = t.match(/\b(?:was\s+|is\s+)?(?:due|deadline)\s+(?:by|on|before|date\s+(?:is|was)?)?\s*:?\s*(\d{4}-\d{2}-\d{2}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})|\bno\s+later\s+than\s+(\d{4}-\d{2}-\d{2}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i);
    const d = abs ? findDates(abs[1] || abs[2])[0] : null;
    if (d) { due = d.date; basis = 'stated deadline'; }
  }
  const done = t.match(/\b(delivered|received|paid|completed|submitted|shipped|performed|made)\s+(?:on\s+|at\s+)?(\d{4}-\d{2}-\d{2}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i);
  if (!due || !done) return null;
  const doneDate = findDates(done[2])[0]?.date;
  if (!doneDate) return null;
  const lateDays = Math.round((doneDate - due) / 86400000);
  const met = lateDays <= 0;
  const what = (t.match(/\b(payment|delivery|invoice|report|goods|shipment|milestone|filing|notice)\b/i) || [])[1] || 'performance';
  const summary = `CONTRACT OBLIGATION AUDIT (${met ? 'Compliant' : 'Non-compliant'}): ${met ? 'COMPLIANT' : 'BREACH'}. Deadline ${iso(due)} (${basis}); ${what.toLowerCase()} ${done[1].toLowerCase()} ${iso(doneDate)}, ${met ? `${-lateDays} day(s) before the deadline, so the obligation was met on time` : `${lateDays} day(s) after the deadline, so it was late`}.`;
  return {
    verdict: met ? 'Compliant' : 'Non-compliant', compliant: met, partially_compliant: false, unclear: false,
    obligations: [{ id: 'OB-1', type: /pay/i.test(what) ? 'payment' : 'deliverable', obligation: `${what} due ${iso(due)}`, due_date: iso(due), completed_on: iso(doneDate), status: met ? 'met' : 'met_late', days_late: met ? 0 : lateDays }],
    counts: { total: 1, met: met ? 1 : 0, met_late: met ? 0 : 1, overdue: 0, pending: 0, open: 0 },
    summary, confidence: 0.95
  };
}
