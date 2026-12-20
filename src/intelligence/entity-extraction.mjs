// Deterministic entity extraction. Typed matches are found first and masked, so a
// phone number or an invoice id can never be reported as a name fragment.

const LEGAL_SUFFIX = /\b(Inc|LLC|Ltd|Limited|Corp|Corporation|GmbH|AG|SA|PLC|BV|NV|Pvt|LLP|Co|Bank|Group|Holdings|Foundation|Trust|University|Institute)\b\.?$/i;

const STOPWORDS = new Set(
  ('the a an and or but if then than that this these those on in at to for of by with from as is are was were be been ' +
    'being have has had do does did will would could should may might must can not no yes it its our we you i they he she ' +
    'extract entities entity all please following text document passage given list find give show what when where who why ' +
    'how which whose whom total order orders invoice invoices note summary according per each every any some such very ' +
    'approved approved-by payable paid due sent received created updated signed dated ref reference dear regards thanks ' +
    'january february march april may june july august september october november december ' +
    'monday tuesday wednesday thursday friday saturday sunday')
    .split(/\s+/)
);

const CURRENCY = 'USD|EUR|GBP|INR|JPY|CHF|CAD|AUD|SGD|AED|CNY|USDC|USDT';

const PATTERNS = [
  ['emails', /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi],
  ['urls', /\bhttps?:\/\/[^\s<>"'`)\]]+/gi],
  ['dates', /\b\d{4}-\d{2}-\d{2}\b/g],
  ['dates', /\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?,?\s+\d{4}\b/gi],
  ['dates', /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}\b/gi],
  ['identifiers', /\b(?:PO|INV|ORD|SO|RFQ|WO|SKU|REF|TXN|CIN|GSTIN|VAT|IBAN)[-_ ]?[A-Z0-9][A-Z0-9-]{1,}\b/g],
  ['percentages', /\b\d+(?:\.\d+)?\s?%/g],
  ['ips', /\b(?:\d{1,3}\.){3}\d{1,3}\b/g]
];

const MONEY = new RegExp(
  `\\b(${CURRENCY})\\b\\s*\\$?\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)|([$€£₹])\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)|\\b(\\d[\\d,]*(?:\\.\\d{1,2})?)\\s*(${CURRENCY})\\b`,
  'gi'
);

const SYMBOL_CURRENCY = { $: 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR' };

const PHONE = /(?:\+|00)\d[\d\s().-]{6,18}\d|\b\(\d{2,4}\)\s?\d{3,4}[-.\s]?\d{4}\b|\b\d{3}[-.]\d{3}[-.]\d{4}\b/g;

const DOMAIN = /\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|org|net|io|ai|co|dev|app|gov|edu|in|de|uk|eu|us|biz|info|xyz)\b/gi;

const CAP_RUN = /[A-Z][a-zA-Z0-9&.'-]*(?:\s+[A-Z][a-zA-Z0-9&.'-]*)*/g;

const toNumber = (s) => Number(String(s).replace(/,/g, ''));

const digitsOf = (s) => String(s).replace(/\D/g, '');

function pushUnique(bucket, value) {
  const v = String(value).trim();
  if (!v) return;
  if (!bucket.some((x) => x.toLowerCase() === v.toLowerCase())) bucket.push(v);
}

export function extractEntitiesFromText(text) {
  const src = String(text || '');
  const masked = new Array(src.length).fill(false);
  const out = {
    people: [], organizations: [], proper_nouns: [], emails: [], phones: [],
    urls: [], domains: [], dates: [], amounts: [], identifiers: [],
    percentages: [], ips: []
  };

  const mask = (start, end) => {
    for (let i = start; i < end; i += 1) masked[i] = true;
  };
  const overlaps = (start, end) => {
    for (let i = start; i < end; i += 1) if (masked[i]) return true;
    return false;
  };

  for (const [bucket, re] of PATTERNS) {
    for (const m of src.matchAll(re)) {
      if (overlaps(m.index, m.index + m[0].length)) continue;
      if (bucket === 'ips' && m[0].split('.').some((o) => Number(o) > 255)) continue;
      pushUnique(out[bucket], m[0]);
      mask(m.index, m.index + m[0].length);
    }
  }

  for (const m of src.matchAll(MONEY)) {
    if (overlaps(m.index, m.index + m[0].length)) continue;
    const code = m[1] || SYMBOL_CURRENCY[m[3]] || m[6];
    const value = toNumber(m[2] || m[4] || m[5]);
    if (!code || !Number.isFinite(value)) continue;
    pushUnique(out.amounts, `${String(code).toUpperCase()} ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    mask(m.index, m.index + m[0].length);
  }

  for (const m of src.matchAll(PHONE)) {
    if (overlaps(m.index, m.index + m[0].length)) continue;
    const digits = digitsOf(m[0]);
    if (digits.length < 10 || digits.length > 15) continue;
    pushUnique(out.phones, m[0].trim());
    mask(m.index, m.index + m[0].length);
  }

  for (const m of src.matchAll(DOMAIN)) {
    if (overlaps(m.index, m.index + m[0].length)) continue;
    pushUnique(out.domains, m[0]);
    mask(m.index, m.index + m[0].length);
  }

  const emailLocalParts = out.emails.map((e) => e.split('@')[0].toLowerCase());

  for (const m of src.matchAll(CAP_RUN)) {
    if (overlaps(m.index, m.index + m[0].length)) continue;
    let tokens = m[0].trim().split(/\s+/).filter(Boolean);
    while (tokens.length && STOPWORDS.has(tokens[0].toLowerCase().replace(/[.'-]+$/, ''))) tokens.shift();
    while (tokens.length && STOPWORDS.has(tokens[tokens.length - 1].toLowerCase().replace(/[.'-]+$/, ''))) tokens.pop();
    if (!tokens.length) continue;
    const run = tokens.join(' ');
    if (run.length < 2) continue;

    if (tokens.length === 1) {
      const only = tokens[0];
      if (!/^[A-Z]{2,6}$/.test(only)) continue;
      if (STOPWORDS.has(only.toLowerCase())) continue;
      pushUnique(out.proper_nouns, only);
      continue;
    }

    if (LEGAL_SUFFIX.test(run)) {
      pushUnique(out.organizations, run.replace(/[,;:]$/, ''));
      continue;
    }

    const alphaTokens = tokens.filter((t) => /^[A-Z][a-z]+$/.test(t));
    const corroborated = alphaTokens.length >= 2 && emailLocalParts.some((lp) => {
      const first = alphaTokens[0].toLowerCase();
      const last = alphaTokens[alphaTokens.length - 1].toLowerCase();
      return lp.includes(first) && lp.includes(last);
    });
    if (corroborated && tokens.length <= 3) {
      pushUnique(out.people, run.replace(/[,;:]$/, ''));
      continue;
    }
    pushUnique(out.proper_nouns, run.replace(/[,;:]$/, ''));
  }

  const total = Object.values(out).reduce((n, bucket) => n + bucket.length, 0);
  return { ...out, entity_count: total, found: total > 0 };
}

export function describeEntities(result) {
  if (!result || !result.found) return 'ENTITIES (0): no emails, phone numbers, URLs, dates, amounts or identifiers were found in the text.';
  const parts = [];
  const add = (label, list) => { if (list && list.length) parts.push(`${label}=[${list.join(', ')}]`); };
  add('people', result.people);
  add('organizations', result.organizations);
  add('emails', result.emails);
  add('phones', result.phones);
  add('domains', result.domains);
  add('urls', result.urls);
  add('amounts', result.amounts);
  add('dates', result.dates);
  add('identifiers', result.identifiers);
  add('percentages', result.percentages);
  add('ips', result.ips);
  add('untyped', result.proper_nouns);
  return `ENTITIES (${result.entity_count}): ${parts.join('; ')}`;
}
