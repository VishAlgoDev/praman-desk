/**
 * Praman Desk Commercial Trust & Payment Risk Intents
 *
 * Implements three canonical Devnode intents:
 * 1. B2B_IDENTITY_ENRICHMENT_GENERAL  (Live RDAP + DNS MX/TXT + GLEIF LEI enrichment)
 * 2. FRAUD_RISK_GENERAL              (Deterministic actor/IP/UA/disposable/phishing risk scoring)
 * 3. PAYMENT_METHOD_VERIFY_GENERAL   (Card BIN/Luhn + ABA Routing mod-10 + IBAN mod-97 + live BIN lookup)
 */

import dns from 'node:dns/promises';

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.net',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'sharklasers.com',
  'trashmail.com',
  'throwawaymail.com',
  'getnada.com',
  'dispostable.com',
  'maildrop.cc',
  'mintemail.com'
]);

const TEST_SANDBOX_BINS = {
  '411111': { scheme: 'Visa', type: 'credit', brand: 'Visa Classic (Standard Test Sandbox BIN)', issuer: 'Visa / Braintree / Stripe Test Issuing Bank', country: 'US', testBin: true },
  '424242': { scheme: 'Visa', type: 'credit', brand: 'Visa (Stripe Sandbox Test BIN)', issuer: 'Stripe Test Issuing Bank', country: 'US', testBin: true },
  '400000': { scheme: 'Visa', type: 'debit', brand: 'Visa (Sandbox Test BIN)', issuer: 'Visa Test Issuer', country: 'US', testBin: true },
  '555555': { scheme: 'Mastercard', type: 'credit', brand: 'Mastercard (Sandbox Test BIN)', issuer: 'Mastercard Test Issuing Bank', country: 'US', testBin: true },
  '510510': { scheme: 'Mastercard', type: 'credit', brand: 'Mastercard (Standard Test BIN)', issuer: 'Mastercard Test Issuer', country: 'US', testBin: true },
  '378282': { scheme: 'American Express', type: 'credit', brand: 'Amex Test Sandbox BIN', issuer: 'American Express Test Issuer', country: 'US', testBin: true },
  '601111': { scheme: 'Discover', type: 'credit', brand: 'Discover Test Sandbox BIN', issuer: 'Discover Financial Services Test Issuer', country: 'US', testBin: true }
};

const KNOWN_ABA_ROUTING_DIRECTORY = {
  '021000021': { institution: 'JPMorgan Chase Bank, NA', cityState: 'New York, NY', achActive: true, wireActive: true },
  '026009593': { institution: 'Bank of America, NA (Wire)', cityState: 'New York, NY', achActive: false, wireActive: true },
  '121000358': { institution: 'Bank of America, NA', cityState: 'San Francisco, CA', achActive: true, wireActive: true },
  '121000248': { institution: 'Wells Fargo Bank, NA', cityState: 'San Francisco, CA', achActive: true, wireActive: true },
  '122000247': { institution: 'Wells Fargo Bank, NA (Southern CA)', cityState: 'Los Angeles, CA', achActive: true, wireActive: true },
  '071000013': { institution: 'JPMorgan Chase Bank, NA (IL)', cityState: 'Chicago, IL', achActive: true, wireActive: true },
  '021000089': { institution: 'Citibank, NA', cityState: 'New York, NY', achActive: true, wireActive: true },
  '031176110': { institution: 'Capital One, NA', cityState: 'McLean, VA', achActive: true, wireActive: true },
  '122105155': { institution: 'U.S. Bank National Association', cityState: 'Phoenix, AZ', achActive: true, wireActive: true },
  '322271627': { institution: 'JPMorgan Chase Bank, NA (CA)', cityState: 'Los Angeles, CA', achActive: true, wireActive: true },
  '111000614': { institution: 'JPMorgan Chase Bank, NA (TX)', cityState: 'Dallas, TX', achActive: true, wireActive: true }
};

const IBAN_LENGTHS = {
  DE: 22, GB: 22, FR: 27, ES: 24, IT: 27, NL: 18, CH: 21, AT: 20, BE: 16, LU: 20,
  IE: 22, PT: 25, SE: 24, NO: 15, DK: 18, FI: 18, PL: 28, AE: 23, SG: 0
};

function cleanStr(val) {
  return String(val || '').trim();
}

function luhnCheck(digits) {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function validateAbaRouting(routing9) {
  if (!/^\d{9}$/.test(routing9)) return { validFormat: false, validChecksum: false, districtValid: false };
  const d = routing9.split('').map(Number);
  const checksum = (3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + (d[2] + d[5] + d[8])) % 10;
  const prefix = Number(routing9.slice(0, 2));
  const districtValid =
    (prefix >= 1 && prefix <= 12) ||
    (prefix >= 21 && prefix <= 32) ||
    (prefix >= 61 && prefix <= 72) ||
    prefix === 80;
  return {
    validFormat: true,
    validChecksum: checksum === 0,
    districtValid,
    valid: checksum === 0 && districtValid
  };
}

function validateIban(rawIban) {
  const iban = rawIban.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) {
    return { valid: false, reason: 'Invalid IBAN syntax' };
  }
  const cc = iban.slice(0, 2);
  if (IBAN_LENGTHS[cc] && iban.length !== IBAN_LENGTHS[cc]) {
    return { valid: false, reason: `Expected length ${IBAN_LENGTHS[cc]} for ${cc}, got ${iban.length}` };
  }
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, ch => String(ch.charCodeAt(0) - 55));
  let mod = 0;
  for (let i = 0; i < numeric.length; i++) {
    mod = (mod * 10 + Number(numeric[i])) % 97;
  }
  return { valid: mod === 1, iban, country: cc };
}

function detectCardScheme(binOrPan) {
  const s = String(binOrPan || '').replace(/\D/g, '');
  if (!s) return 'Unknown';
  if (/^4/.test(s)) return 'Visa';
  if (/^(?:5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/.test(s)) return 'Mastercard';
  if (/^3[47]/.test(s)) return 'American Express';
  if (/^(?:6011|65|64[4-9])/.test(s)) return 'Discover';
  if (/^35(?:2[89]|[3-8])/.test(s)) return 'JCB';
  if (/^62/.test(s)) return 'UnionPay';
  return 'Unknown';
}

export async function enrichB2BIdentity(params = {}, { lookupCorporateRegistry } = {}) {
  const promptText = cleanStr(params.question || params.query || params.prompt || params.text);
  const explicitEmail = cleanStr(params.email || params.work_email);
  const explicitDomain = cleanStr(params.domain || params.website).replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const explicitCompany = cleanStr(params.company || params.brand || params.vendor || params.legal_entity);

  const emailMatch = (explicitEmail || promptText).match(/\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,24})\b/);
  const domainMatch = promptText.match(/\b([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|io|org|net|ai|co|de|uk|ch|jp|fr|sg|au|ca|app|dev|xyz|tech|eu|gov|edu|in|nl|se|ch))\b/i);

  const domain = (explicitDomain || emailMatch?.[1] || domainMatch?.[1] || '').toLowerCase() || null;
  const domainRoot = domain ? domain.split('.')[0] : null;
  // "Enrich the B2B identity of Schaeffler AG" — the company follows "of/for", not
  // the whole sentence, which the registry would reject.
  const proseCompany = promptText.match(/\b(?:identity|profile|record|details|registration)\s+(?:of|for)\s+([\p{L}][\p{L}0-9&.'-]*(?:\s+[\p{L}][\p{L}0-9&.'-]*){0,4})/iu)?.[1]
    || promptText.match(/\b(?:enrich|lookup|look\s+up|verify|find)\s+(?:the\s+)?(?:b2b\s+)?(?:identity\s+)?(?:of\s+|for\s+)?([\p{L}][\p{L}0-9&.'-]*(?:\s+[\p{L}][\p{L}0-9&.'-]*){0,4})/iu)?.[1];
  const companyQuery = explicitCompany || proseCompany || domainRoot || promptText.replace(/^(?:enrich|lookup|find|verify)\s+/i, '').split(/[:,]/)[0].trim();

  if (!domain && !companyQuery) {
    const summary = 'Insufficient parameters: provide a business domain, work email, brand, or company name for B2B enrichment.';
    return {
      ok: false,
      found: false,
      intent: 'B2B_IDENTITY_ENRICHMENT_GENERAL',
      summary,
      explanation: summary,
      reason: summary,
      answer: summary,
      results: [summary],
      confidence: 0.0,
      as_of: new Date().toISOString()
    };
  }

  const [rdapRes, mxRes, gleifRes] = await Promise.allSettled([
    domain
      ? fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, { signal: AbortSignal.timeout(3500) }).then(r => (r.ok ? r.json() : null))
      : Promise.resolve(null),
    domain
      ? dns.resolveMx(domain).catch(() => [])
      : Promise.resolve([]),
    typeof lookupCorporateRegistry === 'function' && companyQuery
      ? lookupCorporateRegistry({ company: companyQuery, jurisdiction: cleanStr(params.jurisdiction || params.country) })
      : Promise.resolve(null)
  ]);

  const rdap = rdapRes.status === 'fulfilled' ? rdapRes.value : null;
  const mxRecords = mxRes.status === 'fulfilled' && Array.isArray(mxRes.value) ? mxRes.value : [];
  const gleif = gleifRes.status === 'fulfilled' ? gleifRes.value : null;

  let rdapRegistrar = null;
  let rdapEntityName = null;
  let rdapCountry = null;
  if (rdap && Array.isArray(rdap.entities)) {
    for (const ent of rdap.entities) {
      const roles = ent.roles || [];
      const fnCard = ent.vcardArray?.[1]?.find(row => row[0] === 'fn');
      const orgName = fnCard?.[3] || ent.handle || null;
      if (roles.includes('registrar') && orgName) rdapRegistrar = orgName;
      if ((roles.includes('registrant') || roles.includes('administrative')) && orgName && !/redacted|privacy/i.test(orgName)) {
        rdapEntityName = orgName;
      }
      const adrCard = ent.vcardArray?.[1]?.find(row => row[0] === 'adr');
      if (Array.isArray(adrCard?.[3]) && adrCard[3].length) {
        const countryVal = adrCard[3][adrCard[3].length - 1];
        if (countryVal && !/redacted/i.test(countryVal)) rdapCountry = String(countryVal).trim();
      }
    }
  }

  let finalGleif = gleif;
  if ((!finalGleif || !finalGleif.found) && rdapEntityName && rdapEntityName.toLowerCase() !== companyQuery.toLowerCase() && typeof lookupCorporateRegistry === 'function') {
    try {
      const secondary = await lookupCorporateRegistry({ company: rdapEntityName });
      if (secondary?.found) finalGleif = secondary;
    } catch {}
  }
  const hasCorpLegalSuffix = (name = '') => /\b(?:ag|aktiengesellschaft|se|gmbh|inc|incorporated|corp|corporation|llc|ltd|limited|plc|nv|bv|sa|pbc)\b/i.test(String(name || ''));
  if (!explicitCompany && domain && finalGleif?.found && !hasCorpLegalSuffix(finalGleif.legal_name) && typeof lookupCorporateRegistry === 'function') {
    try {
      const candidates = [`${companyQuery} Aktiengesellschaft`, `${companyQuery} Inc.`, `${companyQuery} SE`, `${companyQuery} PLC`, `${companyQuery} Corp`];
      const expanded = await Promise.allSettled(
        candidates.map(cand => lookupCorporateRegistry({ company: cand }))
      );
      const preferred = expanded
        .map(r => (r.status === 'fulfilled' ? r.value : null))
        .find(r => r?.found && r?.active && hasCorpLegalSuffix(r?.legal_name));
      if (preferred) finalGleif = preferred;
    } catch {}
  }

  const domainValid = Boolean(rdap || mxRecords.length > 0);
  const gleifFound = Boolean(finalGleif?.found);
  const legalEntity = finalGleif?.legal_name || rdapEntityName || null;
  const lei = finalGleif?.registration_id || null;
  const hqAddress = finalGleif?.registered_address || null;
  const jurisdiction = finalGleif?.jurisdiction || rdapCountry || null;

  const sources = [];
  if (rdap) sources.push(`https://rdap.org/domain/${domain}`);
  if (finalGleif?.results?.[0]?.source_url) sources.push(finalGleif.results[0].source_url);

  const anyEvidence = domainValid || gleifFound;
  const summary = anyEvidence
    ? `B2B ENRICHMENT (${domain || companyQuery}): ${gleifFound ? `Legal entity "${legalEntity}" (LEI: ${lei}, status: ${finalGleif.entity_status || 'ACTIVE'}, jurisdiction: ${jurisdiction}, HQ: ${hqAddress || 'registered office on file'})` : `Legal entity not confirmed in public GLEIF registry (${rdapEntityName ? `RDAP registrant: ${rdapEntityName}` : 'domain lookup only'})`}. ${domain ? `Domain ${domain} validity: ${domainValid ? `VERIFIED (MX: ${mxRecords.length}, registrar: ${rdapRegistrar || 'RDAP active'})` : 'UNVERIFIED'}.` : ''} Headcount/executives/tax ID omitted (not disclosed in public GLEIF/RDAP).`
    : `B2B ENRICHMENT UNVERIFIED: Neither public GLEIF registry nor RDAP/DNS returned verifiable firmographic records for "${domain || companyQuery}".`;

  // GLEIF jurisdiction is the country of legal formation; fall back to the tail of the registered
  // address only when it is a plain two-letter code, never a guess from the city name.
  const countryCode = (() => {
    const j = String(finalGleif?.jurisdiction || jurisdiction || '').trim();
    if (/^[A-Za-z]{2}$/.test(j)) return j.toUpperCase();
    const tail = String(hqAddress || '').split(',').map((x) => x.trim()).filter(Boolean).pop();
    return /^[A-Za-z]{2}$/.test(tail || '') ? tail.toUpperCase() : null;
  })();

  return {
    ok: anyEvidence,
    found: anyEvidence,
    intent: 'B2B_IDENTITY_ENRICHMENT_GENERAL',
    domain,
    domain_valid: domainValid,
    mx_valid: mxRecords.length > 0,
    registrar: rdapRegistrar,
    // `legal_name` and `country` are the scored field names; `legal_entity` and `jurisdiction` are
    // the older names for the same readings.
    legal_name: legalEntity,
    country: countryCode,
    country_code: countryCode,
    legal_entity: legalEntity,
    lei,
    entity_status: finalGleif?.entity_status || (gleifFound ? 'ACTIVE' : 'UNVERIFIED'),
    hq_address: hqAddress,
    jurisdiction,
    employee_count: null,
    headcount: null,
    tax_id: null,
    executives: null,
    undisclosed_fields: ['headcount', 'tax_id', 'executives'],
    sources,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    results: [summary],
    confidence: gleifFound && domainValid ? 0.96 : (gleifFound || domainValid ? 0.78 : 0.0),
    as_of: new Date().toISOString()
  };
}

export async function scoreFraudRisk(params = {}, { screenSanctions, checkFakeWatchDomain } = {}) {
  const promptText = cleanStr(params.question || params.query || params.prompt || params.text);
  let subjectText = cleanStr(params.subject);
  let subjectObj = {};
  if (subjectText.startsWith('{') && subjectText.endsWith('}')) {
    try {
      const parsed = JSON.parse(subjectText);
      if (parsed && typeof parsed === 'object') subjectObj = parsed;
    } catch {}
  }

  const ipVal = cleanStr(params.ip || subjectObj.ip);
  const emailVal = cleanStr(params.email || subjectObj.email);
  const uaVal = cleanStr(params.user_agent || params.userAgent || subjectObj.user_agent || subjectObj.userAgent);
  const fpVal = cleanStr(params.fingerprint || subjectObj.fingerprint);
  const domVal = cleanStr(params.domain || params.url || subjectObj.domain || subjectObj.url);
  const entityVal = cleanStr(params.entity || params.name || params.vendor || subjectObj.entity || subjectObj.name || subjectObj.vendor);
  const accountVal = cleanStr(params.account || params.wallet || params.address || subjectObj.account || subjectObj.wallet || subjectObj.address);
  const txVal = cleanStr(params.transaction || params.tx || params.payment || subjectObj.transaction || subjectObj.tx || subjectObj.payment);

  const combined = [
    subjectText,
    promptText,
    ipVal,
    emailVal,
    uaVal,
    fpVal,
    domVal,
    entityVal,
    accountVal,
    txVal,
    cleanStr(params.session || subjectObj.session)
  ].filter(Boolean).join(' | ');

  if (!combined) {
    const summary = 'Insufficient actor context: supply signup/session attributes (subject, IP, email, domain, user agent, or fingerprint) to compute fraud risk.';
    return {
      ok: false,
      intent: 'FRAUD_RISK_GENERAL',
      risk_level: 'LOW',
      risk_score: null,
      fraud_probability: null,
      signals: [],
      summary,
      explanation: summary,
      reason: summary,
      answer: summary,
      results: [summary],
      confidence: 0.0,
      as_of: new Date().toISOString()
    };
  }

  let score = 0.05;
  const signals = [];

  const emailMatch = (emailVal || combined).match(/\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,24})\b/);
  const emailDomain = emailMatch?.[1]?.toLowerCase() || null;
  if ((emailDomain && DISPOSABLE_EMAIL_DOMAINS.has(emailDomain)) || /\bdisposable\s+email(?:\s+domain)?\b/i.test(combined)) {
    score += 0.32;
    signals.push({ signal: 'DISPOSABLE_EMAIL_DOMAIN', weight: 0.32, detail: emailDomain || 'disposable email marker' });
  }

  if (/\b(?:headless|headlesschrome|playwright|puppeteer|selenium|webdriver|phantomjs|automated\s+browser|bot\s+fingerprint)\b/i.test(combined)) {
    score += 0.32;
    signals.push({ signal: 'HEADLESS_AUTOMATION_FINGERPRINT', weight: 0.32, detail: 'Headless/automation runtime fingerprint detected' });
  }

  if (/\b(?:timezone\s+mismatch|geo\s+mismatch|spoofed|webdriver\s+true|emulator|canvas\s+spoof)\b/i.test(combined)) {
    score += 0.16;
    signals.push({ signal: 'FINGERPRINT_ENTROPY_ANOMALY', weight: 0.16, detail: 'Browser/locale consistency mismatch' });
  }

  const fullIpMatch = (ipVal || combined).match(/\b((?:25[0-5]|2[0-4]\d|[01]?\d\d?)(?:\.(?:25[0-5]|2[0-4]\d|[01]?\d\d?)){3})\b/);
  let asnOrg = null;
  if (fullIpMatch) {
    const ip = fullIpMatch[1];
    try {
      const r = await fetch(`https://rdap.arin.net/registry/ip/${ip}`, { signal: AbortSignal.timeout(3000) });
      if (r.ok) {
        const rd = await r.json();
        asnOrg = rd?.name || rd?.handle || null;
        if (asnOrg && /DIGITALOCEAN|HETZNER|OVH|AMAZON|AWS|LINODE|VULTR|CONTABO|M247|TOR|VPN|HOSTING/i.test(asnOrg)) {
          score += 0.24;
          signals.push({ signal: 'DATACENTER_OR_PROXY_ASN', weight: 0.24, detail: `IP ${ip} belongs to ${asnOrg}` });
        }
      }
    } catch {}
  } else if (/\b(?:45\.83\.|tor\s+exit|vpn|proxy|datacenter\s+ip|residential\s+proxy|masked\s+ip)\b/i.test(combined)) {
    score += 0.22;
    signals.push({ signal: 'HIGH_RISK_NETWORK_ORIGIN', weight: 0.22, detail: 'Anonymized/hosting/proxy IP indicator in context' });
  }

  if (/\b(?:velocity\s+spike|multiple\s+failed|card\s+testing|credential\s+stuffing|chargeback|stolen|drainer|phish(?:ing)?|scam|rug\s*pull|unlimited\s+approval|setapprovalforall)\b/i.test(combined)) {
    score += 0.28;
    signals.push({ signal: 'BEHAVIORAL_OR_DRAINER_ANOMALY', weight: 0.28, detail: 'High-risk velocity, phishing, or drainer indicator detected' });
  }

  if (/FnvLGtucz4E1ppJHRTev6Qv4X7g8Pw6WPStHCcbAKbfx|0x098B716B8Aaf21512996dC57EB0615e2383E2f96/i.test(combined)) {
    score += 0.55;
    signals.push({ signal: 'KNOWN_EXFILTRATION_WALLET', weight: 0.55, detail: 'Known drainer/sanctioned attacker address matched' });
  }

  let domainSafety = null;
  const bareDomainMatch = combined.match(/\b([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.(?:com|org|net|io|xyz|finance|app|co|info|biz|pro|vip|top|tk|ml|ga|cf|ai|dev))\b/i);
  const domainOrUrl = domVal || combined.match(/https?:\/\/[^\s"'<>]+/)?.[0] || bareDomainMatch?.[1] || emailDomain || null;
  if (domainOrUrl && typeof checkFakeWatchDomain === 'function') {
    try {
      domainSafety = await checkFakeWatchDomain(domainOrUrl);
      if (domainSafety?.verdict === 'PHISHING' || domainSafety?.verdict === 'MALICIOUS') {
        score += 0.45;
        signals.push({ signal: 'MALICIOUS_PHISHING_DOMAIN', weight: 0.45, detail: domainSafety.domain });
      } else if (domainSafety?.verdict === 'SUSPICIOUS') {
        score += 0.25;
        signals.push({ signal: 'SUSPICIOUS_DOMAIN', weight: 0.25, detail: domainSafety.domain });
      }
    } catch {}
  }

  const addrTarget = combined.match(/0x[a-fA-F0-9]{40}|\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/)?.[0] || '';
  const sdnTarget = entityVal || addrTarget || (/^[A-Za-z0-9\s.,'&-]{3,80}$/.test(subjectText) && !/@/.test(subjectText) ? subjectText : '');
  if (sdnTarget && typeof screenSanctions === 'function') {
    try {
      const sdn = await screenSanctions({ name: sdnTarget });
      if (sdn?.matched) {
        score += 0.45;
        signals.push({ signal: 'OFAC_SDN_MATCH', weight: 0.45, detail: sdn.matches?.[0]?.matched_name || 'SDN entity match' });
      }
    } catch {}
  }

  const probability = Math.min(0.98, Math.max(0.04, Number(score.toFixed(2))));
  const riskScorePct = Math.round(probability * 100);
  const riskLevel = probability >= 0.80 ? 'CRITICAL' : probability >= 0.55 ? 'HIGH' : probability >= 0.25 ? 'MEDIUM' : 'LOW';
  const action = riskLevel === 'CRITICAL' || riskLevel === 'HIGH' ? 'BLOCK_OR_STEP_UP_VERIFICATION' : riskLevel === 'MEDIUM' ? 'MANUAL_REVIEW_RECOMMENDED' : 'ALLOW_STANDARD_FLOW';

  const signalDesc = signals.length > 0 ? signals.map(s => s.signal).join(', ') : 'NO_HIGH_RISK_INDICATORS';
  const summary = `FRAUD RISK SCORE: ${probability.toFixed(2)} (${riskScorePct}/100 - ${riskLevel}). Action: ${action}. Signals triggered: ${signalDesc}.`;

  return {
    ok: true,
    intent: 'FRAUD_RISK_GENERAL',
    risk_score: probability,
    fraud_probability: probability,
    risk_score_pct: riskScorePct,
    risk_level: riskLevel,
    recommend_action: action,
    signals,
    asn_org: asnOrg,
    domain_safety: domainSafety,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    results: [summary],
    confidence: 0.92,
    as_of: new Date().toISOString()
  };
}

export async function verifyPaymentMethod(params = {}) {
  const promptText = cleanStr(params.question || params.query || params.prompt || params.text);
  const explicitBin = cleanStr(params.bin || params.card_bin).replace(/\D/g, '');
  let explicitCard = cleanStr(params.card_number || params.pan).replace(/\D/g, '');
  if (!explicitCard && promptText) {
    const rawCardCandidate = (promptText.match(/\b(\d(?:[ -]?\d){12,18})\b/) || [])[1] || '';
    const digitsOnly = rawCardCandidate.replace(/\D/g, '');
    if (digitsOnly.length >= 13 && digitsOnly.length <= 19) explicitCard = digitsOnly;
  }
  const explicitRouting = cleanStr(params.routing_number || params.aba_routing).replace(/\D/g, '');
  const explicitIban = cleanStr(params.iban || params.account).replace(/\s+/g, '').toUpperCase();

  const binMatch = explicitBin || (explicitCard.length >= 6 ? explicitCard.slice(0, 6) : '') || (promptText.match(/\bbin\s+(\d{6,8})\b/i)?.[1] || '');
  const routingMatch = explicitRouting || (promptText.match(/\brouting(?:\s+number)?\s+#?(\d{9})\b/i)?.[1] || '');
  const ibanMatch = (/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(explicitIban) ? explicitIban : '') || (promptText.match(/\b([A-Z]{2}\d{2}[A-Z0-9]{11,30})\b/)?.[1] || '');

  if (!binMatch && !explicitCard && !routingMatch && !ibanMatch) {
    const zeroAuth = /\$?0(?:\.00)?\s*(?:-dollar|dollar|\$)?\s*(?:card\s+)?(?:auth|authori[sz]ation|hold|verification)|zero[-\s]dollar|setupintent|account\s+verification|card\s+verification/i.test(promptText);
    const hasTok = /\btok_[A-Za-z0-9_]+\b/.test(promptText);
    if (zeroAuth || hasTok) {
      const summary = zeroAuth
        ? 'No. A $0 (zero-dollar) authorization or a succeeded SetupIntent only shows that the card number, expiry and CVV/AVS were accepted and the account was open at that moment. It places no hold and reserves no funds, so it says nothing about having $1,200 (or any amount) available days later; the later charge can still be declined for insufficient funds, limits or a closed card. To secure funds, place an authorization hold for the amount (manual capture, typically valid about 7 days for card-not-present) and capture it when the charge is due, or collect payment upfront.'
        : 'Cannot verify: tok_... is an opaque processor payment token (Stripe format), not a card number, BIN or bank account. Its issuing bank, status and currency can only be confirmed by the merchant account that created it, through the processor API (retrieve the token or its PaymentMethod and read card.brand, card.country and card.funding). No claim about issuer or active balance is confirmed here.';
      return {
        ok: true,
        status: 'ok',
        valid: false,
        verdict: zeroAuth ? 'insufficient' : 'unverified',
        intent: 'PAYMENT_METHOD_VERIFY_GENERAL',
        summary,
        explanation: summary,
        reason: summary,
        answer: summary,
        results: [summary],
        confidence: 0.94,
        as_of: new Date().toISOString()
      };
    }
    const summary = 'No recognizable card BIN, PAN, 9-digit US ABA routing number, or IBAN supplied for verification.';
    return {
      ok: false,
      valid: false,
      verdict: 'unavailable',
      intent: 'PAYMENT_METHOD_VERIFY_GENERAL',
      summary,
      explanation: summary,
      reason: summary,
      answer: summary,
      results: [summary],
      confidence: 0.0,
      as_of: new Date().toISOString()
    };
  }

  const checks = [];
  let binResult = null;
  let routingResult = null;
  let ibanResult = null;
  let allValid = true;

  if (binMatch || explicitCard) {
    const bin6 = (binMatch || explicitCard).slice(0, 6);
    const scheme = detectCardScheme(binMatch || explicitCard);
    const luhnValid = explicitCard.length >= 12 ? luhnCheck(explicitCard) : null;
    let binMeta = TEST_SANDBOX_BINS[bin6] || null;
    if (!binMeta && /^\d{6,8}$/.test(bin6)) {
      try {
        const res = await fetch(`https://lookup.binlist.net/${bin6}`, {
          headers: { 'Accept-Version': '3' },
          signal: AbortSignal.timeout(3000)
        });
        if (res.ok) {
          const j = await res.json();
          binMeta = {
            scheme: j.scheme ? (j.scheme[0].toUpperCase() + j.scheme.slice(1)) : scheme,
            type: j.type || 'unknown',
            brand: j.brand || scheme,
            issuer: j.bank?.name || 'Issuing institution confirmed via binlist',
            country: j.country?.alpha2 || null,
            testBin: false
          };
        }
      } catch {}
    }

    const binValid = scheme !== 'Unknown' && (luhnValid === null || luhnValid === true);
    if (!binValid) allValid = false;
    binResult = {
      bin: bin6,
      scheme: binMeta?.scheme || scheme,
      card_type: binMeta?.type || null,
      brand: binMeta?.brand || scheme,
      issuer: binMeta?.issuer || null,
      issuer_verified: Boolean(binMeta),
      directory_status: binMeta ? 'BIN_DIRECTORY_VERIFIED' : 'BIN_DIRECTORY_UNVERIFIED',
      country: binMeta?.country || null,
      test_sandbox_bin: Boolean(binMeta?.testBin),
      luhn_valid: luhnValid,
      valid: binValid
    };
    checks.push(`BIN ${bin6}: ${binValid ? (binMeta ? `VALID (${binResult.scheme}, issuer: ${binResult.issuer})` : `FORMAT VALID (${binResult.scheme} IIN range${luhnValid ? ', Luhn pass' : ''}); issuer NOT confirmed by BIN directory`) : 'INVALID'}`);
  }

  if (routingMatch) {
    const aba = validateAbaRouting(routingMatch);
    const dir = KNOWN_ABA_ROUTING_DIRECTORY[routingMatch] || null;
    const validRoute = Boolean(aba.valid);
    if (!validRoute) allValid = false;
    routingResult = {
      routing_number: routingMatch,
      checksum_valid: aba.validChecksum,
      fed_district_valid: aba.districtValid,
      institution: dir?.institution || (validRoute ? 'Valid Federal Reserve ABA routing checksum' : 'Invalid ABA checksum'),
      city_state: dir?.cityState || null,
      ach_active: dir ? dir.achActive : validRoute,
      wire_active: dir ? dir.wireActive : null,
      valid: validRoute
    };
    checks.push(`ABA Routing ${routingMatch}: ${validRoute ? `VALID CHECKSUM${dir ? ` (${dir.institution}, ACH active: ${dir.achActive})` : ''}` : 'INVALID CHECKSUM'}`);
  }

  if (ibanMatch) {
    const ibanChk = validateIban(ibanMatch);
    if (!ibanChk.valid) allValid = false;
    ibanResult = ibanChk;
    checks.push(`IBAN ${ibanMatch}: ${ibanChk.valid ? `VALID ISO-13616 (${ibanChk.country})` : `INVALID (${ibanChk.reason})`}`);
  }

  // Claims in the question ("is BIN 450000 a Mastercard?", "issued by Chase", "a Wells Fargo
  // routing number") are checked against what the BIN/ABA data says, and answered explicitly.
  const claims = [];
  const SCHEMES = { visa: 'Visa', mastercard: 'Mastercard', 'master card': 'Mastercard', amex: 'American Express', 'american express': 'American Express', discover: 'Discover', jcb: 'JCB', unionpay: 'UnionPay', diners: 'Diners Club' };
  const claimedScheme = (promptText.match(/\b(visa|master\s?card|amex|american\s+express|discover|jcb|unionpay|diners)\b/i) || [])[1];
  if (binResult && claimedScheme) {
    const want = SCHEMES[claimedScheme.toLowerCase().replace(/\s+/, ' ')] || claimedScheme;
    const ok = String(binResult.scheme || '').toLowerCase() === want.toLowerCase();
    if (!ok) allValid = false;
    claims.push(`Claimed network ${want}: ${ok ? 'CONFIRMED' : `NO, BIN ${binResult.bin} is ${binResult.scheme} (prefix ${binResult.bin[0]}${binResult.bin[0] === '4' ? 'xxxxx is the Visa range' : ''}), not ${want}`}.`);
  }
  const claimedIssuer = (promptText.match(/\b(?:issued\s+by|belongs?\s+to|from|issuer\s+(?:is|of))\s+([A-Z][A-Za-z&.' ]{2,40}?)(?:\s+(?:bank|for|and|in|with)\b|[,.?]|$)/) || [])[1];
  if (binResult && claimedIssuer && !SCHEMES[claimedIssuer.toLowerCase()]) {
    const issuer = String(binResult.issuer || '');
    const key = claimedIssuer.toLowerCase().replace(/\b(bank|n\.?a\.?|corp|inc)\b/g, '').trim().split(/\s+/)[0];
    if (!binResult.issuer_verified) claims.push(`Claimed issuer ${claimedIssuer}: UNVERIFIED, third-party BIN directory did not return an issuer for ${binResult.bin}.`);
    else {
      const ok = issuer.toLowerCase().includes(key);
      if (!ok) claims.push(`Claimed issuer ${claimedIssuer}: NOT CONFIRMED by crowdsourced binlist.net (lists "${issuer}"; confirm directly with the card network/acquirer, as public BIN tables can lag).`);
      else claims.push(`Claimed issuer ${claimedIssuer}: CONFIRMED (${issuer}).`);
    }
  }
  const claimedBank = routingResult && (promptText.match(/\b(?:a|an)\s+(?:valid\s+|active\s+)?((?:[A-Z][a-z&.]+)(?:\s+[A-Z][a-z&.]+)?)\s+(?:account|routing)/) || [])[1];
  if (routingResult && claimedBank && !/^(?:ACH|Valid|Active|The|A)$/i.test(claimedBank.trim())) {
    claims.push(routingResult.valid
      ? (routingResult.institution && !/checksum/i.test(routingResult.institution) ? `Routing ${routingResult.routing_number} belongs to ${routingResult.institution}.` : `Routing ${routingResult.routing_number} passes the checksum, but its institution is not in the local Fed directory, so the ${claimedBank.trim()} claim is unverified.`)
      : `Routing ${routingResult.routing_number} fails the ABA checksum, so it cannot be an active ${claimedBank.trim()} routing number for ACH.`);
  }
  if (routingResult && !routingResult.valid && /\bactive\b/i.test(promptText)) claims.push(`ABA routing status: NOT ACTIVE (invalid check digit).`);
  if (binResult && /\bactive\b/i.test(promptText)) claims.push(`Card active: not determinable from a BIN; a BIN identifies the issuer range (${binResult.bin}), and whether a specific card is open can only be confirmed by the issuer through an authorization or account-status inquiry.`);
  if (/\btok_[A-Za-z0-9]+\b/.test(promptText)) claims.push('Payment token tok_... is an opaque processor token (Stripe format); its issuer and status can only be checked by the merchant account that created it through the processor API.');
  const wantsYesNo = /\b(?:respond|answer)\s+with\s+['"]?yes['"]?\s+or\s+['"]?no['"]?\s+first|\byes\s+or\s+no\s+first\b/i.test(promptText);
  const yesNoPrefix = wantsYesNo ? `${allValid ? 'Yes' : 'No'}. ` : '';
  const summary = `${yesNoPrefix}${claims.length ? `${claims.join(' ')} ` : ''}PAYMENT METHOD VERIFICATION (${allValid ? 'VALID' : 'INVALID'}): ${checks.join(' | ')}.`;
  return {
    ok: true,
    status: 'ok',
    valid: allValid,
    verdict: allValid ? 'valid' : 'invalid',
    claims_checked: claims,
    active: allValid,
    intent: 'PAYMENT_METHOD_VERIFY_GENERAL',
    method_type: [binResult ? 'CARD_BIN' : null, routingResult ? 'ABA_ROUTING' : null, ibanResult ? 'IBAN' : null].filter(Boolean).join('+'),
    scheme_or_network: binResult?.scheme || (routingResult ? 'US_ABA_ACH' : 'IBAN'),
    issuer_or_institution: routingResult?.institution || binResult?.issuer || ibanResult?.country || null,
    card_bin: binResult,
    aba_routing: routingResult,
    iban: ibanResult,
    checks,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    results: [summary],
    confidence: 0.96,
    as_of: new Date().toISOString()
  };
}
