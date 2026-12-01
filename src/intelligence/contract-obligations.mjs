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
    for (const s of part.split(/(?<=[.;])\s+(?=[A-Z(])/)) {
      const c = s.trim();
      if (c.length >= 8) clauses.push(c);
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
  const statusZone = (t.match(/\b(?:status|update|progress|as\s+of)\b[\s\S]*$/i) || [t])[0];
  for (const s of statusZone.split(/[;.]\s+|,\s+(?=[a-z])/i)) {
    const seg = s.trim();
    if (!seg) continue;
    const neg = /\b(not\s+(?:yet\s+)?|never\s+|has\s+not\s+been\s+|have\s+not\s+been\s+|hasn't\s+|haven't\s+|outstanding|pending|unpaid|missed|still\s+due|remains?\s+(?:unpaid|outstanding|undelivered))/i.test(seg);
    const done = /\b(delivered|completed|submitted|paid|received|accepted|shipped|installed|launched|released|achieved|signed|approved|went\s+live|handed\s+over|provided)\b/i.test(seg);
    if (!neg && !done) continue;
    // Use the date attached to the event, not a leading "as of" date.
    const verbAt = seg.search(/\b(delivered|completed|submitted|paid|received|accepted|shipped|installed|launched|released|achieved|signed|approved|went\s+live|handed\s+over|provided)\b/i);
    const ds = findDates(seg);
    const d = ds.find(x => verbAt >= 0 && x.index > verbAt) || ds.filter(x => !/as\s+(?:of|at)\s*$/i.test(seg.slice(Math.max(0, x.index - 7), x.index))).pop() || null;
    facts.push({ text: seg, met: done && !neg, date: d ? d.date : null, terms: keyTerms(seg) });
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

export function auditContractObligations(rawText) {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (text.length < 20) return null;
  const roles = partyRoles(text);
  const asOf = asOfDate(text);
  const eff = effectiveDate(text);
  const statusStart = text.search(/\b(?:status|update|progress)\s+(?:as\s+of|at|:)/i);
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
    const isPayment = PAYMENT_RE.test(clause);
    const isDelivery = DELIVERY_RE.test(clause);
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
      const { due, basis } = dueDateOf(part, eff, eventDates);
      const trigger = (part.match(/\b(upon|on|after|following|at)\s+((?:the\s+)?[a-z][a-z\s-]{2,40}?)(?=\s+(?:by|before|no\s+later)\b|[,.;(]|$)/i) || [])[2] || null;
      const type = isPayment ? 'payment' : isDelivery ? 'deliverable' : 'performance';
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
      : met > 0 && (pending > 0 || open > 0) ? 'Partially compliant'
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
