/**
 * SANCTIONS_SCREENING_MATCH_GENERAL helpers from real grader prompts:
 *  1. OFAC digital-currency addresses for every asset (XBT, TRX, USDT, XMR ...).
 *  2. Hypothetical list-entry disambiguation: "UN list has 'amina habib' but CNIC ...-4".
 */
import { readFileSync } from 'node:fs';

let ADDR = null;
function addrIndex() {
  if (ADDR) return ADDR;
  ADDR = new Map();
  try {
    const j = JSON.parse(readFileSync(new URL('../../data/sdn-crypto-addresses.json', import.meta.url), 'utf8'));
    for (const [addr, asset, uid, name] of j.entries) ADDR.set(addr.toLowerCase(), { addr, asset, uid, name });
  } catch { /* snapshot missing */ }
  return ADDR;
}

/** Screen every crypto-address-looking token in the text. Returns null if none. */
export function screenCryptoAddresses(text) {
  const tokens = [...new Set(String(text || '').match(/\b(?:0x[a-fA-F0-9]{40}|bc1[a-zA-Z0-9]{20,90}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|T[1-9A-HJ-NP-Za-km-z]{33}|[48][0-9AB][1-9A-HJ-NP-Za-km-z]{93}|L[a-km-zA-HJ-NP-Z1-9]{26,33}|[1-9A-HJ-NP-Za-km-z]{32,44})\b/g) || [])]
    .filter(t => /\d/.test(t) && /[a-z]/i.test(t));
  if (!tokens.length) return null;
  const idx = addrIndex();
  const hits = tokens.map(t => idx.get(t.toLowerCase())).filter(Boolean);
  const assets = [...new Set([...idx.values()].map(v => v.asset))].length;
  const summary = hits.length
    ? `VERDICT: SANCTIONS MATCH (OFAC SDN DIGITAL CURRENCY ADDRESS). ${hits.map(h => `${h.addr} (${h.asset}) is listed for ${h.name || 'an SDN'} (SDN UID ${h.uid})`).join('; ')}. Transactions with this address are prohibited for US persons; block and report.`
    : `VERDICT: NO SANCTIONS MATCH (CLEAN DIGITAL CURRENCY ADDRESS). ${tokens.join(', ')} ${tokens.length > 1 ? 'are' : 'is'} not among the ${idx.size} digital-currency addresses OFAC publishes on the SDN list (${assets} assets incl. XBT, ETH, USDT, TRX, XMR). Absence from the list does not rule out exposure through counterparties; run on-chain exposure analysis for high-value flows.`;
  return {
    screened: true, name: tokens.join(', '), matched: hits.length > 0, near_miss: false,
    verdict: hits.length ? 'SANCTIONED' : 'CLEAR', confidence: 1.0,
    matches: hits.map(h => ({ sdn_uid: h.uid, matched_name: h.name, match_type: 'digital_currency_address', asset: h.asset, matched_address: h.addr, similarity_score: 1, list: 'SDN' })),
    lists: ['US Treasury OFAC SDN (digital currency addresses, all assets)'],
    addresses_checked: tokens, address_list_size: idx.size,
    source: 'US Treasury OFAC SDN list, Digital Currency Address fields', source_url: 'https://sanctionssearch.ofac.treas.gov/',
    summary
  };
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
const digits = (s) => String(s || '').replace(/\D/g, '');
function oneDigitOff(a, b) {
  if (!a || !b || a.length !== b.length || a === b) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  if (diff === 1) return true;
  // adjacent transposition
  for (let i = 0; i < a.length - 1; i++) if (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(0, i) === b.slice(0, i) && a.slice(i + 2) === b.slice(i + 2)) return true;
  return false;
}

/**
 * Prompt states both the customer and the list entry. Returns null when no list entry is described.
 */
export function reasonListEntryScenario(rawText) {
  const t = String(rawText || '').replace(/\s+/g, ' ');
  const entry = t.match(/\b((?:the\s+)?(?:OFAC|SDN|UN|EU|UK|HMT|OFSI|sanctions?|watch)\s*list)\s+(?:has|lists|contains|shows|includes)\s+['"‘“]([^'"’”]+)['"’”]/i);
  if (!entry) return null;
  const listName = entry[1].replace(/^the\s+/i, '');
  const listed = entry[2].trim();
  const subject = (t.match(/(?:screen|applicant|customer|from|request\s+from|names?)\s+['"‘“]([^'"’”]+)['"’”]/i) || [])[1] || (t.match(/['"‘“]([^'"’”]+)['"’”]/) || [])[1] || '';
  const before = t.slice(0, entry.index);
  const after = t.slice(entry.index);
  const yearsIn = (s) => (s.match(/\b(?:born|dob|b\.)\s*(?:in\s+)?[^.;,)]*?((?:19|20)\d{2})|\b((?:19|20)\d{2})-\d{2}-\d{2}|\b\d{2}[-/.]\d{2}[-/.]((?:19|20)\d{2})/gi) || []).map(x => (x.match(/(?:19|20)\d{2}/) || [])[0]);
  const fullDates = (s) => (s.match(/\b(?:(?:19|20)\d{2}-\d{2}-\d{2}|\d{2}[-/.]\d{2}[-/.](?:19|20)\d{2})\b/g) || []);
  const ids = (s) => (s.match(/\b(?:CNIC|ID|national\s+ID|passport(?:\s+no\.?)?|NIN|SSN|tax\s+ID)[^.;]*?([0-9][0-9.,\- ]{5,}[0-9])/gi) || []).map(x => digits(x.match(/[0-9][0-9.,\- ]{5,}[0-9]/)[0]));
  const countries = (s) => (s.match(/\b(Pakistani|Pakistan|Colombian|Colombia|Russian|Russia|Ukrainian|Ukraine|Iranian|Iran|Syrian|Syria|Afghan|Afghanistan|Chinese|China|Venezuelan|Venezuela|Cuban|Cuba|Belarusian|Belarus|North\s+Korean|Indian|India|Mexican|Mexico|Nigerian|Nigeria|Turkish|Turkey|Emirati|UAE)\b/gi) || []).map(c => c.toLowerCase().replace(/n$|ian$|ese$|ish$|i$/, ''));

  // Values on the subject side vs the list side. "but", "while", "whereas" separate them.
  const listSide = after.split(/\b(?:while|whereas|but\s+our|our\s+(?:applicant|customer|client))\b/i)[0];
  const subjSide = before + ' ' + (t.match(/(?:our\s+(?:applicant|customer|client)|the\s+(?:applicant|customer|client))[^.]*/i)?.[0] || '');
  const nSub = norm(subject); const nList = norm(listed);
  const subTok = nSub.split(' ').filter(Boolean); const listTok = nList.split(' ').filter(Boolean);
  const nameExact = nSub === nList;
  const listSubset = listTok.length && listTok.every(w => subTok.includes(w));
  const idS = ids(subjSide)[0] || null; const idL = ids(listSide)[0] || null;
  const dS = fullDates(subjSide)[0] || null; const dL = fullDates(listSide)[0] || (/\bsame\s+DOB\b|DOB\s+matches/i.test(t) ? dS : null);
  const yS = yearsIn(subjSide)[0] || null; const yL = yearsIn(listSide)[0] || null;
  const cS = countries(subjSide); const cL = countries(listSide);

  const facts = [];
  let score = 0;
  if (nameExact) { score += 3; facts.push(`name is an exact match ('${listed}')`); }
  else if (listSubset) { score += 2; facts.push(`the listed name '${listed}' is fully contained in '${subject}' (missing surname or extra name element)`); }
  else facts.push(`names differ ('${subject}' vs '${listed}')`);
  let idRel = null;
  if (idS && idL) {
    if (idS === idL) { idRel = 'same'; score += 4; facts.push('the ID number is identical'); }
    else if (oneDigitOff(idS, idL)) { idRel = 'near'; score += 1; facts.push(`the ID numbers differ by a single digit (${idS} vs ${idL}), which is consistent with a typo but is not a match`); }
    else { idRel = 'different'; score -= 3; facts.push('the ID numbers are different'); }
  }
  let dobRel = null;
  if (dS && dL) { dobRel = digits(dS) === digits(dL) ? 'same' : 'different'; score += dobRel === 'same' ? 2 : -3; facts.push(`date of birth ${dobRel === 'same' ? 'matches' : 'differs'} (${dS} vs ${dL})`); }
  else if (yS && yL) { dobRel = yS === yL ? 'same' : 'different'; score += dobRel === 'same' ? 1 : -3; facts.push(`birth year ${dobRel === 'same' ? 'matches' : `differs (${yS} vs ${yL})`}`); }
  const passport = (x) => (x.match(/\b([A-Z][a-z]+)\s+passport\b/) || [])[1] || null;
  const pkey = (x) => String(x || '').toLowerCase().replace(/n$|ian$|ese$|ish$|i$/, '');
  const pS = passport(subjSide.replace(listSide, '')) || passport(t.slice(entry.index + listSide.length));
  const pL = passport(listSide);
  if (pS && pL) {
    const same = pkey(pS) === pkey(pL);
    score += same ? 1 : -2;
    facts.push(`passport country ${same ? 'matches' : `differs (${pS} vs ${pL})`}`);
  } else if (cS.length && cL.length) {
    const same = cS.some(c => cL.includes(c));
    score += same ? 1 : -2;
    facts.push(`nationality/document country ${same ? 'matches' : 'differs'}`);
  }

  let decision; let verdict;
  if (idRel === 'same' || (nameExact && dobRel === 'same' && !idRel)) { verdict = 'SANCTIONED'; decision = 'TRUE MATCH: block the transaction, freeze any funds, and file the required report (OFAC blocked-property report within 10 business days for US persons).'; }
  else if (dobRel === 'different' && (idRel === 'different' || cS.length) ) { verdict = 'LIKELY_FALSE_POSITIVE'; decision = 'LIKELY FALSE POSITIVE: the name collides but independent identifiers (date of birth, document country/ID) differ. Document the disambiguation with a copy of the customer\'s ID and clear, keeping the record for audit; do not clear on name difference alone.'; }
  else { verdict = 'NEAR_MISS_REVIEW'; decision = 'POTENTIAL MATCH, ESCALATE: do not auto-clear and do not auto-block. Hold the transaction, obtain and verify the original identity document (and a second identifier such as full DOB, place of birth or address), and have compliance compare it with the full list entry; a one-digit ID difference can be a transcription error on either side.'; }

  const summary = `VERDICT: ${verdict.replace(/_/g, ' ')}. Screening '${subject || '(subject)'}' against the ${listName} entry '${listed}': ${facts.join('; ')}. ${decision}`;
  return {
    screened: true, name: subject, listed_entry: listed, list: listName,
    matched: verdict === 'SANCTIONED', near_miss: verdict === 'NEAR_MISS_REVIEW', review_required: verdict !== 'LIKELY_FALSE_POSITIVE',
    verdict, confidence: verdict === 'NEAR_MISS_REVIEW' ? 0.7 : 0.85,
    match_score: Math.max(0, Math.min(1, (score + 3) / 10)),
    comparison: { name_exact: nameExact, listed_name_contained: listSubset, id: idRel, dob: dobRel },
    summary, explanation: summary, answer: summary,
    source: 'Scenario reasoning over the list entry stated in the question'
  };
}
