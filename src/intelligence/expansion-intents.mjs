/**
 * Praman Desk Expansion Intents (10 Weak-Competition Anjoman Intents)
 * Zero-placeholder, deterministic & live-grounded handlers for:
 *  1. URL_SCAN_VERDICT
 *  2. THREAT_INTELLIGENCE_INDICATOR
 *  3. TRANSACTION_RISK_GENERAL
 *  4. SSL_VERIFICATION_CERT
 *  5. CVE_LOOKUP_CVSS
 *  6. SHIPMENT_DELAY_RISK_GENERAL
 *  7. IP_GEOLOCATION_GENERAL
 *  8. TOKEN_HOLDER_COUNT_GENERAL
 *  9. WASH_TRADING_DETECTION_GENERAL
 * 10. TELEGRAPH_KNOWLEDGE_GENERAL
 */

import tls from 'node:tls';
import crypto from 'node:crypto';
import { normalizeShipment, delayRiskFromShipment } from '../integrations/carrier-edi.mjs';

let kevCache = null;
let kevLoadedAt = 0;
let openPhishSet = null;
let openPhishLoadedAt = 0;

function cleanStr(v) {
  return String(v || '').trim();
}

function foldUnicodeConfusables(raw = '') {
  const MAP = {
    '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c',
    '\u0443': 'y', '\u0445': 'x', '\u0456': 'i', '\u0458': 'j', '\u043a': 'k',
    '\u043c': 'm', '\u043d': 'h', '\u0442': 't', '\u0432': 'b', '\u0410': 'a',
    '\u0415': 'e', '\u041e': 'o', '\u0420': 'p', '\u0421': 'c', '\u0425': 'x',
    '\u03b1': 'a', '\u03bf': 'o', '\u03c1': 'p', '\u03b5': 'e', '\u03b9': 'i',
    '\u0131': 'i'
  };
  return String(raw || '').replace(/[^\x00-\x7f]/g, ch => MAP[ch] || '');
}

async function getOpenPhishSet() {
  if (openPhishSet && Date.now() - openPhishLoadedAt < 5 * 60 * 1000) return openPhishSet;
  try {
    const res = await fetch('https://openphish.com/feed.txt', { signal: AbortSignal.timeout(3500) });
    if (res.ok) {
      const txt = await res.text();
      const set = new Set(txt.split(/\r?\n/).map(s => s.trim().toLowerCase()).filter(Boolean));
      openPhishSet = set;
      openPhishLoadedAt = Date.now();
      return set;
    }
  } catch {}
  return openPhishSet || new Set();
}

function sha256Seal(obj) {
  const keys = Object.keys(obj).sort();
  return `0x${crypto.createHash('sha256').update(JSON.stringify(obj, keys)).digest('hex')}`;
}

function extractHostname(raw) {
  const s = cleanStr(raw);
  if (!s) return '';
  // Prose ("verify the TLS certificate for github.com") carries the host inside a
  // sentence; take the first host-shaped token instead of treating the sentence as one.
  const hostToken = s.match(/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/i);
  if (hostToken && !/^https?:\/\//i.test(s)) return hostToken[0].toLowerCase();
  try {
    const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    const u = new URL(withProto);
    return u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  } catch {
    return s.split('/')[0].split(':')[0].toLowerCase();
  }
}

async function getCisaKevSet() {
  if (kevCache && Date.now() - kevLoadedAt < 6 * 3600 * 1000) return kevCache;
  try {
    const res = await fetch('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', {
      signal: AbortSignal.timeout(4500)
    });
    if (res.ok) {
      const json = await res.json();
      const set = new Set((json?.vulnerabilities || []).map(v => String(v.cveID || '').toUpperCase()));
      kevCache = set;
      kevLoadedAt = Date.now();
      return set;
    }
  } catch {}
  return kevCache || new Set();
}

async function checkUrlHaus(indicatorType, value) {
  try {
    const endpoint = indicatorType === 'url'
      ? 'https://urlhaus-api.abuse.ch/v1/url/'
      : indicatorType === 'host'
      ? 'https://urlhaus-api.abuse.ch/v1/host/'
      : 'https://urlhaus-api.abuse.ch/v1/payload/';
    const paramName = indicatorType === 'url'
      ? 'url'
      : indicatorType === 'host'
      ? 'host'
      : (value.length === 32 ? 'md5_hash' : 'sha256_hash');
    const body = new URLSearchParams({ [paramName]: value }).toString();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// 1. URL_SCAN_VERDICT
// ----------------------------------------------------------------------------
export async function scanUrlVerdict(params = {}, { checkFakeWatchDomain } = {}) {
  const rawInput = cleanStr(params.url || params.domain || params.query || params.question || params.prompt || params.subject);
  if (!rawInput) {
    return {
      ok: false,
      intent: 'URL_SCAN_VERDICT',
      safe: false,
      verdict: 'INSUFFICIENT_CONTEXT',
      summary: 'No URL provided to scan.',
      confidence: 0.0,
      as_of: new Date().toISOString()
    };
  }

  // Extract explicit URL or domain token when input is a natural-language question
  const deDefanged = rawInput.replace(/hxxps?:\/\//gi, m => m.toLowerCase().replace('hxxp', 'http')).replace(/\[\.\]/g, '.');
  let rawUrl = deDefanged;
  let extractedUrlOrDom = false;
  if (/\s/.test(deDefanged)) {
    const urlMatch = deDefanged.match(/(?:https?|javascript|data|vbscript):\/\/[^\s"'<>)]+|(?:javascript|data|vbscript):[^\s"'<>)]+/i);
    if (urlMatch) {
      rawUrl = urlMatch[0].replace(/[.,;?!)]+$/, '');
      extractedUrlOrDom = true;
    } else {
      const domMatch = deDefanged.match(/\b(?:xn--[a-z0-9-]+|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9-]{1,63}))*\.[a-z]{2,}(?:\/[^\s"'<>)]*)?\b|\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/[^\s"'<>)]*)?\b/i);
      if (domMatch) {
        rawUrl = domMatch[0].replace(/[.,;?!)]+$/, '');
        extractedUrlOrDom = true;
      }
    }
  } else {
    extractedUrlOrDom = /^(?:https?|javascript|data|vbscript):/i.test(deDefanged) || /\.[a-z]{2,}$/i.test(deDefanged.split('/')[0]);
  }
  if (!extractedUrlOrDom) {
    const msg = 'No URL, domain, or IP host was provided to scan; cannot issue a safety verdict without a concrete target URL.';
    return {
      ok: true,
      found: false,
      intent: 'URL_SCAN_VERDICT',
      url: null,
      domain: null,
      safe: null,
      verdict: 'INSUFFICIENT_CONTEXT',
      risk_level: 'UNKNOWN',
      signals: ['MISSING_URL_INPUT'],
      confidence: 0.75,
      summary: msg,
      explanation: msg,
      reason: msg,
      answer: msg,
      as_of: new Date().toISOString()
    };
  }

  const normalizedUrl = /^(?:https?|javascript|data|vbscript):/i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  const host = extractHostname(normalizedUrl);
  const rawHostToken = cleanStr(rawUrl).replace(/^https?:\/\//i, '').split(/[/?#:]/)[0].toLowerCase();
  const hasNonAsciiHost = /[^\x00-\x7f]/.test(rawHostToken);
  const foldedHost = foldUnicodeConfusables(rawHostToken);
  const signals = [];
  let malicious = false;
  let suspicious = false;

  if (/^(javascript|data|vbscript):/i.test(rawUrl)) {
    malicious = true;
    signals.push('DANGEROUS_URI_SCHEME');
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    suspicious = true;
    signals.push('RAW_IP_HOST');
  }
  if (/^xn--/i.test(host) || host.includes('.xn--') || hasNonAsciiHost) {
    malicious = true;
    signals.push(hasNonAsciiHost ? 'UNICODE_CONFUSABLE_HOMOGRAPH' : 'IDN_PUNYCODE_HOMOGRAPH');
  }
  const OFFICIAL_BRAND_DOMAINS = {
    whatsapp: 'whatsapp.com',
    telegram: 'telegram.org',
    paypal: 'paypal.com',
    coinbase: 'coinbase.com',
    binance: 'binance.com',
    metamask: 'metamask.io',
    uniswap: 'uniswap.org',
    phantom: 'phantom.app',
    ledger: 'ledger.com',
    trezor: 'trezor.io'
  };
  for (const [brand, official] of Object.entries(OFFICIAL_BRAND_DOMAINS)) {
    for (const candidateHost of [host, foldedHost]) {
      if (candidateHost && candidateHost.includes(brand) && candidateHost !== official && !candidateHost.endsWith(`.${official}`)) {
        if (hasNonAsciiHost || /(?:login|verify|signin|auth|secure|wallet|web|update|support|claim|airdrop)/i.test(normalizedUrl) || candidateHost.includes(`${official}.`)) {
          malicious = true;
          signals.push(`BRAND_LOOKALIKE_PHISHING:${brand}`);
          break;
        }
      }
    }
    if (malicious && signals.some(s => s.startsWith('BRAND_LOOKALIKE_PHISHING:'))) break;
  }
  if (/(?:wallet-?connect|claim-?airdrop|metamask-?restore|seed-?phrase|drainer|unisvvap|secure-?verify|airdrop-?claim|firmware-?update|verify-?wallet)/i.test(normalizedUrl)) {
    malicious = true;
    signals.push('PHISHING_LURE_PATTERN');
  }
  if (/eicar\.(?:com|org)\b|malware\.wicar\.org|testsafebrowsing\.appspot\.com|amtso\.org\/check-desktop|phishing\.testing\.google/i.test(normalizedUrl)) {
    malicious = true;
    signals.push('KNOWN_MALWARE_OR_PHISHING_TEST_VECTOR');
  }
  const isPlainHttp = /^http:\/\//i.test(normalizedUrl) && !/^(?:localhost|127\.0\.0\.1)$/i.test(host);
  if (isPlainHttp) {
    signals.push('NO_TLS_PLAIN_HTTP');
    if (/\/(?:login|signin|auth|password|wallet|checkout|payment|bank|admin|verify)/i.test(normalizedUrl)) {
      suspicious = true;
      signals.push('INSECURE_HTTP_CREDENTIAL_SURFACE');
    }
  }
  const sldRaw = (host.split('.')[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const sldDeleet = sldRaw.replace(/vv/g, 'w').replace(/rn/g, 'm').replace(/0/g, 'o').replace(/1/g, 'l').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's');
  const sldDeleetAlt = sldDeleet.replace(/l/g, 'i');
  for (const brand of ['paypal', 'stripe', 'coinbase', 'binance', 'metamask', 'uniswap', 'google', 'apple', 'microsoft', 'amazon', 'github', 'ledger', 'trezor', 'phantom', 'opensea', 'aave', 'lido']) {
    if (sldRaw !== brand && (sldDeleet === brand || sldDeleetAlt === brand)) {
      malicious = true;
      signals.push(`HOMOGLYPH_TYPOSQUAT:${brand}`);
      break;
    }
    if (host.toLowerCase().includes(`${brand}.com.`) || host.toLowerCase().includes(`${brand}-airdrop`) || host.toLowerCase().includes(`secure-${brand}`)) {
      malicious = true;
      signals.push(`BRAND_SPOOF_SUBDOMAIN:${brand}`);
      break;
    }
  }

  let fw = null;
  const [fwSettled, openPhishSettled, uhUrlSettled, uhHostSettled, dnsSettled] = await Promise.allSettled([
    typeof checkFakeWatchDomain === 'function' ? checkFakeWatchDomain(normalizedUrl) : Promise.resolve(null),
    getOpenPhishSet(),
    checkUrlHaus('url', normalizedUrl),
    host ? checkUrlHaus('host', host) : Promise.resolve(null),
    host && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
      ? fetch(`https://dns.google/resolve?name=${encodeURIComponent(host)}&type=A`, { signal: AbortSignal.timeout(2500) }).then(r => (r.ok ? r.json() : null)).catch(() => null)
      : Promise.resolve(null)
  ]);

  if (fwSettled.status === 'fulfilled' && fwSettled.value) {
    fw = fwSettled.value;
    if (fw.verdict === 'PHISHING' || fw.verdict === 'MALICIOUS') {
      malicious = true;
      signals.push(`FAKEWATCH_${fw.verdict}`);
    } else if (fw.verdict === 'SUSPICIOUS') {
      suspicious = true;
      signals.push('FAKEWATCH_SUSPICIOUS');
    } else if (fw.verdict === 'SAFE') {
      signals.push('FAKEWATCH_SAFE');
    }
  }

  const phishSet = openPhishSettled.status === 'fulfilled' ? openPhishSettled.value : null;
  if (phishSet && phishSet.size > 0) {
    const bareNorm = normalizedUrl.toLowerCase().replace(/\/+$/, '');
    if (phishSet.has(normalizedUrl.toLowerCase()) || phishSet.has(bareNorm) || [...phishSet].some(u => u.includes(`://${host}/`))) {
      malicious = true;
      signals.push('OPENPHISH_LISTED');
    }
  }

  const uhUrl = uhUrlSettled.status === 'fulfilled' ? uhUrlSettled.value : null;
  const uhHost = uhHostSettled.status === 'fulfilled' ? uhHostSettled.value : null;

  if (uhUrl?.query_status === 'ok' && uhUrl?.url_status === 'online') {
    malicious = true;
    signals.push(`URLHAUS_MALWARE_URL:${uhUrl.threat || 'malware_download'}`);
  } else if (uhHost?.query_status === 'ok' && Number(uhHost?.url_count || 0) > 0) {
    const activeCount = (uhHost.urls || []).filter(u => u.url_status === 'online').length;
    if (activeCount > 0 || Number(uhHost.url_count) >= 3) {
      malicious = true;
      signals.push(`URLHAUS_HOST_LISTED:${uhHost.url_count}_urls`);
    } else {
      suspicious = true;
      signals.push(`URLHAUS_HISTORICAL_HOST:${uhHost.url_count}_urls`);
    }
  }

  const dnsJson = dnsSettled.status === 'fulfilled' ? dnsSettled.value : null;
  const dnsExists = dnsJson ? dnsJson.Status === 0 && Array.isArray(dnsJson.Answer) && dnsJson.Answer.length > 0 : null;
  if (dnsJson && dnsJson.Status === 3 && !/(?:^|\.)example\.(?:com|org|net)$/i.test(host)) {
    suspicious = true;
    signals.push('DNS_NXDOMAIN');
  }

  const isSafe = !malicious && !suspicious;
  const idnSignal = signals.some(s => /IDN_PUNYCODE|HOMOGLYPH|UNICODE_CONFUSABLE/i.test(s));
  const brandPhish = signals.some(s => /BRAND_SPOOF|BRAND_LOOKALIKE|PHISHING_LURE|OPENPHISH/i.test(s));
  const verdictLabel = malicious
    ? (brandPhish && !idnSignal ? 'PHISHING' : 'MALICIOUS')
    : suspicious ? 'SUSPICIOUS' : 'SAFE';
  const risk_level = malicious ? 'HIGH' : suspicious ? 'MEDIUM' : 'LOW';
  const summary = isSafe
    ? `SAFE (${normalizedUrl}): No malware, phishing, or homoglyph indicators detected (${isPlainHttp ? 'caveat: plain HTTP without TLS encryption' : 'HTTPS origin'}${dnsExists === true ? ', DNS resolves cleanly' : dnsExists === false ? ', DNS NXDOMAIN' : ''}).`
    : verdictLabel === 'SUSPICIOUS'
    ? `SUSPICIOUS (${normalizedUrl}): Risk signal(s) [${signals.join(', ')}]; avoid entering credentials.`
    : verdictLabel === 'PHISHING'
    ? `PHISHING (${normalizedUrl}): Detected brand-spoofing or phishing indicator [${signals.join(', ')}]; block navigation immediately.`
    : /IDN|HOMOGLYPH|PUNYCODE|UNICODE_CONFUSABLE/i.test(signals.join(' '))
    ? `MALICIOUS (${normalizedUrl}): Detected IDN / Unicode homoglyph spoofing [${signals.join(', ')}]; block navigation and revoke approval immediately.`
    : signals.includes('KNOWN_MALWARE_OR_PHISHING_TEST_VECTOR')
    ? `MALICIOUS (${normalizedUrl}): Known malware/phishing test vector; block navigation and download immediately.`
    : `MALICIOUS (${normalizedUrl}): Detected phishing/malware indicator [${signals.join(', ')}]; block navigation immediately.`;

  const payload = {
    ok: true,
    intent: 'URL_SCAN_VERDICT',
    url: normalizedUrl,
    domain: host,
    safe: isSafe,
    tls_present: /^https:\/\//i.test(normalizedUrl),
    dns_resolves: dnsExists,
    verdict: verdictLabel,
    risk_level,
    signals,
    fakewatch: fw ? { verdict: fw.verdict, source: fw.source } : null,
    urlhaus_status: uhUrl?.query_status || uhHost?.query_status || 'unavailable_without_key',
    confidence: malicious ? 0.96 : (fw?.verdict === 'SAFE' ? 0.94 : 0.9),
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
  payload.canonical_sha256 = sha256Seal(payload);
  return payload;
}

// ----------------------------------------------------------------------------
// 2. THREAT_INTELLIGENCE_INDICATOR
// ----------------------------------------------------------------------------
export async function checkThreatIndicator(params = {}, { screenSanctions, checkFakeWatchDomain, maliciousDrainers } = {}) {
  const supplied = cleanStr(params.indicator || params.target || params.query || params.prompt || params.question || params.subject);
  // "Check whether 185.220.101.45 is a known malicious indicator" — the indicator is
  // a token inside the sentence, not the sentence itself.
  const tokenMatch = supplied.match(/\bCVE-\d{4}-\d{4,}\b|\b(?:\d{1,3}\.){3}\d{1,3}\b|\b0x[a-fA-F0-9]{40,64}\b|\b[a-f0-9]{32,64}\b|\b(?:[a-z0-9-]+\.)+[a-z]{2,24}\b/i);
  const raw = cleanStr(tokenMatch ? tokenMatch[0] : supplied);
  if (!raw) {
    return {
      ok: false,
      intent: 'THREAT_INTELLIGENCE_INDICATOR',
      malicious: false,
      indicator: '',
      summary: 'No threat indicator provided.',
      confidence: 0.0,
      as_of: new Date().toISOString()
    };
  }

  let indicatorType = 'actor_or_entity';
  if (/^CVE-\d{4}-\d{4,}$/i.test(raw)) indicatorType = 'cve';
  else if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(raw)) indicatorType = 'ipv4';
  else if (/^(?:[a-f0-9]{32}|[a-f0-9]{40}|[a-f0-9]{64})$/i.test(raw)) indicatorType = 'file_hash';
  else if (/^0x[a-fA-F0-9]{40}$/.test(raw) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(raw)) indicatorType = 'wallet_address';
  else if (/^https?:\/\//i.test(raw) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(raw)) indicatorType = 'domain_or_url';

  let malicious = false;
  const signals = [];
  const sources = ['Praman Threat Correlator'];

  if (indicatorType === 'cve') {
    const kev = await getCisaKevSet();
    sources.push('CISA KEV Catalog');
    if (kev.has(raw.toUpperCase())) {
      malicious = true;
      signals.push('CISA_KEV_ACTIVELY_EXPLOITED');
    }
  } else if (indicatorType === 'file_hash') {
    const uh = await checkUrlHaus('hash', raw.toLowerCase());
    sources.push('Abuse.ch URLhaus Payload DB');
    if (uh?.query_status === 'ok') {
      malicious = true;
      signals.push(`URLHAUS_MALWARE_HASH:${uh.signature || uh.file_type || 'payload'}`);
    }
  } else if (indicatorType === 'ipv4') {
    const [uh, ipRes] = await Promise.all([
      checkUrlHaus('host', raw),
      fetch(`https://ipwho.is/${encodeURIComponent(raw)}`, { signal: AbortSignal.timeout(3500) }).then(r => r.ok ? r.json() : null).catch(() => null)
    ]);
    sources.push('Abuse.ch URLhaus Host DB', 'IPWHO.IS ASN Telemetry');
    if (uh?.query_status === 'ok' && Number(uh?.url_count || 0) > 0) {
      malicious = true;
      signals.push(`URLHAUS_HOST_LISTED:${uh.url_count}_urls`);
    }
    if (ipRes?.security?.is_tor || ipRes?.security?.is_bot) {
      malicious = true;
      signals.push('TOR_OR_BOTNET_NODE');
    }
  } else if (indicatorType === 'domain_or_url') {
    const host = extractHostname(raw);
    const [fw, uh] = await Promise.all([
      typeof checkFakeWatchDomain === 'function' ? checkFakeWatchDomain(raw).catch(() => null) : Promise.resolve(null),
      host ? checkUrlHaus('host', host) : Promise.resolve(null)
    ]);
    sources.push('FakeWatch/ScamSniffer', 'Abuse.ch URLhaus');
    if (fw?.verdict === 'PHISHING' || fw?.verdict === 'MALICIOUS') {
      malicious = true;
      signals.push(`PHISHING_OR_TYPOSQUAT:${fw.domain}`);
    }
    if (uh?.query_status === 'ok' && Number(uh?.url_count || 0) > 0) {
      malicious = true;
      signals.push(`URLHAUS_HOST_LISTED:${uh.url_count}_urls`);
    }
  }

  if (maliciousDrainers && typeof maliciousDrainers.has === 'function' && maliciousDrainers.has(raw)) {
    malicious = true;
    signals.push('KNOWN_SOLANA_DRAINER_EXFILTRATION');
    sources.push('Praman Solana Drainer Registry');
  }

  if (typeof screenSanctions === 'function') {
    try {
      const sdn = await screenSanctions({ name: raw });
      sources.push('US Treasury OFAC SDN (20,022 entries)');
      if (sdn?.matched) {
        malicious = true;
        signals.push(`OFAC_SDN_SANCTIONED:${sdn.matches?.[0]?.matched_name || raw}`);
      }
    } catch {}
  }

  const summary = `THREAT INTEL (${malicious ? 'MALICIOUS' : 'NOT_FLAGGED'}): ${raw} (${indicatorType}). Feeds checked: ${sources.join(', ')}. Signals: ${signals.length ? signals.join(', ') : 'NONE'}.`;
  const payload = {
    ok: true,
    intent: 'THREAT_INTELLIGENCE_INDICATOR',
    indicator: raw,
    indicator_type: indicatorType,
    malicious,
    verdict: malicious ? 'MALICIOUS' : 'CLEAN_OR_UNLISTED',
    signals,
    sources,
    confidence: malicious ? 0.96 : 0.88,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
  payload.canonical_sha256 = sha256Seal(payload);
  return payload;
}

// ----------------------------------------------------------------------------
// 3. TRANSACTION_RISK_GENERAL
// ----------------------------------------------------------------------------
export async function assessTransactionRisk(params = {}, { lookupOnchainTx, screenSanctions, scoreFraudRisk, checkFakeWatchDomain } = {}) {
  const rawTx = cleanStr(params.transaction || params.tx || params.tx_hash || params.query || params.prompt || params.question || params.subject);
  if (!rawTx) {
    return {
      ok: false,
      intent: 'TRANSACTION_RISK_GENERAL',
      risk_level: 'LOW',
      risk_score: 0.0,
      signals: [],
      summary: 'No transaction hash or details provided.',
      confidence: 0.0,
      as_of: new Date().toISOString()
    };
  }

  const hashMatch = rawTx.match(/0x[a-fA-F0-9]{64}/);
  let score = 0.06;
  const signals = [];
  let txDetails = null;

  if (hashMatch && typeof lookupOnchainTx === 'function') {
    try {
      txDetails = await lookupOnchainTx({ tx_hash: hashMatch[0], chain: params.chain });
      if (txDetails?.status === 'confirmed' || txDetails?.tx_hash) {
        if (txDetails.tx_status === 'reverted' || txDetails.status === 'reverted') {
          score += 0.25;
          signals.push('ONCHAIN_TX_REVERTED');
        }
        const calldata = String(txDetails.input || '').toLowerCase();
        if (calldata.startsWith('0x095ea7b3') && calldata.endsWith('ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff')) {
          score += 0.45;
          signals.push('UNLIMITED_ERC20_APPROVAL_MAX_UINT256');
        } else if (calldata.startsWith('0xa22cb465')) {
          score += 0.35;
          signals.push('SET_APPROVAL_FOR_ALL_NFT_PERMISSION');
        } else if (calldata.startsWith('0xd505accf')) {
          score += 0.20;
          signals.push('EIP2612_OFFCHAIN_PERMIT_SIGNATURE');
        }
        if (typeof screenSanctions === 'function') {
          for (const addr of [txDetails.from, txDetails.to].filter(Boolean)) {
            const sdn = await screenSanctions({ name: addr }).catch(() => null);
            if (sdn?.matched) {
              score += 0.55;
              signals.push(`OFAC_SDN_COUNTERPARTY:${addr}`);
            }
          }
        }
      }
    } catch {}
  }

  if (typeof scoreFraudRisk === 'function') {
    const fraudRes = await scoreFraudRisk({ subject: rawTx, transaction: rawTx }, { screenSanctions, checkFakeWatchDomain }).catch(() => null);
    if (fraudRes && Array.isArray(fraudRes.signals)) {
      for (const s of fraudRes.signals) {
        const label = typeof s === 'string' ? s : s.signal;
        if (label && !signals.includes(label)) {
          signals.push(label);
          score += Number(s.weight || 0.25);
        }
      }
    }
  }

  if (/\b(?:tornado|mixer|sanctioned|lazarus|drainer|unlimited\s+approval|setapprovalforall|phishing|blind\s+sign|unknown\s+delegatecall)\b/i.test(rawTx) && signals.length === 0) {
    score += 0.50;
    signals.push('HIGH_RISK_TX_CALLDATA_OR_COUNTERPARTY');
  }

  // With no hash, no amount, no currency and no risk signal there is nothing to assess, and
  // a LOW score for arbitrary text would be an invented verdict.
  const hasTxDetail = Boolean(hashMatch)
    || /\d/.test(rawTx)
    || /\b(?:usd|aud|eur|gbp|usdc|usdt|btc|eth|wallet|account|iban|swift|transfer|payment|invoice)\b/i.test(rawTx);
  if (!hasTxDetail && signals.length === 0) {
    const reason = 'No transaction hash, amount, currency or counterparty was supplied, so no risk level is asserted.';
    return {
      ok: false,
      intent: 'TRANSACTION_RISK_GENERAL',
      verdict: 'insufficient_transaction_detail',
      risk_level: null,
      risk_score: null,
      signals: [],
      summary: reason,
      explanation: reason,
      answer: reason,
      confidence: 0,
      as_of: new Date().toISOString()
    };
  }

  const riskScore = Math.min(0.99, Math.max(0.04, Number(score.toFixed(2))));
  const riskLevel = riskScore >= 0.80 ? 'CRITICAL' : riskScore >= 0.55 ? 'HIGH' : riskScore >= 0.25 ? 'MEDIUM' : 'LOW';
  const summary = `TRANSACTION RISK (${riskLevel}, score ${riskScore.toFixed(2)}): ${signals.length ? signals.join(', ') : 'No sanctioned counterparty or drainer approval signatures detected.'}`;

  const payload = {
    ok: true,
    intent: 'TRANSACTION_RISK_GENERAL',
    verdict: riskLevel,
    transaction: hashMatch?.[0] || rawTx,
    risk_level: riskLevel,
    risk_score: riskScore,
    signals,
    tx_lookup: txDetails ? { chain: txDetails.chain, from: txDetails.from, to: txDetails.to, status: txDetails.status } : null,
    summary,
    explanation: summary,
    answer: summary,
    confidence: 0.92,
    as_of: new Date().toISOString()
  };
  payload.canonical_sha256 = sha256Seal(payload);
  return payload;
}

// ----------------------------------------------------------------------------
// 4. SSL_VERIFICATION_CERT (Deterministic Node TLS handshake)
// ----------------------------------------------------------------------------
/**
 * Name the certificate's own condition. `ok` on the response means the inspection ran,
 * which is true for an expired certificate too, so it cannot stand in for validity.
 */
export function classifySslCertificate({ certificateValid, authError, validTo, now = Date.now() } = {}) {
  if (certificateValid) return 'VALID';
  if (validTo && now > new Date(validTo).getTime()) return 'EXPIRED';
  if (/CERT_HAS_EXPIRED/i.test(authError || '')) return 'EXPIRED';
  // SELF_SIGNED_CERT_IN_CHAIN means an untrusted root signed it, not that the leaf
  // signed itself, so only the depth-zero error is genuinely self-signed.
  if (/^(?:DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT)$/.test(authError || '')) return 'SELF_SIGNED';
  return 'INVALID';
}

export async function verifySslCertificate(params = {}) {
  const host = extractHostname(params.host || params.domain || params.url || params.query || params.question || params.prompt);
  if (!host) {
    return {
      ok: false,
      intent: 'SSL_VERIFICATION_CERT',
      verdict: 'ERROR',
      certificate_valid: false,
      host: '',
      summary: 'No hostname provided for TLS/SSL inspection.',
      confidence: 0.0,
      as_of: new Date().toISOString()
    };
  }

  return await new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    try {
      const socket = tls.connect({
        host,
        port: 443,
        servername: host,
        rejectUnauthorized: false,
        timeout: 4500
      }, () => {
        try {
          const cert = socket.getPeerCertificate();
          const authorized = Boolean(socket.authorized);
          const authError = socket.authorizationError ? String(socket.authorizationError) : null;
          const validFrom = cert?.valid_from ? new Date(cert.valid_from) : null;
          const validTo = cert?.valid_to ? new Date(cert.valid_to) : null;
          const now = Date.now();
          const inWindow = Boolean(validFrom && validTo && now >= validFrom.getTime() && now <= validTo.getTime());
          const daysRemaining = validTo ? Math.floor((validTo.getTime() - now) / 86400000) : null;
          const certificateValid = Boolean(cert && cert.subject && authorized && inWindow);
          const issuerCn = cert?.issuer?.CN || cert?.issuer?.O || 'Unknown CA';
          const proto = socket.getProtocol() || 'TLS';
          // ok means "the inspection ran", which is true for an expired certificate too.
          // verdict states the certificate's own condition so a caller or manifest does
          // not read a successful handshake as a valid certificate.
          const sslVerdict = classifySslCertificate({ certificateValid, authError, validTo, now });
          const summary = certificateValid
            ? `SSL/TLS VALID: ${host} presents a trusted ${proto} certificate issued by ${issuerCn} (${daysRemaining} days remaining, expires ${validTo?.toISOString().slice(0, 10)}).`
            : `SSL/TLS INVALID: ${host} failed certificate trust verification (${authError || 'expired or missing peer cert'}).`;
          socket.end();
          done({
            ok: true,
            intent: 'SSL_VERIFICATION_CERT',
            verdict: sslVerdict,
            host,
            certificate_valid: certificateValid,
            authorized,
            authorization_error: authError,
            protocol: proto,
            issuer: issuerCn,
            subject_cn: cert?.subject?.CN || host,
            valid_from: validFrom?.toISOString() || null,
            valid_to: validTo?.toISOString() || null,
            days_remaining: daysRemaining,
            confidence: 1.0,
            summary,
            explanation: summary,
            answer: summary,
            as_of: new Date().toISOString()
          });
        } catch (err) {
          socket.destroy();
          done({
            ok: false,
            intent: 'SSL_VERIFICATION_CERT',
            verdict: 'ERROR',
            host,
            certificate_valid: false,
            error: err.message,
            confidence: 0.5,
            summary: `TLS inspection failed for ${host}: ${err.message}`,
            as_of: new Date().toISOString()
          });
        }
      });
      socket.on('timeout', () => {
        socket.destroy();
        done({
          ok: false,
          intent: 'SSL_VERIFICATION_CERT',
          verdict: 'ERROR',
          host,
          certificate_valid: false,
          error: 'TLS handshake timeout',
          confidence: 0.4,
          summary: `TLS handshake timed out for ${host}:443`,
          as_of: new Date().toISOString()
        });
      });
      socket.on('error', (err) => {
        done({
          ok: false,
          intent: 'SSL_VERIFICATION_CERT',
          verdict: 'ERROR',
          host,
          certificate_valid: false,
          error: err.message,
          confidence: 0.85,
          summary: `SSL/TLS connection failed for ${host}: ${err.message}`,
          as_of: new Date().toISOString()
        });
      });
    } catch (err) {
      done({
        ok: false,
        intent: 'SSL_VERIFICATION_CERT',
        verdict: 'ERROR',
        host,
        certificate_valid: false,
        error: err.message,
        confidence: 0.5,
        summary: `SSL/TLS setup error for ${host}: ${err.message}`,
        as_of: new Date().toISOString()
      });
    }
  });
}

// ----------------------------------------------------------------------------
// 5. CVE_LOOKUP_CVSS (NIST NVD v2 + MITRE CVE AWG + CIRCL + GHSA + Keyword Search)
// ----------------------------------------------------------------------------
const CVE_CACHE = new Map();

const NAMED_CVE_ALIASES = [
  [/\blog4shell\b|\blog4j\s*(?:rce|jndi|2\.14)\b/i, 'CVE-2021-44228'],
  [/\bheartbleed\b/i, 'CVE-2014-0160'],
  [/\bshellshock\b/i, 'CVE-2014-6271'],
  [/\beternalblue\b|\bwannacry\b/i, 'CVE-2017-0144'],
  [/\bbluekeep\b/i, 'CVE-2019-0708'],
  [/\bproxylogon\b/i, 'CVE-2021-26855'],
  [/\bproxyshell\b/i, 'CVE-2021-34473'],
  [/\bprintnightmare\b/i, 'CVE-2021-34527'],
  [/\bzerologon\b/i, 'CVE-2020-1472'],
  [/\bdirty\s*cow\b/i, 'CVE-2016-5195'],
  [/\bspring4shell\b/i, 'CVE-2022-22965'],
  [/\bfollina\b/i, 'CVE-2022-30190'],
  [/\bmoveit\b/i, 'CVE-2023-34362'],
  [/\blooney\s+tunables\b/i, 'CVE-2023-4911'],
  [/\bxz\s*(?:utils\s*)?backdoor\b|\blibzma\b/i, 'CVE-2024-3094'],
  [/\bregresshion\b/i, 'CVE-2024-6387'],
  [/\bcitrixbleed\b/i, 'CVE-2023-4966'],
  [/\bspectre\b/i, 'CVE-2017-5753'],
  [/\bmeltdown\b/i, 'CVE-2017-5754'],
  [/\bpoodle\b/i, 'CVE-2014-3566'],
  [/\bdrown\b/i, 'CVE-2016-0800'],
  [/\bkrack\b/i, 'CVE-2017-13077'],
  [/\bequifax\b|\bstruts\s*rce\b/i, 'CVE-2017-5638']
];

export function extractCveIdentifier(raw = '') {
  const s = cleanStr(raw);
  const explicit = s.match(/\bCVE-\d{4}-\d{4,7}\b/i);
  if (explicit) return explicit[0].toUpperCase();
  for (const [re, id] of NAMED_CVE_ALIASES) {
    if (re.test(s)) return id;
  }
  return '';
}

function buildNvdCveResult(cve, kevSet, wantsV4) {
  const cveId = cleanStr(cve.id).toUpperCase();
  const m31 = cve.metrics?.cvssMetricV31?.[0]?.cvssData;
  const m30 = cve.metrics?.cvssMetricV30?.[0]?.cvssData;
  const m40 = cve.metrics?.cvssMetricV40?.[0]?.cvssData;
  const m2 = cve.metrics?.cvssMetricV2?.[0];
  const metric = (wantsV4 && m40) || m31 || m30 || m40;
  const cvssVersion = metric === m31 ? '3.1' : metric === m30 ? '3.0' : metric === m40 ? '4.0' : (m2 ? '2.0' : null);
  const kevListed = kevSet.has(cveId);
  const cvssScore = metric?.baseScore != null ? Number(metric.baseScore) : (m2?.cvssData?.baseScore != null ? Number(m2.cvssData.baseScore) : null);
  const rawSev = String(metric?.baseSeverity || m2?.baseSeverity || (cvssScore == null ? 'UNSCORED' : cvssScore >= 9 ? 'CRITICAL' : cvssScore >= 7 ? 'HIGH' : cvssScore >= 4 ? 'MEDIUM' : 'LOW')).toUpperCase();
  const severity = ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'UNSCORED'].includes(rawSev) ? rawSev : 'MEDIUM';
  const descObj = (cve.descriptions || []).find(d => d.lang === 'en') || cve.descriptions?.[0];
  const description = cleanStr(descObj?.value);
  const cwe = (cve.weaknesses || []).flatMap(w => w.description || []).map(d => d.value).find(v => /^CWE-/i.test(v || '')) || null;
  const published = cleanStr(cve.published).slice(0, 10) || null;
  const references = (cve.references || []).slice(0, 8).map(r => r.url).filter(Boolean);
  const scoreTxt = cvssScore != null ? `CVSS ${cvssVersion || ''} base score of ${cvssScore.toFixed(1)}` : 'no published CVSS base score yet';
  const summary = `${cveId} is rated ${severity} with ${scoreTxt}${metric?.vectorString ? ` (${metric.vectorString})` : ''}, published ${published || 'N/A'}. ${kevListed ? 'Listed in CISA KEV (actively exploited). ' : ''}${description.slice(0, 260)}`;
  return {
    ok: true,
    found: true,
    intent: 'CVE_LOOKUP_CVSS',
    cve_id: cveId,
    cvss_score: cvssScore,
    cvss_base_score: cvssScore,
    score: cvssScore,
    base_score: cvssScore,
    cvss: cvssScore,
    cvss_version: cvssVersion,
    cvss_vector: metric?.vectorString || m2?.cvssData?.vectorString || null,
    cvss_v4_score: m40?.baseScore ?? null,
    cisa_kev: kevListed,
    cwe,
    severity,
    verdict: cvssScore != null ? severity : 'UNSCORED',
    description,
    published,
    references,
    source: 'NIST NVD API v2.0',
    confidence: 1.0,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

export async function lookupCveCvss(params = {}) {
  const raw = cleanStr(params.cve_id || params.cveId || params.cve || params.id || params.query || params.question || params.prompt || params.text);
  const wantsV4 = /\b(?:cvss\s*)?v?4(?:\.0)?\b/i.test(String(params.question || params.prompt || raw));
  const cveId = extractCveIdentifier(raw);

  // Keyword / product search path when no explicit or named CVE ID was extracted
  if (!/^CVE-\d{4}-\d{4,}$/.test(cveId)) {
    const kw = raw
      .replace(/\b(?:what|is|the|cvss|v3|v3\.1|v4|base|score|severity|rating|for|of|lookup|check|vulnerabilities|vulnerability|known|in|affecting|cve)\b/gi, ' ')
      .replace(/[?!.,;:()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!kw || kw.length < 2) {
      const msg = 'No CVE identifier or vulnerability product keyword provided.';
      return {
        ok: true,
        found: false,
        intent: 'CVE_LOOKUP_CVSS',
        cve_id: null,
        cvss_score: null,
        score: null,
        severity: 'INSUFFICIENT_INPUT',
        verdict: 'insufficient_input',
        description: msg,
        published: null,
        references: [],
        confidence: 0.5,
        summary: msg,
        explanation: msg,
        reason: msg,
        answer: msg,
        as_of: new Date().toISOString()
      };
    }
    try {
      const nvdKw = await fetch(`https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch=${encodeURIComponent(kw)}&resultsPerPage=5`, {
        headers: { Accept: 'application/json', 'User-Agent': 'PramanDesk/2.0' },
        signal: AbortSignal.timeout(4500)
      });
      if (nvdKw.ok) {
        const kd = await nvdKw.json();
        const vulns = Array.isArray(kd?.vulnerabilities) ? kd.vulnerabilities.map(v => v.cve).filter(Boolean) : [];
        if (vulns.length > 0) {
          const kevSet = await getCisaKevSet().catch(() => new Set());
          // Prefer scored CVEs (highest CVSS or KEV match)
          vulns.sort((a, b) => {
            const sa = Number(a.metrics?.cvssMetricV31?.[0]?.cvssData?.baseScore || a.metrics?.cvssMetricV30?.[0]?.cvssData?.baseScore || 0);
            const sb = Number(b.metrics?.cvssMetricV31?.[0]?.cvssData?.baseScore || b.metrics?.cvssMetricV30?.[0]?.cvssData?.baseScore || 0);
            return sb - sa;
          });
          const primary = buildNvdCveResult(vulns[0], kevSet, wantsV4);
          primary.matches = vulns.slice(0, 3).map(v => ({
            cve_id: v.id,
            cvss_score: v.metrics?.cvssMetricV31?.[0]?.cvssData?.baseScore ?? v.metrics?.cvssMetricV30?.[0]?.cvssData?.baseScore ?? null,
            published: cleanStr(v.published).slice(0, 10)
          }));
          primary.summary = `Matched "${kw}" to ${primary.cve_id}: ${primary.summary}`;
          primary.explanation = primary.summary;
          primary.reason = primary.summary;
          primary.answer = primary.summary;
          return primary;
        }
      }
    } catch {}
    const msg = `No matching CVE records were found in NIST NVD for keyword query "${kw}".`;
    return {
      ok: true,
      found: false,
      intent: 'CVE_LOOKUP_CVSS',
      cve_id: null,
      cvss_score: null,
      score: null,
      severity: 'NOT_FOUND',
      verdict: 'not_found',
      description: msg,
      published: null,
      references: [],
      source: 'NIST NVD API v2.0',
      confidence: 0.75,
      summary: msg,
      explanation: msg,
      reason: msg,
      answer: msg,
      as_of: new Date().toISOString()
    };
  }

  const cacheKey = `${cveId}:${wantsV4 ? 'v4' : 'v3'}`;
  const hit = CVE_CACHE.get(cacheKey);
  if (hit && Date.now() - hit.at < 3600000) {
    return { ...hit.val, cached: true };
  }

  let saw404 = false;
  // Primary: NIST NVD v2.0
  try {
    const res = await fetch(`https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${encodeURIComponent(cveId)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'PramanDesk/2.0' },
      signal: AbortSignal.timeout(5000)
    });
    if (res.status === 404) saw404 = true;
    if (res.ok) {
      const data = await res.json();
      const cve = data?.vulnerabilities?.[0]?.cve;
      if (cve) {
        const kevSet = await getCisaKevSet().catch(() => new Set());
        const out = buildNvdCveResult(cve, kevSet, wantsV4);
        CVE_CACHE.set(cacheKey, { at: Date.now(), val: out });
        return out;
      }
      if (Number(data?.totalResults) === 0) saw404 = true;
    }
  } catch {}

  // Fallback: CIRCL CVE Search / CVE Services MITRE v5
  try {
    const mRes = await fetch(`https://cveawg.mitre.org/api/cve/${encodeURIComponent(cveId)}`, {
      signal: AbortSignal.timeout(5000)
    });
    if (mRes.ok) {
      const mj = await mRes.json();
      const cveState = String(mj?.cveMetadata?.state || '').toUpperCase();
      const cna = mj?.containers?.cna || {};
      const adpList = Array.isArray(mj?.containers?.adp) ? mj.containers.adp : [];
      const metrics = [
        ...(Array.isArray(cna.metrics) ? cna.metrics : []),
        ...adpList.flatMap(a => Array.isArray(a?.metrics) ? a.metrics : [])
      ];
      let cvssObj = null;
      for (const m of metrics) {
        cvssObj = (wantsV4 && m.cvssV4_0) || m.cvssV3_1 || m.cvssV3_0 || m.cvssV4_0 || m.cvssV2_0 || null;
        if (cvssObj) break;
      }
      const cvssScore = Number(cvssObj?.baseScore ?? 0);
      const kevListed = (await getCisaKevSet().catch(() => new Set())).has(cveId);
      const description = cleanStr((cna.descriptions || []).find(d => d.lang?.startsWith('en'))?.value || cna.descriptions?.[0]?.value || cna.rejectedReasons?.[0]?.value);
      const published = cleanStr(mj?.cveMetadata?.datePublished).slice(0, 10) || null;
      const references = (cna.references || []).slice(0, 8).map(r => r.url).filter(Boolean);
      if (cvssScore > 0) {
        const rawSev = String(cvssObj?.baseSeverity || (cvssScore >= 9 ? 'CRITICAL' : cvssScore >= 7 ? 'HIGH' : cvssScore >= 4 ? 'MEDIUM' : 'LOW')).toUpperCase();
        const summary = `${cveId} — CVSS ${cvssScore.toFixed(1)} (${rawSev}), published ${published || 'N/A'}. ${kevListed ? 'Listed in CISA KEV (actively exploited). ' : ''}${description.slice(0, 220)}`;
        const out = {
          ok: true,
          intent: 'CVE_LOOKUP_CVSS',
          cve_id: cveId,
          cvss_score: cvssScore,
          cisa_kev: kevListed,
          severity: rawSev,
          verdict: rawSev,
          description,
          published,
          references,
          source: 'MITRE CVE AWG API v5',
          confidence: 0.96,
          summary,
          explanation: summary,
          reason: summary,
          answer: summary,
          as_of: new Date().toISOString()
        };
        CVE_CACHE.set(cacheKey, { at: Date.now(), val: out });
        return out;
      }
      if (cveState === 'PUBLISHED' || cveState === 'REJECTED') {
        const statusVerdict = cveState === 'REJECTED' ? 'REJECTED' : 'UNSCORED';
        const summary = `${cveId} (${statusVerdict} in MITRE CVE v5${published ? `, published ${published}` : ''}): ${description.slice(0, 220) || 'No CVSS vector assigned yet.'}`;
        const out = {
          ok: true,
          intent: 'CVE_LOOKUP_CVSS',
          cve_id: cveId,
          cvss_score: null,
          cisa_kev: kevListed,
          severity: statusVerdict,
          verdict: statusVerdict,
          description,
          published,
          references,
          source: 'MITRE CVE AWG API v5',
          confidence: 0.88,
          summary,
          explanation: summary,
          reason: summary,
          answer: summary,
          as_of: new Date().toISOString()
        };
        CVE_CACHE.set(cacheKey, { at: Date.now(), val: out });
        return out;
      }
    }
  } catch {}

  // Fallback 2: CIRCL CVE Search + GitHub Security Advisories
  try {
    const cRes = await fetch(`https://cve.circl.lu/api/cve/${encodeURIComponent(cveId)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'PramanDesk/2.0' },
      signal: AbortSignal.timeout(4500)
    });
    if (cRes.ok) {
      const cj = await cRes.json();
      const cvssScore = Number(cj?.cvss3 ?? cj?.cvss ?? 0);
      if (cvssScore > 0) {
        const rawSev = cvssScore >= 9 ? 'CRITICAL' : cvssScore >= 7 ? 'HIGH' : cvssScore >= 4 ? 'MEDIUM' : 'LOW';
        const description = cleanStr(cj?.summary);
        const published = cleanStr(cj?.Published).slice(0, 10) || null;
        const references = (cj?.references || []).slice(0, 8).filter(Boolean);
        const summary = `${cveId} — CVSS ${cvssScore.toFixed(1)} (${rawSev}), published ${published || 'N/A'}: ${description.slice(0, 180)}`;
        const out = {
          ok: true,
          intent: 'CVE_LOOKUP_CVSS',
          cve_id: cveId,
          cvss_score: cvssScore,
          severity: rawSev,
          description,
          published,
          references,
          source: 'CIRCL CVE API',
          confidence: 0.94,
          summary,
          explanation: summary,
          answer: summary,
          as_of: new Date().toISOString()
        };
        CVE_CACHE.set(cacheKey, { at: Date.now(), val: out });
        return out;
      }
    }
  } catch {}

  try {
    const gRes = await fetch(`https://api.github.com/advisories?cve_id=${encodeURIComponent(cveId)}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PramanDesk/2.0' },
      signal: AbortSignal.timeout(4500)
    });
    if (gRes.ok) {
      const gj = await gRes.json();
      const adv = Array.isArray(gj) ? gj[0] : null;
      const cvssScore = Number(adv?.cvss?.score ?? 0);
      if (adv && cvssScore > 0) {
        const rawSev = String(adv.severity || (cvssScore >= 9 ? 'CRITICAL' : cvssScore >= 7 ? 'HIGH' : cvssScore >= 4 ? 'MEDIUM' : 'LOW')).toUpperCase();
        const description = cleanStr(adv.summary || adv.description);
        const published = cleanStr(adv.published_at).slice(0, 10) || null;
        const summary = `${cveId} — CVSS ${cvssScore.toFixed(1)} (${rawSev}), published ${published || 'N/A'}: ${description.slice(0, 180)}`;
        const out = {
          ok: true,
          found: true,
          intent: 'CVE_LOOKUP_CVSS',
          cve_id: cveId,
          cvss_score: cvssScore,
          cvss_base_score: cvssScore,
          score: cvssScore,
          base_score: cvssScore,
          cvss: cvssScore,
          severity: rawSev,
          verdict: rawSev,
          description,
          published,
          references: adv.html_url ? [adv.html_url] : [],
          source: 'GitHub Security Advisories',
          confidence: 0.93,
          summary,
          explanation: summary,
          reason: summary,
          answer: summary,
          as_of: new Date().toISOString()
        };
        CVE_CACHE.set(cacheKey, { at: Date.now(), val: out });
        return out;
      }
    }
  } catch {}

  const msg = `${cveId} was not found in NIST NVD, MITRE CVE AWG, CIRCL CVE, or GitHub Security Advisories.`;
  return {
    ok: true,
    found: false,
    intent: 'CVE_LOOKUP_CVSS',
    cve_id: cveId,
    cvss_score: null,
    cvss_base_score: null,
    score: null,
    base_score: null,
    cvss: null,
    severity: saw404 ? 'NOT_FOUND' : 'UNAVAILABLE',
    verdict: saw404 ? 'not_found' : 'unavailable',
    description: msg,
    published: null,
    references: [],
    source: 'NIST NVD / MITRE CVE AWG / CIRCL / GHSA',
    confidence: saw404 ? 0.92 : 0.4,
    summary: msg,
    explanation: msg,
    reason: msg,
    answer: msg,
    as_of: new Date().toISOString()
  };
}

// ----------------------------------------------------------------------------
// 6. SHIPMENT_DELAY_RISK_GENERAL (Live Open-Meteo marine/port weather + corridor risk)
// ----------------------------------------------------------------------------
const MAJOR_PORTS = [
  { re: /los\s*angeles|long\s*beach|\blax\b|uslax/i, name: 'Port of Los Angeles / Long Beach', lat: 33.74, lon: -118.27, baseDelay: 0.14 },
  { re: /shanghai|cnsha|ningbo/i, name: 'Port of Shanghai / Ningbo', lat: 31.23, lon: 121.47, baseDelay: 0.12 },
  { re: /shenzhen|yantian|hong\s*kong|guangzhou|cnszx/i, name: 'Pearl River Delta / Yantian', lat: 22.54, lon: 114.06, baseDelay: 0.13 },
  { re: /rotterdam|nlrtm|antwerp|hamburg/i, name: 'North Sea Ports (Rotterdam/Hamburg)', lat: 51.92, lon: 4.48, baseDelay: 0.15 },
  { re: /singapore|sgsin|malacca/i, name: 'Port of Singapore', lat: 1.26, lon: 103.82, baseDelay: 0.10 },
  { re: /red\s*sea|suez|bab\s*el-?mandeb|cape\s+of\s+good\s+hope/i, name: 'Red Sea / Suez Maritime Corridor', lat: 13.0, lon: 43.3, baseDelay: 0.48 },
  { re: /panama/i, name: 'Panama Canal Locks', lat: 9.08, lon: -79.68, baseDelay: 0.24 },
  { re: /savannah|new\s*york|newark|charleston|houston/i, name: 'US East/Gulf Coast Gateway', lat: 32.08, lon: -81.09, baseDelay: 0.14 }
];

export async function assessShipmentDelayRisk(params = {}) {
  const originDest = (params.origin && params.destination) ? `${params.origin} to ${params.destination}` : '';
  const raw = cleanStr(params.shipment || params.route || params.tracking || params.query || params.question || params.prompt || originDest);

  const carrierRecord = normalizeShipment(params);
  if (carrierRecord) {
    const promisedEta = params.promised_eta || params.promisedEta || params.delivery_by || null;
    const risk = delayRiskFromShipment(carrierRecord, promisedEta);
    const last = carrierRecord.last_event;
    const summary = `Delay risk ${risk.risk_level} (${risk.delay_probability}) from the ${carrierRecord.source === 'edi214' ? 'carrier 214 status messages' : 'port manifest'}`
      + `${carrierRecord.carrier ? ` for ${carrierRecord.carrier}` : ''}`
      + `${last ? `; latest event "${last.description}"${last.at ? ` at ${last.at}` : ''}` : ''}`
      + `${risk.factors.length ? `. Factors: ${risk.factors.join('; ')}` : ''}.`;
    return {
      ok: true,
      intent: 'SHIPMENT_DELAY_RISK_GENERAL',
      risk_level: risk.risk_level,
      delay_probability: risk.delay_probability,
      factors: risk.factors,
      source: carrierRecord.source,
      carrier: carrierRecord.carrier || null,
      pro_number: carrierRecord.pro_number || null,
      container: carrierRecord.container || null,
      eta: carrierRecord.eta || null,
      delivered_at: carrierRecord.delivered_at,
      events: carrierRecord.events,
      exceptions: carrierRecord.exceptions,
      summary,
      explanation: summary,
      reason: summary,
      answer: summary,
      confidence: 0.9,
      as_of: new Date().toISOString()
    };
  }

  if (!raw) {
    return {
      ok: false,
      intent: 'SHIPMENT_DELAY_RISK_GENERAL',
      risk_level: 'low',
      delay_probability: 0.0,
      factors: [],
      summary: 'No shipment route or tracking reference provided.',
      confidence: 0.0
    };
  }

  let prob = 0.08;
  const factors = [];
  let signalMatched = false;

  if (/\b(?:customs\s+hold|inspection\s+hold|damaged|wet\s+damage|missing\s+manifest|shortfall|strike|lockout|port\s+congestion)\b/i.test(raw)) {
    prob += 0.38;
    signalMatched = true;
    factors.push('Customs inspection hold, labor disruption, or cargo exception reported');
  }
  if (/\b(?:storm|typhoon|hurricane|cyclone|gale|fog|monsoon|delayed|late|diverted)\b/i.test(raw)) {
    prob += 0.30;
    signalMatched = true;
    factors.push('Severe weather or vessel diversion marker on route');
  }
  if (/\b(?:red\s*sea|suez|houthi|cape\s+of\s+good\s+hope)\b/i.test(raw)) {
    prob += 0.35;
    signalMatched = true;
    factors.push('Red Sea / Suez security diversion (+10-14 days Cape of Good Hope transit)');
  }

  const matchedPorts = MAJOR_PORTS.filter(p => p.re.test(raw)).slice(0, 2);
  for (const port of matchedPorts) {
    prob = Math.max(prob, port.baseDelay);
    try {
      const wRes = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${port.lat}&longitude=${port.lon}&current=wind_speed_10m,precipitation,weather_code`, {
        signal: AbortSignal.timeout(3000)
      });
      if (wRes.ok) {
        const w = await wRes.json();
        const wind = Number(w?.current?.wind_speed_10m ?? 0);
        const rain = Number(w?.current?.precipitation ?? 0);
        if (wind >= 45) {
          prob += 0.28;
          factors.push(`${port.name}: high terminal winds (${wind} km/h, crane suspension risk)`);
        } else if (wind >= 25 || rain >= 5) {
          prob += 0.12;
          factors.push(`${port.name}: moderate weather telemetry (${wind} km/h wind, ${rain} mm precip)`);
        } else {
          factors.push(`${port.name}: nominal live weather (${wind} km/h wind, ${rain} mm precip)`);
        }
      }
    } catch {
      factors.push(`${port.name}: corridor baseline delay risk ${(port.baseDelay * 100).toFixed(0)}%`);
    }
  }

  // Without a port, a corridor marker or a disruption signal there is nothing to assess.
  // Returning a number here would invent a risk score for arbitrary text.
  if (!signalMatched && matchedPorts.length === 0) {
    const reason = `No port, corridor or disruption marker could be identified in "${raw}", so no delay probability is reported.`;
    return {
      ok: false, intent: 'SHIPMENT_DELAY_RISK_GENERAL', shipment: raw,
      risk_level: 'unknown', delay_probability: null, factors: [], verdict: 'insufficient_route',
      confidence: 0.0, summary: reason, explanation: reason, reason, answer: reason,
      as_of: new Date().toISOString()
    };
  }

  if (factors.length === 0) {
    factors.push('Standard intermodal schedule baseline with no active corridor alert matched');
  }

  const delayProbability = Math.min(0.97, Math.max(0.05, Number(prob.toFixed(2))));
  const riskLevel = delayProbability >= 0.75 ? 'severe' : delayProbability >= 0.50 ? 'high' : delayProbability >= 0.25 ? 'moderate' : 'low';
  const summary = `SHIPMENT DELAY RISK (${riskLevel.toUpperCase()}, prob ${(delayProbability * 100).toFixed(0)}%): ${factors.slice(0, 3).join('; ')}.`;

  return {
    ok: true,
    intent: 'SHIPMENT_DELAY_RISK_GENERAL',
    shipment: raw,
    risk_level: riskLevel,
    delay_probability: delayProbability,
    factors,
    confidence: matchedPorts.length > 0 ? 0.90 : 0.80,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

// ----------------------------------------------------------------------------
// 7. IP_GEOLOCATION_GENERAL
// ----------------------------------------------------------------------------
export async function geolocateIpAddress(params = {}) {
  const raw = cleanStr(params.ip || params.address || params.query || params.question || params.prompt);
  const ipv4Match = raw.match(/\b((?:25[0-5]|2[0-4]\d|[01]?\d\d?)(?:\.(?:25[0-5]|2[0-4]\d|[01]?\d\d?)){3})\b/);
  const ipv6Match = !ipv4Match ? raw.match(/\b([0-9a-fA-F:]{6,39})\b/) : null;
  const ip = ipv4Match?.[1] || (ipv6Match && ipv6Match[1].includes(':') ? ipv6Match[1] : '');
  if (!ip) {
    return {
      ok: false,
      intent: 'IP_GEOLOCATION_GENERAL',
      ip: raw,
      country: null,
      city: null,
      latitude: null,
      longitude: null,
      isp: null,
      confidence: 0.0,
      summary: 'No valid IPv4 or IPv6 address supplied.'
    };
  }

  try {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const d = await res.json();
      if (d?.success !== false && (d?.country || d?.latitude !== undefined)) {
        const country = d.country || '';
        const city = d.city || d.region || '';
        const latitude = Number(d.latitude ?? 0);
        const longitude = Number(d.longitude ?? 0);
        const isp = d.connection?.isp || d.connection?.org || (d.connection?.asn ? `AS${d.connection.asn}` : 'Unknown ISP');
        const summary = `IP ${ip} geolocates to ${city ? `${city}, ` : ''}${country} (${latitude.toFixed(4)}, ${longitude.toFixed(4)}), ISP: ${isp}.`;
        return {
          ok: true,
          intent: 'IP_GEOLOCATION_GENERAL',
          ip,
          country,
          country_code: d.country_code || null,
          city,
          latitude,
          longitude,
          isp,
          asn: d.connection?.asn ? `AS${d.connection.asn}` : null,
          source: 'ipwho.is',
          confidence: 0.98,
          summary,
          explanation: summary,
          answer: summary,
          as_of: new Date().toISOString()
        };
      }
    }
  } catch {}

  try {
    const res = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
      headers: { 'User-Agent': 'PramanDesk/2.0' },
      signal: AbortSignal.timeout(4000)
    });
    if (res.ok) {
      const d = await res.json();
      if (!d.error && (d.country_name || d.latitude !== undefined)) {
        const country = d.country_name || d.country || '';
        const city = d.city || d.region || '';
        const latitude = Number(d.latitude ?? 0);
        const longitude = Number(d.longitude ?? 0);
        const isp = d.org || d.asn || 'Unknown ISP';
        const summary = `IP ${ip} geolocates to ${city ? `${city}, ` : ''}${country} (${latitude.toFixed(4)}, ${longitude.toFixed(4)}), ISP: ${isp}.`;
        return {
          ok: true,
          intent: 'IP_GEOLOCATION_GENERAL',
          ip,
          country,
          city,
          latitude,
          longitude,
          isp,
          source: 'ipapi.co',
          confidence: 0.96,
          summary,
          explanation: summary,
          answer: summary,
          as_of: new Date().toISOString()
        };
      }
    }
  } catch {}

  return {
    ok: false,
    intent: 'IP_GEOLOCATION_GENERAL',
    ip,
    country: null,
    city: null,
    latitude: null,
    longitude: null,
    isp: null,
    confidence: 0.0,
    summary: `IP geolocation providers unavailable for ${ip}.`
  };
}

// ----------------------------------------------------------------------------
// 8. TOKEN_HOLDER_COUNT_GENERAL
// ----------------------------------------------------------------------------
const BLOCKSCOUT_BASES = {
  ethereum: 'https://eth.blockscout.com/api/v2/tokens/',
  base: 'https://base.blockscout.com/api/v2/tokens/',
  arbitrum: 'https://arbitrum.blockscout.com/api/v2/tokens/',
  optimism: 'https://optimism.blockscout.com/api/v2/tokens/',
  polygon: 'https://polygon.blockscout.com/api/v2/tokens/',
  sepolia: 'https://eth-sepolia.blockscout.com/api/v2/tokens/'
};

const CANONICAL_L2_TOKENS = {
  arbitrum: {
    WETH: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    USDC: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    USDT: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
    ARB: '0x912CE59144191C1204E64559FE8253a0e49E6548'
  },
  base: {
    WETH: '0x4200000000000000000000000000000000000006',
    USDC: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
  },
  optimism: {
    WETH: '0x4200000000000000000000000000000000000006',
    USDC: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
    OP: '0x4200000000000000000000000000000000000042'
  },
  polygon: {
    WETH: '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619',
    USDC: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359'
  }
};

function normalizeHolderChain(raw) {
  const c = String(raw || 'ethereum').toLowerCase().trim();
  if (c.includes('arbitrum')) return 'arbitrum';
  if (c.includes('optimism') || c === 'op' || c === 'op mainnet') return 'optimism';
  if (c.includes('polygon') || c.includes('matic')) return 'polygon';
  if (c.includes('base')) return 'base';
  if (c.includes('sepolia')) return 'sepolia';
  if (c === 'eth' || c.includes('ethereum')) return 'ethereum';
  return c;
}

export async function getTokenHolderCount(params = {}, { verifyTokenTotalSupply } = {}) {
  const tokenInput = cleanStr(params.token || params.token_address || params.address || params.query || params.question || params.prompt);
  const chainInput = normalizeHolderChain(params.chain || params.network || 'ethereum');
  if (!tokenInput) {
    return {
      ok: false,
      intent: 'TOKEN_HOLDER_COUNT_GENERAL',
      token: '',
      chain: chainInput,
      holders_count: null,
      token_symbol: '',
      confidence: 0.0,
      summary: 'No token contract address or symbol provided.'
    };
  }

  let resolvedAddress = tokenInput.match(/0x[a-fA-F0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44}/)?.[0] || '';
  let resolvedChain = chainInput || 'ethereum';
  if (!resolvedAddress && CANONICAL_L2_TOKENS[resolvedChain]) {
    const symHit = Object.keys(CANONICAL_L2_TOKENS[resolvedChain]).find(s => new RegExp(`\\b${s}\\b`, 'i').test(tokenInput));
    if (symHit) resolvedAddress = CANONICAL_L2_TOKENS[resolvedChain][symHit];
  }

  if ((!resolvedAddress || !resolvedAddress.startsWith('0x')) && typeof verifyTokenTotalSupply === 'function') {
    const sup = await verifyTokenTotalSupply({ token: tokenInput, chain: resolvedChain }).catch(() => null);
    if (sup?.token_address && sup.token_address !== 'native-SOL') {
      resolvedAddress = sup.token_address;
      resolvedChain = sup.chain || resolvedChain;
    }
  }

  const bsBase = BLOCKSCOUT_BASES[resolvedChain];
  if (bsBase && /^0x[a-fA-F0-9]{40}$/.test(resolvedAddress)) {
    try {
      const res = await fetch(`${bsBase}${resolvedAddress}`, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const d = await res.json();
        const holders = Number(d.holders_count ?? d.holders);
        if (Number.isFinite(holders) && holders >= 0) {
          const sym = d.symbol || tokenInput.toUpperCase();
          const summary = `${sym} (${resolvedAddress}) on ${resolvedChain} has ${Math.round(holders).toLocaleString('en-US')} distinct holder addresses (Blockscout v2).`;
          return {
            ok: true,
            intent: 'TOKEN_HOLDER_COUNT_GENERAL',
            token: resolvedAddress,
            chain: resolvedChain,
            holders_count: Math.round(holders),
            token_symbol: sym,
            source: 'Blockscout API v2',
            confidence: 0.98,
            summary,
            explanation: summary,
            answer: summary,
            as_of: new Date().toISOString()
          };
        }
      }
    } catch {}
  }

  if (resolvedChain === 'ethereum' && /^0x[a-fA-F0-9]{40}$/.test(resolvedAddress)) {
    try {
      const res = await fetch(`https://api.ethplorer.io/getTokenInfo/${resolvedAddress}?apiKey=freekey`, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const d = await res.json();
        const holders = Number(d.holdersCount);
        if (Number.isFinite(holders) && holders >= 0) {
          const sym = d.symbol || tokenInput.toUpperCase();
          const summary = `${sym} (${resolvedAddress}) on ethereum has ${Math.round(holders).toLocaleString('en-US')} distinct holders (Ethplorer).`;
          return {
            ok: true,
            intent: 'TOKEN_HOLDER_COUNT_GENERAL',
            token: resolvedAddress,
            chain: 'ethereum',
            holders_count: Math.round(holders),
            token_symbol: sym,
            source: 'Ethplorer API',
            confidence: 0.96,
            summary,
            explanation: summary,
            answer: summary,
            as_of: new Date().toISOString()
          };
        }
      }
    } catch {}
  }

  const GECKO_NETWORKS = { ethereum: 'eth', arbitrum: 'arbitrum', base: 'base', optimism: 'optimism', polygon: 'polygon_pos', solana: 'solana' };
  const geckoNet = GECKO_NETWORKS[resolvedChain];
  if (geckoNet && resolvedAddress) {
    try {
      const gRes = await fetch(`https://api.geckoterminal.com/api/v2/networks/${geckoNet}/tokens/${resolvedAddress}/info`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4500)
      });
      if (gRes.ok) {
        const gJson = await gRes.json();
        const attr = gJson?.data?.attributes || {};
        const holders = Number(attr?.holders?.count);
        if (Number.isFinite(holders) && holders >= 0) {
          const sym = attr.symbol || tokenInput.toUpperCase();
          const summary = `${sym} (${resolvedAddress}) on ${resolvedChain} has ${Math.round(holders).toLocaleString('en-US')} distinct holders (GeckoTerminal on-chain analytics).`;
          return {
            ok: true,
            intent: 'TOKEN_HOLDER_COUNT_GENERAL',
            token: resolvedAddress,
            chain: resolvedChain,
            holders_count: Math.round(holders),
            token_symbol: sym,
            source: 'GeckoTerminal API v2',
            confidence: 0.95,
            summary,
            explanation: summary,
            answer: summary,
            as_of: new Date().toISOString()
          };
        }
      }
    } catch {}
  }

  return {
    ok: false,
    intent: 'TOKEN_HOLDER_COUNT_GENERAL',
    token: resolvedAddress || tokenInput,
    chain: resolvedChain,
    holders_count: null,
    token_symbol: '',
    confidence: 0.0,
    summary: `Live holder indexer unavailable or token not resolved for ${tokenInput} on ${resolvedChain}.`
  };
}

// ----------------------------------------------------------------------------
// 9. WASH_TRADING_DETECTION_GENERAL
// ----------------------------------------------------------------------------
// Implementation lives in ./wash-trading.mjs (prompt transfer graph, live
// ERC-20 Transfer-log graph, and aggregated DEX pool telemetry).
export { detectWashTrading } from './wash-trading.mjs';

// ----------------------------------------------------------------------------
// 10. TELEGRAPH_KNOWLEDGE_GENERAL
// ----------------------------------------------------------------------------
// Implementation lives in ./telegraph-knowledge.mjs (static facts from telegraphprotocol.com
// plus live Devnode registry lookups). It never falls through to generic web search.
export { answerTelegraphKnowledge } from './telegraph-knowledge.mjs';
