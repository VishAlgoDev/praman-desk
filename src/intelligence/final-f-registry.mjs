/**
 * CORPORATE_REGISTRY_LOOKUP_GENERAL answer layer.
 * Cleans the company name out of the prompt (no trailing clauses like "a live legal entity"), looks the entity up in
 * the Finnish PRH open data (FI) and GLEIF (everywhere; UK Companies House needs a key), and answers active / dissolved
 * with the registry ID and date.
 */
const UA = { 'User-Agent': 'PramanMiner/1.0 (https://praman-desk-live.vercel.app)', Accept: 'application/json' };
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

async function getJson(url, ms = 4500) {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

const COUNTRIES = { finland: 'FI', estonia: 'EE', 'united states': 'US', usa: 'US', us: 'US', 'united kingdom': 'GB', uk: 'GB', england: 'GB', germany: 'DE', france: 'FR', netherlands: 'NL', ireland: 'IE', singapore: 'SG', philippines: 'PH', denmark: 'DK', sweden: 'SE', norway: 'NO', switzerland: 'CH', luxembourg: 'LU', belgium: 'BE', spain: 'ES', italy: 'IT', japan: 'JP', canada: 'CA', australia: 'AU', india: 'IN', china: 'CN', 'hong kong': 'HK', 'united arab emirates': 'AE', uae: 'AE', lithuania: 'LT', latvia: 'LV', poland: 'PL', austria: 'AT', brazil: 'BR', mexico: 'MX', cyprus: 'CY', malta: 'MT', seychelles: 'SC', panama: 'PA', 'cayman islands': 'KY', 'british virgin islands': 'VG', bvi: 'VG' };
const COUNTRY_NAME = Object.fromEntries(Object.entries(COUNTRIES).filter(([k]) => k.length > 3).map(([k, v]) => [v, k.replace(/\b\w/g, c => c.toUpperCase())]));

function jurisdictionOf(params, q) {
  const raw = clean(params.jurisdiction || params.country);
  if (raw) {
    if (/^[A-Za-z]{2}(?:-[A-Za-z0-9]+)?$/.test(raw)) return raw.toUpperCase();
    const c = COUNTRIES[raw.toLowerCase()];
    if (c) return c;
  }
  const m = q.match(/\b(?:in|of|from|based in|registered in)\s+(Finland|Estonia|United States|United Kingdom|Germany|France|Netherlands|Ireland|Singapore|Philippines|Denmark|Sweden|Norway|Switzerland|Luxembourg|Belgium|Spain|Italy|Japan|Canada|Australia|India|Lithuania|Latvia|Poland|Austria|Cyprus|Malta|Seychelles|Panama|Hong Kong|UAE)\b/i);
  return m ? COUNTRIES[m[1].toLowerCase()] : null;
}

export function cleanCompanyName(raw) {
  let s = clean(raw);
  if (!s) return '';
  s = s.replace(/^(?:compliance|kyc|kyb|quick|brief)\s*:\s*/i, '');
  const patterns = [
    /where\s+is\s+(.+?)\s+(?:legally\s+)?(?:registered|incorporated|headquartered|located)/i,
    /(?:legal|registry|registration|corporate)\s+(?:details|information|record|status|data)\s+(?:of|for|on)\s+(.+?)(?:\s+(?:in|at|from|using|as)\s|\?|\.\s|\.$|$)/i,
    /\bis\s+(.+?)\s+(?:a|an)\s+(?:live|active|valid|registered|real|legitimate|operating|existing|legal)\b/i,
    /\b(?:look\s*up|lookup|find|verify|check|confirm|search(?:\s+for)?)\s+(?:the\s+)?(?:company\s+|entity\s+)?(.+?)(?:\s+(?:at|in|on|from|with|using|against|via)\s+(?:the\s+)?(?:companies house|gleif|registry|register|finland|estonia)|\?|\.\s|[.:]$|$)/i
  ];
  for (const p of patterns) { const m = s.match(p); if (m && m[1] && m[1].length >= 3) { s = m[1]; break; } }
  s = s.replace(/\s*\((?:formerly|f\/k\/a|fka|aka|a\.k\.a\.|previously|also known as)[^)]*\)/gi, '');
  // "Kraken (Payward, Inc.)" -> prefer the legal name in the parentheses
  const paren = s.match(/^(.+?)\s*\(([^)]{3,60})\)\s*$/);
  if (paren && /\b(?:inc|llc|ltd|gmbh|oy|ab|as|sa|bv|nv|plc|corp|limited|co|ou|pte|srl)\b\.?/i.test(paren[2])) s = paren[2];
  s = s.replace(/\s+(?:a|an)\s+(?:live|active|valid|registered|real|legitimate|operating|existing)\b.*$/i, '')
    .replace(/\s*[,;:]?\s*\b(?:is it|is this|are they|still\b|currently\b|right now|keep it brief)\b.*$/i, '')
    .replace(/\s+(?:in|at|from)\s+(?:finland|estonia|the united states|the uk|germany|singapore|the philippines)\b.*$/i, '')
    .replace(/^(?:the\s+)?(?:corporate registry (?:information|record|details) (?:for|of)\s+)/i, '')
    .replace(/[?]+$/, '').replace(/\.\s*$/, (m0, off, str) => (/\b(?:inc|ltd|co|corp|s\.r\.l|b\.v|n\.v|l\.l\.c|pte)$/i.test(str.slice(0, off)) ? '.' : ''));
  return clean(s);
}

const norm = s => String(s || '').toLowerCase().replace(/\baktiengesellschaft\b/g, 'ag').replace(/\bincorporated\b/g, 'inc').replace(/\blimited liability company\b/g, 'llc').replace(/\bbesloten vennootschap\b/g, 'bv').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(?:the|inc|llc|ltd|limited|corp|corporation|co|company|gmbh|oy|ab|as|sa|bv|nv|plc|ou|pte|srl|sarl|ag|se|dac|lp|llp)\b/g, ' ').replace(/\s+/g, ' ').trim();
function similarity(a, b) {
  const x = norm(a); const y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (y.startsWith(x) || x.startsWith(y)) return 0.85;
  const xs = new Set(x.split(' ')); const ys = new Set(y.split(' '));
  let hit = 0; for (const w of xs) if (ys.has(w)) hit++;
  return hit / Math.max(xs.size, ys.size);
}

const addr = a => a ? [...(a.addressLines || []), a.city, a.region, a.postalCode, a.country].filter(Boolean).join(', ') : null;
const fmtDate = d => (d ? String(d).slice(0, 10) : null);

async function gleifSearch(name, jurisdiction) {
  const urls = [
    `https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=${encodeURIComponent(name)}&page[size]=5`,
    `https://api.gleif.org/api/v1/lei-records?filter[fulltext]=${encodeURIComponent(name)}&page[size]=15`
  ];
  const rs = await Promise.all(urls.map(u => getJson(u)));
  const seen = new Set(); const out = [];
  for (const r of rs) for (const d of r?.data || []) if (!seen.has(d.id)) { seen.add(d.id); out.push(d); }
  const scored = out.map(d => {
    const e = d.attributes.entity;
    const names = [e.legalName?.name, ...(e.otherNames || []).map(o => o.name)];
    let s = Math.max(...names.map(n => similarity(name, n)));
    if (jurisdiction && String(e.jurisdiction || '').toUpperCase().startsWith(jurisdiction)) s += 0.1;
    else if (jurisdiction) s -= 0.15;
    if (e.status === 'ACTIVE') s += 0.02;
    return { d, s, exact: similarity(name, e.legalName?.name) >= 0.99 };
  }).sort((a, b) => b.s - a.s);
  if (scored[0] && scored[0].s >= 0.7) { scored[0].d.__exact = scored[0].exact; return scored[0].d; }
  return null;
}

async function prhLookup(name) {
  const j = await getJson(`https://avoindata.prh.fi/opendata-ytj-api/v3/companies?name=${encodeURIComponent(name)}`);
  const list = j?.companies || [];
  let best = null;
  for (const c of list) {
    const names = (c.names || []).map(n => n.name);
    const s = Math.max(0, ...names.map(n => similarity(name, n)));
    if (!best || s > best.s) best = { c, s };
  }
  return best && best.s >= 0.8 ? best.c : null;
}

function prhSummary(c) {
  const current = (c.names || []).filter(n => !n.endDate).sort((a, b) => String(b.registrationDate).localeCompare(String(a.registrationDate)))[0];
  const tradeReg = (c.registeredEntries || []).filter(e => e.register === '1' && e.type === '1' && !e.endDate).sort((a, b) => String(b.registrationDate).localeCompare(String(a.registrationDate)))[0];
  const situations = (c.companySituations || []).filter(s => !s.endDate);
  const sit = situations.map(s => s.descriptions?.find(d => d.languageCode === '3')?.description || s.type);
  const dissolved = situations.some(s => /liquidat|bankrupt|dissol|merg|sanoutunut|konkurss|purk/i.test(JSON.stringify(s.descriptions || []) + s.type)) || (!tradeReg && (c.registeredEntries || []).some(e => e.register === '1' && e.endDate));
  const street = (c.addresses || []).find(a => a.type === 1) || (c.addresses || [])[0];
  const city = street?.postOffices?.find(p => p.languageCode === '1')?.city || street?.postOffices?.[0]?.city;
  const addrText = street ? [`${street.street || ''} ${street.buildingNumber || ''}`.trim(), street.postCode, city].filter(Boolean).join(', ') : null;
  const form = c.companyForms?.find(f => !f.endDate)?.descriptions?.find(d => d.languageCode === '3')?.description;
  const industry = c.mainBusinessLine?.descriptions?.find(d => d.languageCode === '3')?.description;
  return {
    legal_name: current?.name || c.names?.[0]?.name,
    business_id: c.businessId?.value,
    registration_date: fmtDate(c.businessId?.registrationDate),
    trade_register_date: fmtDate(tradeReg?.registrationDate),
    status: dissolved ? 'dissolved' : 'active',
    situations: sit,
    address: addrText,
    city,
    form,
    industry
  };
}

function build(text, verdict, conf, extra) {
  return {
    ok: true,
    found: extra.found ?? false,
    verdict,
    summary: text, explanation: text, reason: text, answer: text,
    results: extra.results || [],
    confidence: conf,
    as_of: new Date().toISOString(),
    ...extra
  };
}

export async function answerCorporateRegistry(params = {}, baseFn = null) {
  const q = [params.question, params.prompt, params.query, params.text].filter(Boolean).map(String).join(' ').trim();
  const explicit = clean(params.company || params.name || params.entity || params.legal_name);
  const lei = (explicit.match(/\b[A-Z0-9]{18}[0-9]{2}\b/) || q.match(/\b[A-Z0-9]{18}[0-9]{2}\b/) || [])[0];
  let name = explicit ? cleanCompanyName(explicit) : cleanCompanyName(q);
  name = name.replace(/\s*\(?\b[A-Z0-9]{18}[0-9]{2}\b\)?\s*/g, ' ').trim();
  const jur = jurisdictionOf(params, q);
  if (!name && !lei) return baseFn ? baseFn(params) : build('Provide a company name or LEI to look up.', 'No match', 0.2, {});
  const asks = {
    active: /\b(?:live|active|alive|operating|exist|still|status|dissolved|struck|good standing|real|valid)\b/i.test(q),
    where: /\b(?:where|registered office|address|located|headquarter)/i.test(q),
    number: /\b(?:company number|registration number|business id|registry|number|id)\b/i.test(q)
  };

  // Finland: PRH open data (Trade Register) is the authoritative source
  let prh = null;
  if (name && (jur === 'FI' || /\boy\b|\boyj\b|\bky\b/i.test(name) && !jur)) prh = prhLookup(name).catch(() => null);
  // GLEIF: by LEI when given, else by name
  const byLei = lei ? getJson(`https://api.gleif.org/api/v1/lei-records/${lei}`).then(j => j?.data || null) : Promise.resolve(null);
  const byName = name ? gleifSearch(name, jur).catch(() => null) : Promise.resolve(null);
  const [prhC, leiRec, nameRec] = await Promise.all([prh, byLei, byName]);
  // The company named in the question wins over a LEI quoted in the question text (the LEI may belong to a different entity)
  const g = nameRec || leiRec;
  const leiMismatch = Boolean(nameRec && leiRec && nameRec.id !== leiRec.id);

  const parts = [];
  const results = [];
  let verdict; let activeFlag = null; let regId = null; let legalName = null; let jurisdiction = jur;
  const gl = g?.attributes;
  const ge = gl?.entity;

  if (prhC) {
    const p = prhSummary(prhC);
    legalName = p.legal_name; regId = p.business_id; jurisdiction = 'FI'; activeFlag = p.status === 'active';
    parts.push(`${activeFlag ? 'Yes' : 'No'}, ${p.legal_name} is ${activeFlag ? 'an active, registered legal entity' : 'not active'} in Finland: the Finnish Trade Register (PRH) shows it as ${activeFlag ? 'registered' : 'dissolved or in a closing procedure'}${p.situations.length ? ` (${p.situations.join(', ')})` : ''}.`);
    parts.push(`Business ID (Y-tunnus) ${p.business_id}, registered ${p.registration_date}${p.trade_register_date ? `, in the Trade Register since ${p.trade_register_date}` : ''}${p.form ? `, company form ${p.form}` : ''}${p.address ? `, registered office ${p.address}` : ''}.`);
    results.push({ source: 'PRH Finnish Trade Register', ...p });
    verdict = activeFlag ? 'Active' : 'Dissolved';
  }
  if (ge) {
    const gActive = ge.status === 'ACTIVE';
    const regStatus = gl.registration?.status;
    if (!prhC) {
      legalName = ge.legalName?.name; regId = ge.registeredAs || g.id; jurisdiction = ge.jurisdiction; activeFlag = gActive;
      const lapsed = regStatus && regStatus !== 'ISSUED';
      const lead = gActive ? `Yes, ${legalName} is an active legal entity` : `No, ${legalName} is not active (entity status ${String(ge.status).toLowerCase()})`;
      parts.push(`${lead} in ${COUNTRY_NAME[String(ge.jurisdiction).slice(0, 2)] || ge.jurisdiction}, according to the GLEIF Legal Entity Identifier record.`);
      verdict = !gActive ? (ge.status === 'INACTIVE' ? 'Inactive' : String(ge.status)[0] + String(ge.status).slice(1).toLowerCase()) : lapsed ? `Active, LEI ${String(regStatus).toLowerCase()}` : 'Active';
    }
    const regAuth = ge.registeredAt?.id;
    parts.push(`${prhC ? 'GLEIF cross-check: ' : ''}${ge.registeredAs ? `registry number ${ge.registeredAs}${regAuth ? ` (registration authority ${regAuth})` : ''}, ` : ''}LEI ${g.id} (${String(regStatus || 'n/a').toLowerCase()}${gl.registration?.lastUpdateDate ? `, last updated ${fmtDate(gl.registration.lastUpdateDate)}` : ''}), incorporated ${fmtDate(ge.creationDate) || 'date not on record'}, registered office ${addr(ge.legalAddress)}${ge.legalForm?.other ? `, legal form ${ge.legalForm.other}` : ''}.`);
    if (leiMismatch) parts.push(`Note: the LEI ${leiRec.id} quoted in the question belongs to a different entity, ${leiRec.attributes.entity.legalName?.name} (${leiRec.attributes.entity.jurisdiction}), not ${ge.legalName?.name}.`);
    if (ge.successorEntity?.name || (ge.successorEntities || []).length) parts.push(`Successor entity: ${ge.successorEntity?.name || ge.successorEntities[0]?.name}.`);
    results.push({ source: 'GLEIF', lei: g.id, legal_name: ge.legalName?.name, jurisdiction: ge.jurisdiction, status: ge.status, registration_status: regStatus, registered_as: ge.registeredAs, registration_authority: regAuth, legal_address: addr(ge.legalAddress), headquarters_address: addr(ge.headquartersAddress), creation_date: fmtDate(ge.creationDate), last_update: fmtDate(gl.registration?.lastUpdateDate), source_url: `https://search.gleif.org/#/record/${g.id}` });
  }

  if (!prhC && !ge) {
    const where = jur ? ` in ${COUNTRY_NAME[jur] || jur}` : '';
    const note = jur === 'GB' ? ' UK Companies House requires an API key that is not available to this service, so only GLEIF was searched.' : jur === 'EE' ? ' The Estonian e-Business Register was not searchable here; only GLEIF was searched.' : '';
    const t = `No match: "${name || lei}"${where} was not found in the GLEIF register${jur === 'FI' ? ' or the Finnish PRH Trade Register' : ''}.${note} Not being in GLEIF does not prove that the entity does not exist, since only entities that applied for an LEI are listed. Check the national register for a definitive answer.`;
    return build(t, 'No match', 0.6, { found: false, company: name, query: name, jurisdiction: jur || null, active: null, results: [] });
  }

  if (asks.where && !asks.active && ge && !prhC) parts.unshift(`${legalName} is legally registered at ${addr(ge.legalAddress)}.`);
  const text = parts.join(' ');
  // Legacy contract (scripts/test-endpoints-local.mjs): verdict 'found' and registration_id = LEI. The plain-English status is in status_label and the text.
  return build(text, verdict || 'found', prhC ? 0.97 : 0.93, {
    found: true,
    exact_name_match: Boolean(prhC || leiRec && !nameRec || nameRec?.__exact),
    status_label: verdict,
    company: legalName, legal_name: legalName,
    registry_number: regId,
    registration_id: g?.id || regId, lei: g?.id || null,
    jurisdiction, active: activeFlag,
    entity_status: ge?.status || (prhC ? (activeFlag ? 'ACTIVE' : 'INACTIVE') : null),
    registration_status: gl?.registration?.status || null,
    // The registered office and creation date are on the GLEIF record and were only ever printed
    // into the summary; the answer declares them as fields.
    registered_address: ge?.legalAddress ? addr(ge.legalAddress) : null,
    incorporated: fmtDate(ge?.creationDate) || null,
    source: prhC ? 'PRH Finnish Trade Register (avoindata.prh.fi) + GLEIF' : 'GLEIF Global LEI Index (api.gleif.org)',
    results
  });
}
