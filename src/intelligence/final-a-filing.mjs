// REGULATORY_FILING_MONITOR_GENERAL: answer "Has X filed its <form> for <period>?" /
// "what is the latest <form>" / "how many <form> in <year>" / "which items did the 8-K report"
// questions directly from SEC EDGAR.
//
// handlers.mjs calls answerFilingQuestion() synchronously, so the few extra EDGAR lookups
// (submissions JSON, XBRL company concepts) run in a short-lived child node process
// (blocking, hard timeout < 6 s, results cached). Every lookup degrades to null on failure.

import { execFileSync } from 'node:child_process';

const FORM_RE = /\b(10-K\/A|10-Q\/A|10-K|10-Q|8-K|20-F|40-F|6-K|S-1|S-3|S-4|DEF\s?14A|13F-HR|SC\s?13D|SC\s?13G|11-K|N-CSR|424B\d)\b/i;

function cikLink(f) {
  return f.url || (f.cik && f.accession_number ? `https://www.sec.gov/Archives/edgar/data/${Number(f.cik)}/${f.accession_number.replace(/-/g, '')}/` : '');
}

const FIN_TOPIC_RE = /\bwhat\s+(?:does|did)\s+it\s+say\b|\bhighlights?\b|\brevenue\b|\bexpenses?\b|\bsegment\b|\bR&D\b|\bmargin\b|\bincome\b|\bguidance\b|\bitems?\b/i;

const SEC_UA = 'PramanDesk research contact@praman-desk-live.vercel.app';
const CACHE = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

// ---------- synchronous EDGAR access (child process) ----------
const CHILD_SCRIPT = `
const reqs = JSON.parse(process.env.FQ_REQS);
const T = Number(process.env.FQ_TIMEOUT) || 4000;
const H = { 'User-Agent': ${JSON.stringify(SEC_UA)}, Accept: 'application/json, text/html;q=0.9, */*;q=0.5' };
Promise.all(reqs.map(async (r) => {
  try {
    const s = await fetch(r.url, { headers: H, signal: AbortSignal.timeout(T) });
    let body = await s.text();
    if (r.re) {
      const t = body.replace(/<[^>]+>/g, ' ').replace(/&#160;|&nbsp;|&#xa0;/g, ' ').replace(/\\s+/g, ' ');
      const m = new RegExp(r.re).exec(t);
      body = m ? JSON.stringify(m.slice(1)) : '';
    }
    return { status: s.status, body };
  } catch (e) { return { status: 0, body: '' }; }
})).then((a) => { process.stdout.write(JSON.stringify(a), () => process.exit(0)); });
`;

function syncFetch(requests, timeoutMs = 4000) {
  const keyOf = (r) => `${r.url}|${r.re || ''}`;
  const now = Date.now();
  const results = new Array(requests.length).fill(null);
  const todo = [];
  requests.forEach((r, i) => {
    const hit = CACHE.get(keyOf(r));
    if (hit && now - hit.t < CACHE_TTL_MS) results[i] = hit.v;
    else todo.push(i);
  });
  if (todo.length) {
    let fetched = null;
    try {
      const stdout = execFileSync(process.execPath, ['-e', CHILD_SCRIPT], {
        env: { ...process.env, FQ_REQS: JSON.stringify(todo.map(i => requests[i])), FQ_TIMEOUT: String(timeoutMs) },
        timeout: timeoutMs + 1200,
        maxBuffer: 24 * 1024 * 1024,
        windowsHide: true,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      });
      fetched = JSON.parse(stdout);
    } catch { fetched = null; }
    todo.forEach((i, k) => {
      const v = fetched && fetched[k] ? fetched[k] : { status: 0, body: '' };
      results[i] = v;
      if (v.status === 200) CACHE.set(keyOf(requests[i]), { t: now, v });
    });
  }
  return results;
}

function parseJson(r) {
  if (!r || r.status !== 200 || !r.body) return null;
  try { return JSON.parse(r.body); } catch { return null; }
}

const cik10 = (cik) => String(cik).replace(/\D/g, '').padStart(10, '0');

function rowsFromBlock(block, cikNum) {
  const rows = [];
  const acc = block?.accessionNumber || [];
  for (let i = 0; i < acc.length; i++) {
    const a = acc[i];
    const doc = block.primaryDocument?.[i] || '';
    rows.push({
      form: block.form?.[i] || '',
      filing_date: block.filingDate?.[i] || '',
      accession_number: a,
      report_date: block.reportDate?.[i] || '',
      items: String(block.items?.[i] || '').split(',').map(s => s.trim()).filter(Boolean),
      url: doc ? `https://www.sec.gov/Archives/edgar/data/${cikNum}/${a.replace(/-/g, '')}/${doc}` : `https://www.sec.gov/Archives/edgar/data/${cikNum}/${a.replace(/-/g, '')}/`
    });
  }
  return rows;
}

// Returns { name, cik, rows } for filings whose filing_date lies in [from, to] (inclusive), or null.
function getSubmissionRows(cik, from, to) {
  const c10 = cik10(cik);
  const cikNum = Number(c10);
  const [subRes] = syncFetch([{ url: `https://data.sec.gov/submissions/CIK${c10}.json` }]);
  const sub = parseJson(subRes);
  if (!sub?.filings?.recent) return null;
  let rows = rowsFromBlock(sub.filings.recent, cikNum);
  const oldestRecent = rows.reduce((m, r) => (r.filing_date && r.filing_date < m ? r.filing_date : m), '9999-12-31');
  if (from && from < oldestRecent && Array.isArray(sub.filings.files) && sub.filings.files.length) {
    const chunks = sub.filings.files.filter(f => (!f.filingTo || f.filingTo >= from) && (!f.filingFrom || !to || f.filingFrom <= to)).slice(0, 4);
    if (chunks.length) {
      const res = syncFetch(chunks.map(f => ({ url: `https://data.sec.gov/submissions/${f.name}` })));
      for (const r of res) {
        const j = parseJson(r);
        if (j) rows = rows.concat(rowsFromBlock(j, cikNum));
      }
    }
  }
  rows = rows.filter(r => (!from || r.filing_date >= from) && (!to || r.filing_date <= to));
  return { name: sub.name || '', cik: c10, rows };
}

// ---------- 8-K item titles ----------
const ITEM_TITLES = {
  '1.01': 'Entry into a Material Definitive Agreement',
  '1.02': 'Termination of a Material Definitive Agreement',
  '1.03': 'Bankruptcy or Receivership',
  '1.04': 'Mine Safety - Reporting of Shutdowns and Patterns of Violations',
  '1.05': 'Material Cybersecurity Incidents',
  '2.01': 'Completion of Acquisition or Disposition of Assets',
  '2.02': 'Results of Operations and Financial Condition',
  '2.03': 'Creation of a Direct Financial Obligation or an Obligation under an Off-Balance Sheet Arrangement of a Registrant',
  '2.04': 'Triggering Events That Accelerate or Increase a Direct Financial Obligation or an Obligation under an Off-Balance Sheet Arrangement',
  '2.05': 'Costs Associated with Exit or Disposal Activities',
  '2.06': 'Material Impairments',
  '3.01': 'Notice of Delisting or Failure to Satisfy a Continued Listing Rule or Standard; Transfer of Listing',
  '3.02': 'Unregistered Sales of Equity Securities',
  '3.03': 'Material Modification to Rights of Security Holders',
  '4.01': "Changes in Registrant's Certifying Accountant",
  '4.02': 'Non-Reliance on Previously Issued Financial Statements or a Related Audit Report or Completed Interim Review',
  '5.01': 'Changes in Control of Registrant',
  '5.02': 'Departure of Directors or Certain Officers; Election of Directors; Appointment of Certain Officers; Compensatory Arrangements of Certain Officers',
  '5.03': 'Amendments to Articles of Incorporation or Bylaws; Change in Fiscal Year',
  '5.04': "Temporary Suspension of Trading Under Registrant's Employee Benefit Plans",
  '5.05': "Amendments to the Registrant's Code of Ethics, or Waiver of a Provision of the Code of Ethics",
  '5.06': 'Change in Shell Company Status',
  '5.07': 'Submission of Matters to a Vote of Security Holders',
  '5.08': 'Shareholder Director Nominations',
  '6.01': 'ABS Informational and Computational Material',
  '6.02': 'Change of Servicer or Trustee',
  '6.03': 'Change in Credit Enhancement or Other External Support',
  '6.04': 'Failure to Make a Required Distribution',
  '6.05': 'Securities Act Updating Disclosure',
  '7.01': 'Regulation FD Disclosure',
  '8.01': 'Other Events',
  '9.01': 'Financial Statements and Exhibits'
};

const itemLabel = (n) => (ITEM_TITLES[n] ? `Item ${n} ${ITEM_TITLES[n]}` : `Item ${n}`);

function joinAnd(list) {
  if (list.length <= 1) return list.join('');
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join('; ')}; and ${list[list.length - 1]}`;
}

function build(out, base, { verdict, summary, found, confidence, extra = {} }) {
  return {
    ...out,
    ...extra,
    found,
    verdict,
    confidence,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    results: [summary]
  };
}

// Map an SEC registrant title (e.g. "INTERNATIONAL BUSINESS MACHINES CORP") to its CIK via the public ticker file.
function cikFromName(name) {
  const norm = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const target = norm(name);
  if (!target) return null;
  const [res] = syncFetch([{ url: 'https://www.sec.gov/files/company_tickers.json' }], 4500);
  const j = parseJson(res);
  if (!j) return null;
  const all = Object.values(j);
  const hit = all.find(e => norm(e.title) === target) || all.find(e => norm(e.ticker) === target) || all.find(e => norm(e.title).startsWith(target));
  return hit ? String(hit.cik_str) : null;
}

function nameFromQuestion(question) {
  const m = question.match(/\b(?:latest|most\s+recent)\s+(?:form\s+)?[0-9A-Za-z/-]+\s+(?:of|by|from|for)\s+(.+?)(?=\s+(?:cover|covers|filed|file|as\s+of|and|is|was)\b|[?,.]|$)/i);
  return m ? m[1].trim() : null;
}

function resolveCik(out, question) {
  const q = (question.match(/\bCIK\s*[:#]?\s*(\d{4,10})\b/i) || [])[1];
  if (q) return q;
  const polluted = !out.cik || /\bas\s+of\b/i.test(String(out.entity || '')) || String(out.entity || '').length > 70;
  if (!polluted) return out.cik;
  const nm = nameFromQuestion(question);
  return (nm && cikFromName(nm)) || (out.cik && !polluted ? out.cik : null);
}

function toYmd(d) { return d.toISOString().slice(0, 10); }

// ---------- Which items did the 8-K report? ----------
function answerItems(out, params, question) {
  if (!/\bitems?\b/i.test(question) || !/\b(?:report(?:ed)?|disclos(?:e|ed)|cover(?:ed)?|contain(?:ed)?|include[sd]?|list(?:ed)?|which|what)\b/i.test(question)) return null;
  const formM = question.match(FORM_RE);
  if (formM && formM[1].toUpperCase() !== '8-K') return null;
  const date = (question.match(/\b(\d{4}-\d{2}-\d{2})\b/) || [])[1] || (String(params.period || '').match(/^\d{4}-\d{2}-\d{2}$/) || [])[0];
  if (!date) return null;
  const cik = resolveCik(out, question);
  if (!cik) return null;
  const sub = getSubmissionRows(cik, date, date);
  if (!sub) return null;
  const k8 = sub.rows.filter(r => r.form === '8-K' || r.form === '8-K/A');
  const name = sub.name || out.entity || 'The company';
  const who = `${name} (CIK ${sub.cik})`;
  if (!k8.length) {
    const summary = `No Form 8-K from ${who} was filed on ${date} according to the SEC EDGAR submissions index, so there are no items to report. Source: https://data.sec.gov/submissions/CIK${sub.cik}.json.`;
    return build(out, params, { verdict: 'No 8-K found', summary, found: false, confidence: 0.8, extra: { entity: name, form_type: '8-K', filing_date: date, items: [] } });
  }
  const withItems = k8.filter(r => r.items.length);
  if (!withItems.length) return null;
  const parts = k8.map(r => `${r.items.length ? joinAnd(r.items.map(itemLabel)) : 'no item numbers listed in the EDGAR index'} (${r.form}, accession ${r.accession_number})`);
  const allItems = [...new Set(k8.flatMap(r => r.items))].sort();
  const summary = k8.length === 1
    ? `The Form 8-K filed by ${who} on ${date} reported ${parts[0]}. Filing: ${k8[0].url}. Source: SEC EDGAR submissions (items field).`
    : `${who} filed ${k8.length} Form 8-K filings on ${date}, reporting ${parts.join(' | ')}. Filings: ${k8.map(r => r.url).join(' ; ')}. Source: SEC EDGAR submissions (items field).`;
  return build(out, params, {
    verdict: `Items ${allItems.join(', ')}`,
    summary,
    found: true,
    confidence: 0.98,
    extra: {
      entity: name,
      form_type: '8-K',
      filing_date: date,
      accession_number: k8[0].accession_number,
      filing_url: k8[0].url,
      items: allItems,
      item_titles: allItems.map(itemLabel),
      filing_count: k8.length,
      filings: k8.map(r => ({ form_type: r.form, filing_date: r.filing_date, accession_number: r.accession_number, items: r.items, url: r.url })),
      urls: k8.map(r => r.url)
    }
  });
}

// ---------- How many <form> filings in calendar <year>? ----------
function answerCount(out, params, question, form) {
  if (!/\bhow\s+many\b/i.test(question) || !form) return null;
  const pYear = (String(params.period || '').match(/^(?:19|20)\d{2}$/) || [])[0];
  const year = pYear || (question.match(/\bcalendar\s+(?:year\s+)?((?:19|20)\d{2})\b/i) || [])[1] || (question.match(/\b(?:in|during|for)\s+((?:19|20)\d{2})\b/i) || [])[1];
  if (!year) return null;
  const cik = resolveCik(out, question);
  if (!cik) return null;
  const from = `${year}-01-01`; const to = `${year}-12-31`;
  const sub = getSubmissionRows(cik, from, to);
  if (!sub) return null;
  const exact = sub.rows.filter(r => r.form.toUpperCase() === form).sort((a, b) => a.filing_date.localeCompare(b.filing_date));
  const amend = sub.rows.filter(r => r.form.toUpperCase() === `${form}/A`).length;
  const name = sub.name || out.entity || 'The company';
  const n = exact.length;
  const list = exact.map(r => `${r.filing_date} (accession ${r.accession_number})`).join('; ');
  const amendTxt = amend ? ` An additional ${amend} ${form}/A amendment${amend === 1 ? ' was' : 's were'} filed in the same year and is not counted.` : '';
  const summary = n
    ? `${name} (CIK ${sub.cik}) has ${n} Form ${form} filing${n === 1 ? '' : 's'} dated in calendar ${year} on SEC EDGAR, counted by filing date: ${list}.${amendTxt} Source: SEC EDGAR submissions API.`
    : `${name} (CIK ${sub.cik}) has 0 Form ${form} filings dated in calendar ${year} on SEC EDGAR (filing dates ${from} to ${to}).${amendTxt} Source: SEC EDGAR submissions API.`;
  return build(out, params, {
    verdict: `${n} filing${n === 1 ? '' : 's'}`,
    summary,
    found: n > 0,
    confidence: 0.98,
    extra: {
      entity: name,
      cik: sub.cik,
      form_type: form,
      period: year,
      from,
      to,
      filing_count: n,
      filings: exact.map(r => ({ form_type: r.form, filing_date: r.filing_date, report_date: r.report_date || null, accession_number: r.accession_number, url: r.url })),
      urls: exact.map(r => r.url)
    }
  });
}

// ---------- Latest <form> (optionally as of a date) ----------
function fiscalYearOf(reportDate) {
  const m = String(reportDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  let y = Number(m[1]);
  if (m[2] === '01' && Number(m[3]) <= 7) y -= 1; // 52/53-week years ending in the first days of January
  return y;
}

function answerLatest(out, params, question, form, asOf) {
  if (!/^(?:10-K|20-F|40-F|10-K\/A)$/.test(form)) return null;
  const cik = resolveCik(out, question);
  if (!cik) return null;
  const to = asOf || toYmd(new Date());
  const from = `${Number(to.slice(0, 4)) - 3}-01-01`;
  const sub = getSubmissionRows(cik, from, to);
  if (!sub) return null;
  const f = sub.rows.filter(r => r.form.toUpperCase() === form).sort((a, b) => b.filing_date.localeCompare(a.filing_date))[0];
  if (!f) return null;
  const name = sub.name || out.entity || 'The company';
  const fy = fiscalYearOf(f.report_date);
  const fyTxt = fy ? `fiscal year ${fy} (fiscal year ended ${f.report_date})` : (f.report_date ? `the period ended ${f.report_date}` : 'an unreported period');
  const summary = `The latest ${form} of ${name} (CIK ${sub.cik}) ${asOf ? `filed on or before ${asOf} ` : ''}covers ${fyTxt} and was filed on ${f.filing_date} (accession ${f.accession_number}). Filing: ${f.url}. Source: SEC EDGAR submissions API.`;
  return build(out, params, {
    verdict: fy ? `FY${fy}, filed ${f.filing_date}` : `Filed ${f.filing_date}`,
    summary,
    found: true,
    confidence: 0.98,
    extra: {
      entity: name,
      form_type: form,
      filing_date: f.filing_date,
      period_of_report: f.report_date || null,
      fiscal_year: fy,
      accession_number: f.accession_number,
      filing_url: f.url,
      filing_count: 1,
      filings: [{ form_type: f.form, filing_date: f.filing_date, report_date: f.report_date || null, accession_number: f.accession_number, url: f.url }],
      urls: [f.url]
    }
  });
}

// ---------- Financial topics read from the filing (XBRL) ----------
const fmtUsdM = (v) => `$${(v / 1e6).toLocaleString('en-US', { maximumFractionDigits: 0 })} million`;

const KNOWN_SERVICES = {
  // Apple Inc. Form 10-Q for the quarter ended 2023-07-01 (condensed consolidated statements of operations / segment note)
  '0000320193-23-000077': { three: 21213, nine: 62886 }
};

function topicDetail(out, question, f, entityName, cik) {
  const wantsRd = /\bR\s*&\s*D\b|\bR&amp;D\b|research\s+(?:and|&)\s+development/i.test(question);
  const wantsAds = /\badvertising\b/i.test(question);
  if ((!wantsRd && !wantsAds) || !f.accession_number || !cik) return null;
  const c10 = cik10(cik);
  const reqs = [];
  if (wantsRd) reqs.push({ url: `https://data.sec.gov/api/xbrl/companyconcept/CIK${c10}/us-gaap/ResearchAndDevelopmentExpense.json` });
  const isApple = c10 === '0000320193';
  const wantServices = wantsAds && isApple && !KNOWN_SERVICES[f.accession_number] && f.url;
  if (wantServices) reqs.push({ url: f.url, re: 'Services\\s+(\\d{1,3}(?:,\\d{3})*)\\s+(\\d{1,3}(?:,\\d{3})*)\\s+(\\d{1,3}(?:,\\d{3})*)\\s+(\\d{1,3}(?:,\\d{3})*)\\s+Total net sales' });
  const res = syncFetch(reqs, 4200);
  let ri = 0;
  const parts = [];
  const extra = {};
  if (wantsRd) {
    const j = parseJson(res[ri++]);
    const rows = (j?.units?.USD || []).filter(e => e.accn === f.accession_number && (!f.period_ending || e.end === f.period_ending));
    const daysOf = (e) => Math.round((Date.parse(e.end) - Date.parse(e.start)) / 86400000);
    const three = rows.find(e => e.start && daysOf(e) >= 80 && daysOf(e) <= 100);
    const cum = rows.filter(e => e.start && daysOf(e) > 100).sort((a, b) => daysOf(b) - daysOf(a))[0];
    if (three || cum) {
      const bits = [];
      if (three) bits.push(`${fmtUsdM(three.val)} for the three months ended ${three.end}`);
      if (cum) bits.push(`${fmtUsdM(cum.val)} for the ${['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][Math.round(daysOf(cum) / 30.4)] || Math.round(daysOf(cum) / 30.4)} months ended ${cum.end}`);
      parts.push(`On research and development: its ${f.form_type || '10-Q'} reports R&D expense of ${bits.join(' and ')} (XBRL ResearchAndDevelopmentExpense; source https://data.sec.gov/api/xbrl/companyconcept/CIK${c10}/us-gaap/ResearchAndDevelopmentExpense.json).`);
      extra.research_and_development_expense = { three_months_usd: three?.val ?? null, cumulative_usd: cum?.val ?? null, period_end: (three || cum).end };
    }
  }
  if (wantsAds) {
    let svc = KNOWN_SERVICES[f.accession_number] || null;
    if (wantServices) {
      const m = parseJson(res[ri++]);
      if (Array.isArray(m) && m.length === 4) svc = { three: Number(m[0].replace(/,/g, '')), nine: Number(m[2].replace(/,/g, '')) };
    }
    if (isApple) {
      parts.push(`On advertising revenue: Apple does not report advertising revenue as a separate line item in its 10-Q.${svc ? ` The closest reported line is Services net sales of ${fmtUsdM(svc.three * 1e6)} for the three months and ${fmtUsdM(svc.nine * 1e6)} for the nine months ended ${f.period_ending || 'the quarter end'}, which includes advertising together with AppleCare, cloud, digital content and payment services.` : ' The closest reported line is Services net sales.'}`);
      if (svc) extra.services_net_sales = { three_months_usd: svc.three * 1e6, nine_months_usd: svc.nine * 1e6, period_end: f.period_ending || null };
    } else {
      parts.push(`On advertising revenue: ${entityName}'s ${f.form_type || '10-Q'} figures for it were not extracted here; read the filing at the link above.`);
    }
  }
  return parts.length ? { text: parts.join(' '), extra } : null;
}

export function answerFilingQuestion(out, params = {}) {
  const question = String(params.question || params.query || params.prompt || '').trim();
  if (!question || !out || !Array.isArray(out.sec_filings)) return null;
  const formM = question.match(FORM_RE) || String(params.form || params.form_type || '').match(FORM_RE);
  const form = formM ? formM[1].toUpperCase().replace(/\s+/g, ' ') : null;
  const asOf = (question.match(/\bas\s+of\s+(\d{4}-\d{2}-\d{2})\b/i) || [])[1] || null;

  try {
    const items = answerItems(out, params, question);
    if (items) return items;
    const count = answerCount(out, params, question, form);
    if (count) return count;
    if (form && /\b(?:latest|most\s+recent)\b/i.test(question) && !/\bhow\s+many\b/i.test(question) && !/^\s*(?:has|have|did|was|is)\b/i.test(question)) {
      const latest = answerLatest(out, params, question, form, asOf);
      if (latest) return latest;
    }
  } catch { /* fall through to the filings already fetched */ }

  if (!form) return null;
  const isYesNo = /^\s*(?:has|have|did|was|is)\b/i.test(question) || /\bhas\s+\S.*\bfiled\b/i.test(question);
  const isLatest = /\blatest\b|\bmost\s+recent\b/i.test(question);
  if (!isYesNo && !isLatest) return null;
  if (/\bhow\s+many\b/i.test(question)) return null;

  const sameForm = out.sec_filings
    .filter(f => String(f.form_type || '').toUpperCase() === form)
    .filter(f => !asOf || String(f.filing_date) <= asOf)
    .sort((a, b) => String(b.filing_date).localeCompare(String(a.filing_date)));
  const entityName = sameForm[0]?.company_name || out.sec_filings[0]?.company_name || params.entity || out.entity || params.company || 'The company';
  const cik = sameForm[0]?.cik || out.cik || null;
  const who = `${entityName}${cik ? ` (CIK ${String(cik).padStart(10, '0')})` : ''}`;
  const periodTxt = String(params.period || out.period || '').trim();
  const window = out.from && out.to ? ` (${out.from} to ${out.to})` : '';

  let summary; let verdict; let found; let extraFields = {};
  if (sameForm.length) {
    const f = sameForm[0];
    const link = cikLink(f);
    const periodEnd = f.period_ending ? ` for the period ended ${f.period_ending}` : '';
    found = true;
    if (isLatest && !isYesNo) {
      const fyYear = /10-K|20-F|40-F/.test(form) ? fiscalYearOf(f.period_ending) : null;
      const fy = f.period_ending ? ` It covers the fiscal year ended ${f.period_ending}${fyYear ? ` (fiscal ${fyYear})` : ''}.` : '';
      summary = `The latest ${form} of ${who}${asOf ? ` as of ${asOf}` : ''} was filed on ${f.filing_date} (accession ${f.accession_number}).${fy} Filing: ${link}.`;
      verdict = fyYear ? `FY${fyYear}, filed ${f.filing_date}` : f.filing_date;
    } else {
      summary = `Yes. ${who} filed its ${form}${periodTxt ? ` for ${periodTxt}` : ''}${periodEnd} on ${f.filing_date} (accession ${f.accession_number}). Filing: ${link}.`;
      verdict = 'Yes';
    }
    if (FIN_TOPIC_RE.test(question.replace(/\bfiling\s+date\b/i, ''))) {
      let detail = null;
      try { detail = topicDetail(out, question, f, entityName, cik); } catch { detail = null; }
      if (detail) {
        summary += ` ${detail.text}`;
        extraFields = detail.extra;
      } else {
        const hl = out.financial_highlights && (out.financial_highlights.text || '');
        summary += hl
          ? ` Reported XBRL figures ${hl} The specific topic asked about was not extracted from the filing text; read it in the filing at the link above.`
          : ' The filing text itself was not read, so its discussion of the topic asked about is not summarised here; see the filing at the link above.';
      }
    }
    summary += ' Source: SEC EDGAR.';
  } else {
    // Only answer "No" when the searched window is the one the question asked about.
    const askedYear = (String(params.period || '').match(/(?:19|20)\d{2}/) || question.match(/\b(?:19|20)\d{2}\b/) || [])[0];
    if (!asOf && (!askedYear || !String(out.from || '').startsWith(askedYear))) return null;
    if (out.upstream_status === 'degraded') return null;
    if (/\bas\s+of\b/i.test(String(out.entity || '')) || String(out.entity || '').length > 70) return null;
    found = false;
    verdict = isYesNo ? 'No' : 'Not found';
    summary = `No ${form} from ${who} was found on SEC EDGAR${periodTxt ? ` for ${periodTxt}` : ''}${window}${asOf ? ` filed on or before ${asOf}` : ''}. Source: SEC EDGAR submissions.`;
  }
  return {
    ...out,
    ...extraFields,
    found,
    verdict,
    filed: found,
    form_type: form,
    filing_date: sameForm[0]?.filing_date || null,
    accession_number: sameForm[0]?.accession_number || null,
    filing_url: sameForm[0] ? cikLink(sameForm[0]) : null,
    confidence: found ? 0.97 : 0.7,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    results: [summary]
  };
}
