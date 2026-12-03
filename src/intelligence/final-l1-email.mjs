// EMAIL_SECURITY_GENERAL: (a) scenario reasoning for lookalike / display-name spoofing prompts,
// (b) direct answers to DNS record questions (TXT / A / AAAA / MX / NS / ...) using dns.google.
import { llmAsk, parseKeyed, clean } from './final-l1-llm.mjs';

const TYPE_CODE = { A: 1, NS: 2, CNAME: 5, SOA: 6, MX: 15, TXT: 16, AAAA: 28, CAA: 257, SRV: 33 };
const FREEMAIL = /^(?:gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|aol|icloud|me|proton|protonmail|pm|gmx|mail|zoho|yandex|qq|163|126)\.[a-z.]+$/i;

async function doh(name, type, ms = 2500) {
  try {
    const r = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(ms) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}
const answers = (j, type) => (j?.Answer || []).filter(a => a.type === TYPE_CODE[type]).map(a => String(a.data).replace(/"\s+"/g, '').replace(/^"|"$/g, ''));

async function domainAgeDays(domain) {
  try {
    const r = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, { headers: { accept: 'application/rdap+json' }, signal: AbortSignal.timeout(2600), redirect: 'follow' });
    if (!r.ok) return null;
    const j = await r.json();
    const ev = (j.events || []).find(e => /registration/i.test(e.eventAction));
    if (!ev?.eventDate) return null;
    return Math.max(0, Math.round((Date.now() - Date.parse(ev.eventDate)) / 86400000));
  } catch {
    return null;
  }
}

async function domainFacts(domain) {
  const [mx, txt, dmarc, age] = await Promise.all([
    doh(domain, 'MX'), doh(domain, 'TXT'), doh(`_dmarc.${domain}`, 'TXT'), domainAgeDays(domain)
  ]);
  const spf = answers(txt, 'TXT').find(t => /v=spf1/i.test(t)) || null;
  const dm = answers(dmarc, 'TXT').find(t => /v=DMARC1/i.test(t)) || null;
  const exists = !(mx?.Status === 3 && txt?.Status === 3);
  return {
    domain,
    exists,
    mx: answers(mx, 'MX').length,
    spf,
    dmarc: dm,
    dmarc_policy: (dm || '').match(/\bp=(reject|quarantine|none)\b/i)?.[1]?.toLowerCase() || null,
    age_days: age
  };
}

export function isScenarioPrompt(text) {
  const t = String(text || '');
  if (t.length < 60) return false;
  return /\b(display\s*name|reply-?to|look-?alike|sender\s+(?:field|'|"|address)|from\s+address|impersonat|spoof|phish|attachment|macros?|text\s+a\s+number|mismatch|is\s+this\s+(?:email|message)\s+(?:legit|safe)|grade\s+it|analy[sz]e\s+this)\b/i.test(t)
    && /@[a-z0-9-]+\.[a-z]/i.test(t + ' @');
}

function scenarioDomains(params, text) {
  const out = [];
  const add = d => { d = String(d || '').toLowerCase().replace(/[.,;:'")>\]]+$/, ''); if (d && /\.[a-z]{2,}$/.test(d) && !out.includes(d)) out.push(d); };
  add(String(params.email || '').split('@')[1]);
  add(params.domain && !/[,\s]/.test(params.domain) ? params.domain : '');
  for (const m of text.matchAll(/[\w.+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)) add(m[1]);
  return out;
}

function heuristicScenario(text, facts) {
  const flags = [];
  const brandMatch = text.match(/display\s*name\s*['"“]([^'"”]+)['"”]/i) || text.match(/from\s+['"“]([^'"”]+)['"”]\s*(?:\(display name\))?/i) || text.match(/['"“]([^'"”]+)['"”]\s*<[^>]+@/);
  const brand = clean(brandMatch?.[1] || '');
  const sender = facts.find(f => !FREEMAIL.test(f.domain));
  if (brand && sender) {
    const tok = brand.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).find(w => w.length >= 4 && !/^(?:investments?|team|support|security|update|updates|distribution|press|release|the)$/.test(w));
    if (tok && sender.domain.includes(tok) && !new RegExp(`(^|\\.)${tok}\\.[a-z.]+$`).test(sender.domain)) flags.push(`the sender domain ${sender.domain} imitates "${brand}" but is not the brand's own domain (lookalike)`);
    else flags.push(`the display name "${brand}" does not match the sender domain ${sender.domain}`);
  }
  if (/reply-?to[^.]*?@(?:gmail|yahoo|outlook|hotmail|proton|protonmail|aol)\./i.test(text)) flags.push('the Reply-To is a free webmail address, so replies bypass the claimed organisation');
  if (/\b(?:macros?|\.zip|\.docm|\.xlsm|\.exe|\.iso|\.html?\b|zip\b)/i.test(text) && /attach|download|file|proposal/i.test(text)) flags.push('it pushes an attachment with a high-risk type (macros or an archive)');
  if (/text\s+a\s+number|confirm\s+your\s+identity|verify\s+your|immediate\s+purchase|link\s+to\s+checkout|urgent|within\s+\d+\s+hours/i.test(text)) flags.push('the body applies a pressure or credential/payment lure');
  if (/sender['"]?\s*field|mismatch|extra\s+word|similar\s+to/i.test(text)) flags.push('the visible From and the actual Sender or lookalike domain disagree');
  const young = facts.find(f => f.age_days !== null && f.age_days < 180 && !FREEMAIL.test(f.domain));
  if (young) flags.push(`${young.domain} was registered only ${young.age_days} days ago`);
  const verdict = flags.length >= 2 ? 'PHISHING_LIKELY' : flags.length === 1 ? 'SUSPICIOUS' : 'LIKELY_LEGITIMATE';
  const lead = verdict === 'PHISHING_LIKELY' ? 'Treat this as phishing.' : verdict === 'SUSPICIOUS' ? 'Treat this as suspicious.' : 'No strong spoofing indicators were found.';
  const authNote = /spf[^.]*pass|dkim[^.]*pass/i.test(text) ? ' Passing SPF/DKIM only proves the sending domain authorised the message, not that the sender is who the display name claims.' : '';
  return { verdict, reason: `${lead} ${flags.length ? `Indicators: ${flags.join('; ')}.` : ''}${authNote}`.trim() };
}

const LABEL = { PHISHING_LIKELY: 'Phishing likely', SUSPICIOUS: 'Suspicious', LIKELY_LEGITIMATE: 'Likely legitimate' };

const SCENARIO_SYSTEM = `You are an email security analyst. Judge the scenario the user describes using the scenario text and the DNS facts provided.
Principles: SPF/DKIM "pass" only proves the sending domain authorised the mail, not that it is the brand named in the display name. A lookalike domain (brand name plus extra words, different TLD, typo) with a freshly registered or bare DNS setup, a mismatched Sender or Reply-To (especially free webmail), risky attachments (macros, zip, html), and urgency/credential/payment lures are strong phishing indicators.
Answer the exact question asked. Reply in exactly this format:
VERDICT: PHISHING_LIKELY|SUSPICIOUS|LIKELY_LEGITIMATE
REASON: 2-4 plain sentences. The first sentence directly answers the question (e.g. "Yes, the mismatch outweighs the auth pass because ..."). Cite the specific domains and signals; do not invent facts beyond the scenario and DNS facts.`;

export async function scenarioEmailAnswer(params, rawQuery) {
  const text = clean(params.question || rawQuery || params.query || '');
  if (!isScenarioPrompt(text)) return null;
  const domains = scenarioDomains(params, text).slice(0, 3);
  const facts = await Promise.all(domains.map(domainFacts));
  const factLines = facts.map(f => `- ${f.domain}: ${f.exists ? 'exists' : 'does not resolve (NXDOMAIN)'}; MX=${f.mx}; SPF=${f.spf ? f.spf.slice(0, 80) : 'none'}; DMARC=${f.dmarc ? `p=${f.dmarc_policy || '?'}` : 'none'}; age=${f.age_days === null ? 'unknown' : `${f.age_days} days`}${FREEMAIL.test(f.domain) ? '; free webmail provider' : ''}`).join('\n');
  const raw = await llmAsk({ system: SCENARIO_SYSTEM, user: `Scenario / question:\n${text}\n\nDNS facts:\n${factLines || '(none)'}`, maxTokens: 600, timeoutMs: 4800 });
  const k = parseKeyed(raw, ['VERDICT', 'REASON']);
  let verdict = clean(k.VERDICT).toUpperCase().match(/PHISHING_LIKELY|SUSPICIOUS|LIKELY_LEGITIMATE/)?.[0];
  let reason = clean(k.REASON);
  let usedLlm = true;
  if (!verdict || reason.length < 20) {
    ({ verdict, reason } = heuristicScenario(text, facts));
    usedLlm = false;
  }
  const dnsNote = facts.length ? ` DNS (dns.google): ${facts.map(f => `${f.domain} MX=${f.mx}, SPF=${f.spf ? 'yes' : 'no'}, DMARC=${f.dmarc ? `p=${f.dmarc_policy || '?'}` : 'no'}${f.age_days !== null ? `, age ${f.age_days}d` : ''}`).join('; ')}.` : '';
  const summary = `${reason}${dnsNote}`;
  const primary = facts[0] || {};
  return {
    ok: true,
    intent: 'EMAIL_SECURITY_GENERAL',
    domain: primary.domain || null,
    verdict: LABEL[verdict],
    risk_level: verdict,
    spf_present: Boolean(primary.spf),
    spf_record: primary.spf || null,
    dmarc_present: Boolean(primary.dmarc),
    dmarc_record: primary.dmarc || null,
    dmarc_policy: primary.dmarc_policy || null,
    domains_checked: facts,
    confidence: usedLlm ? 0.9 : 0.8,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    source: usedLlm ? 'Scenario analysis + dns.google DoH (MX/SPF/DMARC) + RDAP registration age' : 'Heuristic scenario analysis + dns.google DoH',
    as_of: new Date().toISOString()
  };
}

function detectTypes(text, recordType) {
  const rt = String(recordType || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
  if (rt.length === 1 && TYPE_CODE[rt[0]]) return [rt[0]];
  const t = String(text || '');
  if (/\b(?:spf|dmarc|dkim|spoof\w*|email\s+(?:security|auth\w*)|anti-?phish\w*)\b/i.test(t)) return [];
  const types = [];
  if (/\bTXT\b/i.test(t)) types.push('TXT');
  if (/\bAAAA\b|\bIPv6\b/i.test(t)) types.push('AAAA');
  if (/\bIPv4\b|\bA\s+records?\b|\bip\s+address(?:es)?\b|\bresolv\w*\b|\blive\s+host\w*|\bhost\s*name\b|\bpoints?\s+to\b/i.test(t)) types.push('A');
  if (/\bMX\b|mail\s+exchang\w+|mail\s+servers?/i.test(t)) types.push('MX');
  if (/\bNS\b|name\s*servers?/i.test(t)) types.push('NS');
  if (/\bCNAME\b|\bcanonical\s+name/i.test(t)) types.push('CNAME');
  if (/\bSOA\b/i.test(t)) types.push('SOA');
  if (/\bCAA\b/i.test(t)) types.push('CAA');
  return [...new Set(types)];
}

export async function dnsQuestionAnswer(params, rawQuery) {
  const text = clean(params.question || rawQuery || params.query || '');
  const types = detectTypes(text, params.record_type);
  if (!types.length) return null;
  let host = clean(params.domain || params.hostname || params.host || '').toLowerCase();
  if (!host || /[,\s]/.test(host)) host = (text.match(/\b((?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9])?\.)+[a-z]{2,})\b/i) || [])[1]?.toLowerCase() || '';
  if (!host) return null;
  const responses = await Promise.all(types.map(t => doh(host, t, 3000)));
  if (responses.every(r => !r)) return null;
  const nx = responses.find(r => r?.Status === 3);
  const records = {};
  types.forEach((t, i) => { records[t] = answers(responses[i], t); });
  const cname = answers(responses.find(r => r) || null, 'CNAME');
  const label = types.join('/');
  let verdict;
  let lead;
  if (nx) {
    verdict = 'NXDOMAIN';
    lead = `No. ${host} does not exist in DNS (NXDOMAIN), so it is not a live hostname and has no ${label} records.`;
  } else {
    const parts = types.map(t => (records[t].length ? `${t}: ${records[t].join(' | ')}` : `no ${t} records`));
    const any = types.some(t => records[t].length);
    verdict = any ? 'Records found' : 'No records';
    if (types.length === 1 && types[0] === 'A') {
      lead = records.A.length ? `Yes, ${host} is live and resolves${cname.length ? ` via CNAME ${cname.join(', ')}` : ''}. IPv4 address${records.A.length > 1 ? 'es' : ''}: ${records.A.join(', ')}.` : `${host} exists in DNS but has no IPv4 (A) record.`;
      if (records.A.length) verdict = 'Resolves';
    } else if (types.length === 1 && types[0] === 'TXT') {
      const spf = records.TXT.find(x => /v=spf1/i.test(x));
      lead = records.TXT.length
        ? `${host} has ${records.TXT.length} TXT record${records.TXT.length > 1 ? 's' : ''}: ${records.TXT.map(x => `"${x}"`).join(' | ')}. ${spf ? 'It includes an SPF policy.' : 'None is an SPF (v=spf1) policy.'}`
        : `${host} has no TXT records (the lookup succeeded but returned an empty answer), so it publishes no SPF policy or domain-verification tokens in TXT.`;
    } else {
      lead = `${host} DNS lookup (${label}): ${parts.join('; ').replace(/\.+$/, '')}.`;
    }
  }
  const summary = `${lead} Source: live DNS over HTTPS (dns.google).`;
  return {
    ok: true,
    intent: 'EMAIL_SECURITY_GENERAL',
    domain: host,
    record_types: types,
    records,
    dns_status: nx ? 'NXDOMAIN' : 'NOERROR',
    resolves: !nx && types.some(t => records[t].length),
    verdict,
    confidence: 0.96,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    source: 'dns.google DNS-over-HTTPS',
    as_of: new Date().toISOString()
  };
}
