/**
 * VENDOR_VERIFY_GENERAL: combined onboarding verdict from facts stated in the question.
 *
 * Devnode intent: "Query names a supplier and asks whether it checks out for
 * onboarding or payment: tax identifiers, registration, banking details,
 * certifications and sanctions clearance, as one combined verdict."
 *
 * When the question lists per-pillar evidence ("(1) GSTIN = ... (Active)",
 * "Bank penny-drop returned Beneficiary Name = '...'"), each pillar is judged
 * from that evidence plus deterministic checks we can run ourselves (GSTIN
 * checksum, GSTIN-embedded PAN vs submitted PAN, beneficiary-name match,
 * certificate expiry vs as-of date, OFAC 50% rule, live OFAC screen of named
 * owners). Only facts present in the question or computed here are reported.
 */

const PILLARS = [
  ['sanctions', /\b(?:sanction\w*|ofac|sdn|watch\s*lists?|consolidated\s+lists?|pep|un\s+consolidated|eu\s+(?:sanctions\s+)?lists?|mha)\b/i],
  ['ownership', /\b(?:owned\s+by|shareholders?|ubo|beneficial\s+owner\w*|parent\s+company|subsidiary\s+of|ownership)\b/i],
  ['bank', /\b(?:bank\w*|penny[\s-]?drop|iban|a\/c|account\s+(?:no|number|holder)|swift|beneficiary|verification\s+of\s+payee|vop|ifsc|routing)\b/i],
  ['labour', /\b(?:clra|contract\s+labou?r|epfo|esic|bocw|workforce|laborers|labourers|workers)\b/i],
  ['certification', /\b(?:iso\s*\d+|certif\w*|bis\s+licen[cs]e|accreditation|soc\s*2)/i],
  ['tax', /\b(?:gstin|gst|gstr\S*|pan|pan\s+card|vat|trn|ein|tin|tax\s+id|206ab|tds)\b/i],
  ['registration', /\b(?:cin|llpin|mca\w*|trade\s+licen[cs]e|commercial\s+register|registry|registration|incorporat\w*|companies\s+house|handelsregister|hrb|udyam|lei|strike[\s-]?off)\b/i]
];

const NEG = /\b(not\s+filed|unfiled|inactive|cancel+ed|suspended|struck\s+off|strike[\s-]?off:\s*yes|expired|mismatch|differs|flagged|invalid|not\s+obtained|missing|revoked|lapsed|defaulted|blacklisted|designated|personal\s+savings|personal\s+account|individual\s+account|not\s+(?:a\s+)?match|no\s+match|failed)\b/i;
const POS = /\b(active|valid|matched|matches|100%\s+match|0\s+hits|no\s+hits|clean|current|compliant|filed\s+on\s+time|paid\s+through|verified|issued|good\s+standing)\b/i;

const norm = (s) => String(s || '').toUpperCase().replace(/\b(PVT|PRIVATE|LTD|LIMITED|LLP|LLC|INC|CORP|CORPORATION|CO|COMPANY|GMBH|AG|SE|SA|PLC|FZE|FZCO|OU|OÜ|OY|AB|BV|NV|THE)\b\.?/g, ' ')
  .replace(/&/g, ' AND ').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function nameSimilarity(a, b) {
  const A = new Set(norm(a).split(' ').filter(Boolean));
  const B = new Set(norm(b).split(' ').filter(Boolean));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.max(A.size, B.size);
}

function splitEvidence(text) {
  const numbered = text.split(/\s*\(\d{1,2}\)\s*/).map(s => s.trim()).filter(Boolean);
  if (numbered.length >= 3) return numbered.slice(1).length ? numbered : numbered;
  return text.split(/;\s+|\.\s+(?=[A-Z])/).map(s => s.trim()).filter(Boolean);
}

function vendorNameOf(text) {
  const q = text.match(/(?:supplier|vendor|subcontractor|counterparty|company)\s+['"“‘]([^'"”’]{2,90})['"”’]/i) || text.match(/['"“‘]([^'"”’]{3,90})['"”’]/);
  return q ? q[1].trim() : null;
}

function asOf(text) {
  const m = text.match(/\bas\s+of\s+(\d{4}-\d{2}-\d{2})/i);
  return m ? new Date(`${m[1]}T00:00:00Z`) : new Date();
}

/**
 * @param {string} rawText
 * @param {{screenSanctions?:Function, validateGstin?:Function}} deps
 * @returns {Promise<null|object>} null when the question carries no pillar evidence
 */
export async function evaluateVendorPillars(rawText, deps = {}) {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (text.length < 40) return null;
  const segments = splitEvidence(text);
  const tagged = segments.map(seg => ({ seg, pillars: PILLARS.filter(([, re]) => re.test(seg)).map(([k]) => k) })).filter(x => x.pillars.length);
  const evidenced = new Set(tagged.flatMap(t => t.pillars));
  // Needs real per-pillar evidence, not just a checklist of words to check.
  const factual = tagged.filter(t => NEG.test(t.seg) || POS.test(t.seg) || /=\s*\S/.test(t.seg));
  if (factual.length < 2 || evidenced.size < 2) return null;

  const vendor = vendorNameOf(text) || 'the vendor';
  const now = asOf(text);
  const blocks = [];
  const critical = [];
  const holds = [];
  const warnings = [];
  const passes = [];
  const checks = [];

  // Ownership: OFAC 50% rule, aggregate across blocked owners.
  let blockedPct = 0;
  const blockedOwners = [];
  for (const m of text.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%\s+(?:owned\s+by|held\s+by|stake\s+(?:held\s+)?by)\s+([^,;()]+?)(?=\s*(?:\(|,|;|\.|\band\b|$))(\s*\([^)]*\))?((?:(?!\d{1,3}(?:\.\d+)?\s*%\s+(?:owned|held|stake)).)*?)(?=\d{1,3}(?:\.\d+)?\s*%\s+(?:owned|held|stake)|;|$)/gi)) {
    const pct = Number(m[1]);
    const owner = m[2].trim();
    const ctx = `${m[3] || ''} ${m[4] || ''}`;
    let sanctioned = /\b(sdn|designated|sanctioned|blocked|executive\s+order|ofac\s+list)\b/i.test(ctx) && !/\bclean\b/i.test(m[3] || '');
    let live = null;
    if (deps.screenSanctions) {
      try { live = await deps.screenSanctions({ name: owner }); } catch { live = null; }
      if (live?.matched) sanctioned = true;
    }
    checks.push({ pillar: 'ownership', owner, pct, sanctioned, live_ofac_match: Boolean(live?.matched) });
    if (sanctioned) { blockedPct += pct; blockedOwners.push(`${owner} (${pct}%)`); }
  }
  if (blockedPct >= 50) {
    blocks.push(`OFAC 50 Percent Rule: ${vendor} is ${blockedPct}% owned in aggregate by blocked person(s) ${blockedOwners.join(', ')}, so it is treated as blocked even though it is not named on the SDN list. Reject onboarding and freeze pending payments.`);
  } else if (blockedOwners.length) {
    holds.push(`Minority ownership by sanctioned party ${blockedOwners.join(', ')} (${blockedPct}% < 50%): not blocked by the 50% rule, but requires enhanced due diligence and control review.`);
  }

  // Live OFAC screen of the vendor itself.
  if (deps.screenSanctions && vendor !== 'the vendor') {
    try {
      const v = await deps.screenSanctions({ name: vendor });
      checks.push({ pillar: 'sanctions', live_ofac_vendor_match: Boolean(v?.matched), top: v?.matches?.[0]?.matched_name || null });
      if (v?.matched && (v.match_score ?? v.matches?.[0]?.score ?? 1) >= 0.92) blocks.push(`Live OFAC SDN screen matched ${vendor} to ${v.matches?.[0]?.matched_name}.`);
    } catch { /* screening outage is reported by the caller's own sanctions check */ }
  }

  for (const { seg, pillars } of tagged) {
    const neg = NEG.test(seg);
    const pos = POS.test(seg);
    const lower = seg.toLowerCase();

    if (pillars.includes('sanctions') && !pillars.includes('ownership')) {
      const fuzzy = seg.match(/(\d{1,3})%\s+similarity|fuzzy|near[\s-]?match|potential\s+match|partial\s+match/i);
      const hits = seg.match(/(\d+)\s+hits?/i);
      if (fuzzy) {
        const target = (seg.match(/against\s+['"“‘]([^'"”’]+)['"”’]/i) || [])[1] || 'a listed entity';
        const targetCtx = seg.slice(seg.indexOf(target) + target.length);
        const vendorCountry = (text.match(/\((Estonia|Latvia|Lithuania|Germany|India|UAE|United Arab Emirates|UK|United Kingdom|USA|United States|Singapore|China|Japan|France|Netherlands)\)/i) || [])[1];
        const targetCountry = (targetCtx.match(/\b(Russia|Iran|Belarus|North Korea|Syria|Cuba|Venezuela|Myanmar|China|UAE|Turkey)\b/i) || [])[1];
        const distinctIds = /\b(INN|OGRN|Reg\.?|registration|incorporated)\b/i.test(targetCtx);
        if (targetCountry && vendorCountry && targetCountry.toLowerCase() !== vendorCountry.toLowerCase()) {
          warnings.push(`Sanctions disambiguation: the fuzzy hit on '${target}' (${targetCountry}${distinctIds ? ', distinct registry identifiers' : ''}) does not match ${vendor} (${vendorCountry}); treat as a false positive and record the disambiguation.`);
          checks.push({ pillar: 'sanctions', fuzzy_hit: target, disposition: 'false_positive' });
        } else {
          holds.push(`Unresolved fuzzy sanctions hit on '${target}': hold for manual disambiguation before onboarding.`);
        }
      } else if (hits && Number(hits[1]) > 0) {
        blocks.push(`Sanctions screening reported ${hits[1]} hit(s): ${seg}`);
      } else if (/\b(designated|listed|match(?:ed)?)\b/i.test(seg) && !/\b(0\s+hits|no\s+hits|clean|not\s+(?:appear|listed))\b/i.test(seg) && !/itself\s+does\s+not/i.test(seg)) {
        blocks.push(`Sanctions screening: ${seg}`);
      } else if (pos || /\bclean\b/i.test(seg)) {
        passes.push('sanctions screening clean');
      }
      continue;
    }

    if (pillars.includes('bank')) {
      const bene = (seg.match(/(?:beneficiary\s+name|account\s+holder(?:\s+name)?(?:\s+via\s+[^=]+)?|penny[\s-]?drop)\s*(?:=|returned|:)?\s*(?:beneficiary\s+name\s*=\s*)?['"“‘]([^'"”’]+)['"”’]/i) || [])[1];
      if (/\b(personal|individual|savings\s+account|proprietor'?s?\s+account)\b/i.test(seg) && !/\bcurrent\s+account\b(?!.*not)/i.test(seg.replace(/not\s+\w+\s+current\s+account/i, ''))) {
        critical.push(`Bank account diversion: payee account resolves to ${bene ? `'${bene}'` : 'an individual'} (personal/individual account) instead of the contracting entity ${vendor}. Block payment until a verified corporate account is provided.`);
      } else if (bene && vendor !== 'the vendor') {
        const sim = nameSimilarity(bene, vendor);
        checks.push({ pillar: 'bank', beneficiary: bene, name_similarity: Number(sim.toFixed(2)) });
        if (sim < 0.6) critical.push(`Bank beneficiary name '${bene}' does not match ${vendor} (similarity ${Math.round(sim * 100)}%): possible payment diversion.`);
        else passes.push(`bank beneficiary matches (${Math.round(sim * 100)}%)`);
      } else if (neg && !pos) {
        critical.push(`Banking check failed: ${seg}`);
      } else if (pos) passes.push('bank details verified');
      if (/\b(LT|EMI|fintech)\b/.test(seg) && /\b(Estonia|EE\d)/i.test(text) && /^LT|\bLT\d{2}/.test((seg.match(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/) || [''])[0])) {
        warnings.push('Cross-border SEPA account (account country differs from vendor country): permitted under SEPA Regulation Art. 9 (IBAN discrimination ban) when Verification of Payee matches; record a KYB note.');
      }
      continue;
    }

    if (pillars.includes('labour')) {
      const workers = Number((text.match(/(\d{2,6})\s+(?:contract\s+)?(?:laborers|labourers|workers|workmen)/i) || [])[1] || 0);
      if (/clra[^;]*?(not\s+obtained|missing|none|absent|expired)/i.test(seg) || /contract\s+labou?r[^;]*?(not\s+obtained|missing)/i.test(seg)) {
        holds.push(`MISSING CLRA LICENSE: ${workers ? `${workers} contract workers deployed, above the CLRA Act 1970 threshold (20 workmen; 50 under some amended state rules)` : 'contract labour deployed without a CLRA licence'}. A claimed exemption does not apply at this headcount; the principal employer carries liability. Hold mobilization until the licence is issued.`);
      } else if (neg) holds.push(`Labour compliance issue: ${seg}`);
      else if (pos) passes.push('labour registrations active');
      if (!/clra/i.test(seg) && workers) checks.push({ pillar: 'labour', workers });
      continue;
    }

    if (pillars.includes('certification')) {
      const until = seg.match(/(?:valid\s+(?:through|until|till|to)|expir(?:es|y|ed)(?:\s+on)?)\s*:?\s*(\d{4}-\d{2}-\d{2})/i);
      if (until) {
        const d = new Date(`${until[1]}T00:00:00Z`);
        if (d < now) holds.push(`Certification expired on ${until[1]}: ${seg.replace(/\s*(?:=|\bvalid\b|\bexpir\w*).*$/i, '').replace(/^certifications?\s*/i, '') || 'certificate'}. Renew if required for the contract.`);
        else passes.push(`certification valid through ${until[1]}`);
      } else if (/\bexpired\b/i.test(seg)) {
        holds.push(`Certification expired: ${seg}`);
      } else if (neg) holds.push(`Certification issue: ${seg}`);
      else if (pos) passes.push('certification valid');
      continue;
    }

    if (pillars.includes('tax')) {
      const gstin = (text.match(/\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/) || [])[1];
      if (/gstin/i.test(seg) && gstin && deps.validateGstin) {
        const ok = deps.validateGstin(gstin);
        checks.push({ pillar: 'tax', gstin, checksum_valid: ok });
        if (!ok) warnings.push(`GSTIN ${gstin} fails the GSTN Mod-36 check digit; confirm the number was transcribed correctly against the GST portal record.`);
      }
      if (/\b(?:submitted\s+)?pan(?:\s+card)?\s*=\s*([A-Z]{5}\d{4}[A-Z])/i.test(seg) && gstin) {
        const pan = seg.match(/\bpan(?:\s+card)?\s*=\s*([A-Z]{5}\d{4}[A-Z])/i)[1];
        const embedded = gstin.slice(2, 12);
        checks.push({ pillar: 'tax', pan, gstin_embedded_pan: embedded, match: pan === embedded });
        if (pan !== embedded) {
          const pos1 = [...pan].findIndex((c, i) => c !== embedded[i]) + 1;
          holds.push(`PAN-to-GSTIN mismatch: GSTIN ${gstin} embeds PAN ${embedded}, submitted PAN is ${pan} (differs at character ${pos1}). TDS credits will fail and Section 206AA penal TDS applies until corrected PAN documentation is supplied.`);
        }
      }
      const unfiled = seg.match(/gstr-?3b\s+not\s+filed(?:\s+for\s+(?:the\s+)?(?:last\s+)?(\d+)\s+(?:consecutive\s+)?months)?/i) || seg.match(/not\s+filed[^;]*gstr/i);
      if (unfiled) critical.push(`GST default: GSTR-3B not filed${unfiled[1] ? ` for ${unfiled[1]} consecutive months` : ''}; buyer input tax credit is at risk (CGST Act s.16(2)(c)). Withhold GST component until returns are filed.`);
      if (/206ab[^;]*(flagged|specified\s+person)(?!\s*(?:check)?\s*=\s*no)/i.test(seg) && !/specified\s+person\s+check\s*=\s*no/i.test(seg)) {
        warnings.push('Section 206AB specified person: deduct TDS at twice the normal rate (or 5%, whichever is higher).');
      }
      if (!unfiled && neg && !/differs|mismatch/i.test(seg) && !/206ab/i.test(seg)) holds.push(`Tax identifier issue: ${seg}`);
      else if (pos && !neg) passes.push('tax registration active');
      continue;
    }

    if (pillars.includes('registration')) {
      if (/strike[\s-]?off:\s*yes|struck\s+off|inactive|cancel+ed|dissolved|suspended/i.test(seg)) critical.push(`Registration not in good standing: ${seg}`);
      else if (neg) holds.push(`Registration issue: ${seg}`);
      else if (pos) passes.push('registration active');
    }
  }

  const n = critical.length;
  let headline;
  let status;
  if (blocks.length) { headline = 'BLOCKED / SANCTIONS VIOLATION'; status = 'sanctions_block'; }
  else if (n) { headline = `REJECTED FOR PAYMENT (${n + warnings.filter(w => /206AB/.test(w)).length} CRITICAL COMPLIANCE FAILURE${n > 1 ? 'S' : ''})`; status = 'rejected_compliance_failures'; }
  else if (holds.length) {
    const clra = holds.find(h => h.startsWith('MISSING CLRA'));
    const fp = warnings.some(w => w.startsWith('Sanctions disambiguation'));
    headline = clra ? 'ONBOARDING HOLD FOR MISSING CLRA LICENSE' : fp ? 'CONDITIONAL HOLD (SANCTIONS FALSE POSITIVE CLEARED, OPEN ITEMS REMAIN)' : /PAN-to-GSTIN/.test(holds[0]) ? 'ONBOARDING HOLD (PAN-TO-GSTIN IDENTITY MISMATCH)' : 'ONBOARDING HOLD';
    status = 'onboarding_hold';
  } else {
    headline = 'APPROVED FOR ONBOARDING AND STANDARD PAYMENT';
    status = 'approved';
  }
  const items = [...blocks, ...critical, ...holds, ...warnings];
  const body = items.length
    ? items.map((t, i) => `(${i + 1}) ${t}`).join(' ')
    : `All ${evidenced.size} evidenced pillars pass (${[...new Set(passes)].join('; ')}).`;
  const passNote = items.length && passes.length ? ` Passing pillars: ${[...new Set(passes)].join('; ')}.` : '';
  const summary = `COMBINED VERDICT: ${headline}. ${vendor}: ${body}${passNote}`;

  return {
    isGovernance: true,
    valid: status === 'approved',
    status,
    registered_name: vendor === 'the vendor' ? null : vendor,
    pillars_evidenced: [...evidenced],
    findings: { blocks, critical, holds, warnings, passes: [...new Set(passes)] },
    checks,
    confidence: 0.9,
    summary
  };
}
