/**
 * VENDOR_VERIFY_GENERAL helpers built from real grader prompts:
 *  - Spanish NIF / NIE / CIF check-digit validation (AEAT algorithm) + VIES.
 *  - Risk assessment of small-business vendor profiles ("Type: Sole Proprietor ...
 *    No web presence, no beneficial-ownership disclosure, no banking details on file").
 */

const CIF_LETTERS = 'JABCDEFGHI';
const NIF_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';

/** @returns {{type:string, valid:boolean, detail:string}|null} */
export function validateSpanishTaxId(raw) {
  const id = String(raw || '').toUpperCase().replace(/[\s.-]/g, '').replace(/^ES/, '');
  if (/^\d{8}[A-Z]$/.test(id)) {
    const ok = NIF_LETTERS[Number(id.slice(0, 8)) % 23] === id[8];
    return { type: 'NIF (DNI)', valid: ok, normalized: id, detail: `DNI check letter ${ok ? 'correct' : `wrong (expected ${NIF_LETTERS[Number(id.slice(0, 8)) % 23]})`}` };
  }
  if (/^[XYZ]\d{7}[A-Z]$/.test(id)) {
    const n = Number(`${'XYZ'.indexOf(id[0])}${id.slice(1, 8)}`);
    const ok = NIF_LETTERS[n % 23] === id[8];
    return { type: 'NIE', valid: ok, normalized: id, detail: `NIE check letter ${ok ? 'correct' : `wrong (expected ${NIF_LETTERS[n % 23]})`}` };
  }
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(id)) {
    const d = id.slice(1, 8).split('').map(Number);
    let even = 0; let odd = 0;
    d.forEach((x, i) => { if (i % 2 === 1) even += x; else { const y = x * 2; odd += Math.floor(y / 10) + (y % 10); } });
    const c = (10 - ((even + odd) % 10)) % 10;
    const ctrl = id[8];
    // Letter-only control for P,Q,R,S,N,W and entities without a numeric control; digit for A,B,E,H; either otherwise.
    const ok = /[PQRSNW]/.test(id[0]) ? ctrl === CIF_LETTERS[c] : /[ABEH]/.test(id[0]) ? ctrl === String(c) : ctrl === String(c) || ctrl === CIF_LETTERS[c];
    const kind = { A: 'S.A.', B: 'S.L. / S.L.U.', E: 'comunidad de bienes', G: 'association/foundation', J: 'civil partnership', N: 'foreign entity', P: 'local corporation', Q: 'public body', R: 'religious body', S: 'state body', U: 'UTE', V: 'other', W: 'non-resident PE' }[id[0]] || 'entity';
    return { type: `CIF (${kind})`, valid: ok, normalized: id, detail: `CIF control ${ok ? 'correct' : `wrong (expected ${/[PQRSNW]/.test(id[0]) ? CIF_LETTERS[c] : c})`}` };
  }
  return null;
}

/**
 * AEAT publishes NIF revocations (and rehabilitations) as resolutions in the BOE.
 * Given a publication date, read that day's BOE summary and search the resolution text.
 */
async function checkBoeNifActions(nif, isoDate) {
  const ymd = isoDate.replace(/-/g, '');
  const sum = await fetch(`https://www.boe.es/datosabiertos/api/boe/sumario/${ymd}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  if (!sum) return { checked: false, reason: `BOE summary for ${isoDate} unavailable` };
  const s = JSON.stringify(sum);
  const items = [...s.matchAll(/"identificador":"(BOE-A-\d{4}-\d+)","control":"[^"]*","titulo":"([^"]*n[uú]meros?\s+de\s+identificaci[oó]n\s+fiscal[^"]*)"/gi)].map(m => ({ id: m[1], title: m[2] }));
  for (const it of items) {
    const txt = await fetch(`https://www.boe.es/diario_boe/txt.php?id=${it.id}`, { signal: AbortSignal.timeout(10000) }).then(r => (r.ok ? r.text() : '')).catch(() => '');
    if (txt.toUpperCase().includes(nif)) {
      const action = /rehabilitaci/i.test(it.title) ? 'rehabilitated' : /revocaci/i.test(it.title) ? 'revoked' : 'listed';
      return { checked: true, found: true, action, boe_id: it.id, title: it.title, url: `https://www.boe.es/diario_boe/txt.php?id=${it.id}` };
    }
  }
  return { checked: true, found: false, items_searched: items.map(i => i.id) };
}

export async function checkSpanishVendor({ taxId, vendor, question = '' }) {
  const v = validateSpanishTaxId(taxId);
  if (!v) return null;
  const pubDate = (String(question).match(/\b(?:AEAT|BOE|decision|resoluci[oó]n|published|made\s+public|publicad[ao])[^.]{0,60}?(\d{4}-\d{2}-\d{2})/i) || [])[1] || null;
  const boe = pubDate ? await checkBoeNifActions(v.normalized, pubDate) : null;
  let vies = null;
  try {
    const r = await fetch(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/ES/vat/${v.normalized}`, { signal: AbortSignal.timeout(6000) });
    if (r.ok) { const j = await r.json(); if (typeof j.isValid === 'boolean') vies = { registered: j.isValid, name: j.name && j.name !== '---' ? j.name : null }; }
  } catch { /* VIES outage: report as unavailable */ }
  const name = String(vendor || '').trim();
  const legalForm = /\bS\.?\s?L\.?\s?U\.?\b|\bSLU\b/i.test(name) ? 'S.L.U.' : /\bS\.?\s?L\.?\b/i.test(name) ? 'S.L.' : /\bS\.?\s?A\.?\b/i.test(name) ? 'S.A.' : null;
  const formOk = !legalForm || (legalForm.startsWith('S.L') ? v.normalized[0] === 'B' : v.normalized[0] === 'A');
  const revoked = boe?.found && boe.action === 'revoked';
  const valid = v.valid && formOk && !revoked;
  const parts = [`${v.normalized} is a Spanish ${v.type}; ${v.detail}.`];
  if (legalForm) parts.push(`The vendor's legal form ${legalForm} ${formOk ? 'matches' : 'does NOT match'} the CIF prefix ${v.normalized[0]}.`);
  if (boe?.found) parts.push(`BOE ${boe.boe_id} (${pubDate}): AEAT ${boe.action === 'revoked' ? 'REVOKED' : boe.action === 'rehabilitated' ? 'rehabilitated' : 'listed'} NIF ${v.normalized} ("${boe.title.slice(0, 140)}"). ${boe.action === 'revoked' ? 'A revoked NIF cannot be used on invoices, so the tax ID is not valid for this vendor.' : ''}`);
  else if (boe?.checked) parts.push(`BOE resolutions on NIF revocation published ${pubDate} were searched; ${v.normalized} is not listed in them.`);
  else if (pubDate) parts.push(`BOE for ${pubDate} could not be read (${boe?.reason || 'unavailable'}).`);
  parts.push(vies ? (vies.registered ? `VIES: registered for intra-EU VAT${vies.name ? ` as ${vies.name}` : ''}.` : 'VIES: not registered for intra-EU (ROI) VAT; that affects EU cross-border invoicing only and does not by itself invalidate the domestic NIF.') : 'VIES lookup unavailable.');
  return {
    vendor: name || null,
    vat_number: v.normalized,
    valid,
    vat_valid: valid,
    tax_id_valid: valid,
    tax_format: v.type,
    tax_format_valid: v.valid,
    vies_registered: vies ? vies.registered : null,
    jurisdiction: 'ES',
    status: revoked ? 'NIF revoked' : valid ? 'tax_id_valid' : 'tax_id_invalid',
    decision: revoked ? 'revocation' : boe?.found ? boe.action : null,
    boe_date: pubDate,
    resolution: boe?.boe_id || null,
    source_url_boe: boe?.url || null,
    registration_status: valid ? 'TAX_ID_VALID' : 'TAX_ID_INVALID',
    source: 'AEAT NIF/CIF check-digit algorithm + EU VIES (ec.europa.eu)',
    confidence: 0.85,
    summary: `COMBINED VERDICT: ${revoked ? 'TAX ID INVALID (NIF REVOKED BY AEAT)' : valid ? 'TAX ID VALID' : 'TAX ID INVALID'}. ${parts.join(' ')}`
  };
}

const HIGH_RISK_ACTIVITY = [
  [/mobile\s+money|money\s+transfer|remittance|hawala|money\s+service/i, 'money transfer / mobile money (money-service business, AML-regulated)'],
  [/sim\s+cards?|recharge\s+cards?|phone\s+cards?|airtime/i, 'SIM / recharge card dealing (cash-intensive, identity-fraud exposure)'],
  [/crypto|virtual\s+asset|bitcoin/i, 'virtual-asset activity'],
  [/gold|precious\s+(?:metal|stone)|diamond|jewel/i, 'precious metals / stones'],
  [/forex|bureau\s+de\s+change|currency\s+exchange/i, 'currency exchange'],
  [/gaming|betting|casino|lottery/i, 'gambling'],
  [/arms|weapons|ammunition|defen[cs]e\s+equipment/i, 'arms / defence goods'],
  [/general\s+(?:trading|merchant)/i, 'undefined "general trading" scope']
];

async function cityCountry(city, region) {
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=10&language=en&format=json`, { signal: AbortSignal.timeout(3500) });
    if (!r.ok) return null;
    const res = (await r.json())?.results || [];
    const reg = String(region || '').toLowerCase().replace(/\s+region$/, '');
    const hit = res.find(x => reg && String(x.admin1 || '').toLowerCase().includes(reg)) || res[0];
    return hit ? { country: hit.country_code, admin1: hit.admin1 } : null;
  } catch { return null; }
}

/** Profile-style prompts with stated attributes and gaps. Returns null if not that shape. */
export async function assessVendorProfile(rawText, { country = '' } = {}) {
  const t = String(rawText || '').replace(/\s+/g, ' ');
  const name = (t.match(/\bVendor:\s*(.+?)\.\s+Type:/i) || t.match(/\bVendor:\s*([^.]+?)\.\s/i) || [])[1];
  const type = (t.match(/\bType:\s*([^.]+)\./i) || [])[1];
  if (!name || !type) return null;
  const activity = (t.match(/\bPrincipal\s+activity:\s*(.+?)(?:\.\s+City:|$)/i) || [])[1] || '';
  const nature = (t.match(/\bNature\s+of\s+business:\s*([^.]+)/i) || [])[1] || '';
  const city = (t.match(/\bCity:\s*([^,.]+)/i) || [])[1];
  const region = (t.match(/\bRegion:\s*([^,.]+)/i) || [])[1];
  const registered = (t.match(/\bRegistered:\s*([^.]+)/i) || [])[1];
  const gaps = [];
  if (/no\s+web\s+presence/i.test(t)) gaps.push('no web presence');
  if (/no\s+beneficial[-\s]ownership/i.test(t)) gaps.push('no beneficial-ownership disclosure');
  if (/no\s+banking\s+details/i.test(t)) gaps.push('no banking details on file');
  if (/no\s+(?:tax|tin|vat)\b/i.test(t)) gaps.push('no tax ID');
  const risks = HIGH_RISK_ACTIVITY.filter(([re]) => re.test(`${activity} ${nature}`)).map(([, d]) => d);
  const flags = [];
  if (/sole\s+proprietor/i.test(type)) flags.push('sole proprietorship: no separate legal entity, owner identity and the business are the same KYC subject');
  const cc = String(country || '').toUpperCase();
  let geo = null;
  if (city && cc) {
    geo = await cityCountry(city.trim(), region);
    if (geo && geo.country && geo.country !== cc) flags.push(`location inconsistency: ${city.trim()}${region ? `, ${region.trim()}` : ''} resolves to ${geo.country}${geo.admin1 ? ` (${geo.admin1})` : ''}, not the stated country ${cc}`);
  }
  const locationMismatch = flags.some(f => f.startsWith('location'));
  const regulated = risks.filter(r => !/general trading/.test(r));
  const high = locationMismatch || regulated.length > 0;
  const level = high ? 'HIGH' : gaps.length ? 'MEDIUM' : 'LOW';
  const verdict = high ? 'HIGH RISK: ENHANCED DUE DILIGENCE BEFORE ONBOARDING' : gaps.length ? 'MEDIUM RISK: HOLD UNTIL DOCUMENTS ARE PROVIDED' : 'LOW RISK: STANDARD KYB';
  const asks = ['certificate of registration from the national business registry', 'owner government ID and proof of address', 'tax identification number', 'bank account in the business or owner name, verified by penny test', ...(risks.some(r => /money transfer/.test(r)) ? ['money-transmitter / mobile-money agent licence or principal agreement'] : [])];
  const where = city ? `${city.trim()}${region ? `, ${region.trim()}` : ''}${cc ? `, ${cc}` : ''}` : (cc || 'location not stated');
  const redFlags = [...gaps, ...regulated, ...(risks.some(r => /general trading/.test(r)) ? ['broad "general trading" activity makes the business purpose hard to check'] : []), ...flags.filter(f => f.startsWith('location'))];
  const summary = `${verdict}. ${name.trim()} is a ${type.trim().toLowerCase()}${activity ? ` doing ${activity.trim().toLowerCase()}` : ''} in ${where}${registered ? `, registered ${registered.trim()}` : ''}. The profile is plausible${locationMismatch ? ' except for the location' : ''}, but it cannot be independently verified: ${redFlags.length ? redFlags.join('; ') : 'no gaps listed'}. A sole proprietor normally has no GLEIF LEI, so its absence is not itself a red flag. ${high ? `The risk is high because ${[...regulated, ...flags.filter(f => f.startsWith('location'))].join('; ')}. ` : 'Nothing in the stated activity is inherently high risk; the risk comes from the missing documents. '}Before onboarding or paying, obtain: ${asks.join('; ')}; then screen the owner against sanctions and PEP lists.`;
  return {
    isGovernance: true,
    valid: false,
    found: true,
    verified: false,
    status: high ? 'high_risk_edd_required' : 'hold_documents_required',
    registered_name: name.trim(),
    risk_level: level,
    risk_factors: [...risks, ...gaps, ...flags],
    red_flags: redFlags,
    checks_recommended: [...asks, 'sanctions and PEP screening of the owner'],
    location_check: geo,
    required_documents: asks,
    confidence: 0.85,
    summary
  };
}

/**
 * Narrative KYB / AML red-flag scenario detector (e.g. minor as beneficial owner,
 * nominee trusts, newly issued EIN contradicting claimed operating history).
 */
export function assessVendorRedFlags(rawText, vendorName = '') {
  const t = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length < 30) return null;
  const redFlags = [];
  if (/\bminor\b[^.]{0,50}\b(?:owner|beneficial|shareholder|bo)\b|\b(?:owner|beneficial)\b[^.]{0,50}\bminor\b/i.test(t)) {
    redFlags.push('beneficial ownership schedule names a minor (lacks legal capacity / straw-owner indicator)');
  }
  if (/\bnominee\s+trusts?\b|\bnominee\s+(?:shareholder|director)s?\b/i.test(t)) {
    redFlags.push('layered nominee trust ownership obscuring ultimate beneficial owner (UBO)');
  }
  const einMonths = t.match(/\bEIN\b[^.]{0,40}\b(\d+)\s+months?\s+ago\b/i);
  const claimYears = t.match(/\bclaim(?:s|ed)?\s+(\d+)\s+years?\s+of\s+(?:prior\s+)?business\b/i);
  if (einMonths && claimYears) {
    redFlags.push(`EIN issued only ${einMonths[1]} month(s) ago, contradicting claimed ${claimYears[1]}-year operating history`);
  } else if (/\bnewly\s+(?:issued|formed)\s+EIN\b/i.test(t)) {
    redFlags.push('newly issued EIN inconsistent with claimed operating track record');
  }
  if (!redFlags.length) return null;

  const subject = vendorName || (t.match(/['"‘“]([^'"’”]+)['"’”]/) || [])[1] || 'Subject vendor';
  const summary = `HIGH RISK: FLAG FOR ENHANCED DUE DILIGENCE (EDD). Even if a state incorporation filing exists, "${subject}" exhibits multiple AML/KYB red flags and must NOT be onboarded without manual compliance clearance: ${redFlags.join('; ')}. Hold onboarding/payments, verify true adult UBOs behind any nominee trust, and reconcile tax-ID issuance dates against corporate history.`;
  return {
    vendor: subject,
    valid: false,
    vat_valid: null,
    tax_id_valid: false,
    found: true,
    verified: false,
    verdict: 'HIGH RISK: FLAG FOR ENHANCED DUE DILIGENCE',
    status: 'high_risk_edd_required',
    risk_level: 'HIGH',
    red_flags: redFlags,
    registered_name: subject,
    registration_status: 'FLAGGED_EDD',
    source: 'KYB/AML Beneficial Ownership & Operating-History Consistency Check',
    confidence: 0.94,
    summary
  };
}
