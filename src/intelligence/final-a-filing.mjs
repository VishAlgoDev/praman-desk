// REGULATORY_FILING_MONITOR_GENERAL: answer "Has X filed its <form> for <period>?" /
// "what is the latest <form>" questions directly from the SEC EDGAR filings already fetched.

const FORM_RE = /\b(10-K\/A|10-Q\/A|10-K|10-Q|8-K|20-F|40-F|6-K|S-1|S-3|S-4|DEF\s?14A|13F-HR|SC\s?13D|SC\s?13G|11-K|N-CSR|424B\d)\b/i;

function cikLink(f) {
  return f.url || (f.cik && f.accession_number ? `https://www.sec.gov/Archives/edgar/data/${Number(f.cik)}/${f.accession_number.replace(/-/g, '')}/` : '');
}

const FIN_TOPIC_RE = /\bwhat\s+(?:does|did)\s+it\s+say\b|\bhighlights?\b|\brevenue\b|\bexpenses?\b|\bsegment\b|\bR&D\b|\bmargin\b|\bincome\b|\bguidance\b|\bitems?\b/i;

export function answerFilingQuestion(out, params = {}) {
  const question = String(params.question || params.query || params.prompt || '').trim();
  if (!question || !out || !Array.isArray(out.sec_filings)) return null;
  const formM = question.match(FORM_RE) || String(params.form || params.form_type || '').match(FORM_RE);
  if (!formM) return null;
  const form = formM[1].toUpperCase().replace(/\s+/g, ' ');
  const isYesNo = /^\s*(?:has|have|did|was|is)\b/i.test(question) || /\bhas\s+\S.*\bfiled\b/i.test(question);
  const isLatest = /\blatest\b|\bmost\s+recent\b/i.test(question);
  if (!isYesNo && !isLatest) return null;
  if (/\bhow\s+many\b/i.test(question)) return null;

  const asOf = (question.match(/\bas\s+of\s+(\d{4}-\d{2}-\d{2})\b/i) || [])[1] || null;
  const sameForm = out.sec_filings
    .filter(f => String(f.form_type || '').toUpperCase() === form)
    .filter(f => !asOf || String(f.filing_date) <= asOf)
    .sort((a, b) => String(b.filing_date).localeCompare(String(a.filing_date)));
  const entityName = sameForm[0]?.company_name || out.sec_filings[0]?.company_name || params.entity || out.entity || params.company || 'The company';
  const cik = sameForm[0]?.cik || out.cik || null;
  const who = `${entityName}${cik ? ` (CIK ${String(cik).padStart(10, '0')})` : ''}`;
  const periodTxt = String(params.period || out.period || '').trim();
  const window = out.from && out.to ? ` (${out.from} to ${out.to})` : '';

  let summary; let verdict; let found;
  if (sameForm.length) {
    const f = sameForm[0];
    const link = cikLink(f);
    const periodEnd = f.period_ending ? ` for the period ended ${f.period_ending}` : '';
    found = true;
    if (isLatest && !isYesNo) {
      const fy = f.period_ending ? ` It covers the fiscal year ended ${f.period_ending}${/10-K|20-F|40-F/.test(form) ? ` (fiscal ${f.period_ending.slice(0, 4)})` : ''}.` : '';
      summary = `The latest ${form} of ${who}${asOf ? ` as of ${asOf}` : ''} was filed on ${f.filing_date} (accession ${f.accession_number}).${fy} Filing: ${link}.`;
      verdict = f.filing_date;
    } else {
      summary = `Yes. ${who} filed its ${form}${periodTxt ? ` for ${periodTxt}` : ''}${periodEnd} on ${f.filing_date} (accession ${f.accession_number}). Filing: ${link}.`;
      verdict = 'Yes';
    }
    if (FIN_TOPIC_RE.test(question.replace(/\bfiling\s+date\b/i, ''))) {
      const hl = out.financial_highlights && (out.financial_highlights.text || '');
      summary += hl
        ? ` Reported XBRL figures ${hl} The specific topic asked about was not extracted from the filing text; read it in the filing at the link above.`
        : ' The filing text itself was not read, so its discussion of the topic asked about is not summarised here; see the filing at the link above.';
    }
    summary += ' Source: SEC EDGAR.';
  } else {
    // Only answer "No" when the searched window is the one the question asked about.
    const askedYear = (String(params.period || '').match(/(?:19|20)\d{2}/) || question.match(/\b(?:19|20)\d{2}\b/) || [])[0];
    if (!asOf && (!askedYear || !String(out.from || '').startsWith(askedYear))) return null;
    if (out.upstream_status === 'degraded') return null;
    found = false;
    verdict = isYesNo ? 'No' : 'Not found';
    summary = `No ${form} from ${who} was found on SEC EDGAR${periodTxt ? ` for ${periodTxt}` : ''}${window}${asOf ? ` filed on or before ${asOf}` : ''}. Source: SEC EDGAR submissions.`;
  }
  return {
    ...out,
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
