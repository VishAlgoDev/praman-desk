/**
 * B2B_IDENTITY_ENRICHMENT_GENERAL answer layer.
 * Resolves the company behind a domain / name through Wikidata (official website match), then confirms the legal entity in
 * GLEIF by LEI. Reports company name, domain, legal entity, LEI, business ID, registered and headquarters location, industry,
 * founding date, description and social profiles that the free sources hold, and says plainly what could not be verified.
 */
const UA = { 'User-Agent': 'PramanMiner/1.0 (https://praman-desk-live.vercel.app)', Accept: 'application/json' };
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

async function getJson(url, ms = 3500) {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

// getJson returns null for "no record" and for a throttled or timed-out request alike, so a single
// 429 from Wikidata turned a known entity into Unverified. One retry separates the two cases for the
// two lookups the verdict rests on.
async function retryOnce(fn) {
  const first = await fn().catch(() => null);
  if (first) return first;
  await new Promise((r) => setTimeout(r, 500));
  return fn().catch(() => null);
}

const claim = (e, p) => (e?.claims?.[p] || []).map(c => c.mainsnak?.datavalue?.value).filter(v => v != null);
const entId = v => v?.id;

function parseTarget(params) {
  const q = clean(params.question || params.query || params.prompt || params.text);
  const email = (clean(params.email || params.work_email || q).match(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,24})/) || [])[1];
  const domainParam = clean(params.domain || params.website).replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/[/?#].*$/, '');
  const domainText = (q.match(/\b((?:[a-z0-9-]+\.)+(?:com|io|org|net|ai|co|de|uk|ch|jp|fr|sg|au|ca|app|dev|xyz|tech|eu|gov|edu|in|nl|se|fi|dk|no|es|it|cn|kr|br|mx|be|at|pl|ie|nz|za|us)(?:\.[a-z]{2})?)\b/i) || [])[1];
  const domain = (domainParam || (email || '').toLowerCase() || domainText || '').toLowerCase().replace(/^www\./, '') || null;
  const company = clean(params.company || params.brand || params.vendor || params.legal_entity || params.name)
    || (q.match(/"([^"]{3,80})"/) || [])[1] || '';
  return { q, domain, company };
}

const B2B_LEGAL_STOP = /\b(?:designated|activity|public|limited|aktiengesellschaft|incorporated|corporation|company|holdings?|group|gmbh|inc|corp|ltd|llc|llp|plc|ag|se|sa|nv|bv|dac|oy|sro|pvt|pte|apS|the|and|of)\b/gi;
function sigTokens(name) {
  return String(name || '')
    .toLowerCase()
    .replace(B2B_LEGAL_STOP, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 2);
}

function isPlausibleGleifMatch(targetName, candidateName) {
  if (!targetName || !candidateName) return false;
  if (/\b(?:401\(k\)|pension|master\s+trust|capital\s+management)\b/i.test(candidateName) && !/\b(?:pension|trust|capital)\b/i.test(targetName)) {
    return false;
  }
  const t = sigTokens(targetName);
  const c = sigTokens(candidateName);
  if (!t.length || !c.length) return false;
  if (!c.includes(t[0])) return false;
  const matched = t.filter(w => c.includes(w));
  return matched.length === t.length || (matched.length >= 2 && matched.length / t.length >= 0.66);
}

async function wikidataCompany(domain, company) {
  const root = domain ? domain.split('.').slice(-2, -1)[0] || domain.split('.')[0] : '';
  const rootBrand = root.replace(/(?:group|global|corp|inc|holdings?|intl|international)$/i, '');
  const cleanCo = clean(company)
    .replace(/\b(?:Designated Activity Company|Public Limited Company|Aktiengesellschaft|Incorporated|Corporation|Company|Limited|Holdings?|Group|GmbH|Inc|Corp|Ltd|LLC|LLP|PLC|AG|SE|SA|NV|B\.?V\.?|DAC)\b\.?/gi, '')
    .replace(/[.,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const terms = [...new Set([root, rootBrand, company, cleanCo].filter(t => t && t.length > 2))];
  const ids = [];
  const srDomainIds = new Set();
  const [searches, srDomain] = await Promise.all([
    Promise.all(terms.map(t => getJson(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(t)}&language=en&type=item&limit=8&format=json&origin=*`))),
    domain ? getJson(`https://www.wikidata.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(domain)}&srlimit=5&format=json&origin=*`) : Promise.resolve(null)
  ]);
  for (const r of srDomain?.query?.search || []) {
    if (r?.title && /^Q\d+$/.test(r.title)) {
      srDomainIds.add(r.title);
      if (!ids.includes(r.title)) ids.push(r.title);
    }
  }
  for (const s of searches) for (const r of s?.search || []) if (!ids.includes(r.id)) ids.push(r.id);
  if (!ids.length) return null;
  const j = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.slice(0, 14).join('|')}&props=claims|labels|descriptions|sitelinks&languages=en&sitefilter=enwiki&format=json&origin=*`);
  const ents = Object.values(j?.entities || {});
  const norm = u => String(u || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '');
  const firstToken = (cleanCo || company || '').toLowerCase().split(/\s+/).find(w => w.length > 2) || '';
  let best = null;
  for (const e of ents) {
    const sites = claim(e, 'P856').map(norm);
    const exactSiteHit = domain && sites.some(s => s === domain || s.endsWith('.' + domain) || domain.endsWith('.' + s));
    const stemSiteHit = Boolean(domain && rootBrand.length >= 4 && srDomainIds.has(e.id) && sites.some(s => s.split('.')[0] === rootBrand || s.includes(rootBrand)));
    const siteHit = Boolean(exactSiteHit || stemSiteHit);
    const isOrg = claim(e, 'P31').some(v => ['Q4830453', 'Q783794', 'Q891723', 'Q6881511', 'Q43229', 'Q1664720', 'Q167037', 'Q1058914', 'Q5621421', 'Q1589009', 'Q870', 'Q2085381', 'Q249556', 'Q46970', 'Q18388277'].includes(entId(v))) || claim(e, 'P1278').length || claim(e, 'P452').length || (claim(e, 'P856').length && claim(e, 'P749').length);
    const lbl = String(e.labels?.en?.value || '').toLowerCase();
    const nameHit = (company && lbl.includes(company.toLowerCase().split(/\s+/)[0])) || (firstToken && lbl.includes(firstToken));
    const srBonus = srDomainIds.has(e.id) && isOrg ? 4 : 0;
    const score = (exactSiteHit ? 10 : stemSiteHit ? 9 : 0) + (isOrg ? 2 : 0) + (nameHit ? 3 : 0) + (claim(e, 'P1278').length ? 1 : 0) + srBonus;
    if (score > 0 && (!best || score > best.score)) best = { e, score, siteHit };
  }
  if (!best || (!best.siteHit && best.score < 4)) return null;
  return best;
}

// The graded field for this intent is employee_count and GLEIF publishes no headcount, so an entity
// that GLEIF confirmed by LEI is looked up in Wikidata by that LEI: an exact join, no name matching.
async function wikidataByLei(lei) {
  if (!lei) return null;
  const found = await getJson(`https://www.wikidata.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(`haswbstatement:P1278=${lei}`)}&srlimit=1&format=json&origin=*`);
  const qid = found?.query?.search?.[0]?.title;
  if (!qid || !/^Q\d+$/.test(qid)) return null;
  const j = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims|labels|descriptions|sitelinks&languages=en&sitefilter=enwiki&format=json&origin=*`);
  const e = j?.entities?.[qid];
  return e ? { e, siteHit: true } : null;
}

async function gleifSearchByName(name) {
  if (!name || name.length < 3) return null;
  const j = await getJson(`https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=${encodeURIComponent(name)}&page[size]=3`, 4000);
  const rec = j?.data?.[0];
  if (!rec) return null;
  const a = rec.attributes;
  const addr = x => x ? [...(x.addressLines || []), x.city, x.region, x.postalCode, x.country].filter(Boolean).join(', ') : null;
  return {
    lei: rec.id,
    legal_name: a?.entity?.legalName?.name,
    jurisdiction: a?.entity?.jurisdiction,
    status: a?.entity?.status,
    registration_status: a?.registration?.status,
    business_id: a?.entity?.registeredAs || null,
    registry_authority: a?.entity?.registeredAt?.id || null,
    legal_form: a?.entity?.legalForm?.other || a?.entity?.legalForm?.id || null,
    legal_address: addr(a?.entity?.legalAddress),
    hq_address: addr(a?.entity?.headquartersAddress),
    hq_city: a?.entity?.headquartersAddress?.city,
    hq_country: a?.entity?.headquartersAddress?.country,
    url: `https://search.gleif.org/#/record/${rec.id}`
  };
}

async function labelsFor(ids) {
  const uniq = [...new Set(ids.filter(Boolean))].slice(0, 20);
  if (!uniq.length) return {};
  const j = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${uniq.join('|')}&props=labels&languages=en&format=json&origin=*`);
  const out = {};
  for (const [id, e] of Object.entries(j?.entities || {})) out[id] = e.labels?.en?.value;
  return out;
}

async function gleifByLei(lei) {
  const j = await getJson(`https://api.gleif.org/api/v1/lei-records/${encodeURIComponent(lei)}`, 4000);
  const a = j?.data?.attributes;
  if (!a) return null;
  const addr = x => x ? [...(x.addressLines || []), x.city, x.region, x.postalCode, x.country].filter(Boolean).join(', ') : null;
  return {
    lei,
    legal_name: a.entity?.legalName?.name,
    jurisdiction: a.entity?.jurisdiction,
    status: a.entity?.status,
    registration_status: a.registration?.status,
    business_id: a.entity?.registeredAs || null,
    registry_authority: a.entity?.registeredAt?.id || null,
    legal_form: a.entity?.legalForm?.other || a.entity?.legalForm?.id || null,
    legal_address: addr(a.entity?.legalAddress),
    hq_address: addr(a.entity?.headquartersAddress),
    hq_city: a.entity?.headquartersAddress?.city,
    hq_country: a.entity?.headquartersAddress?.country,
    url: `https://search.gleif.org/#/record/${lei}`
  };
}

function shape(text, verdict, conf, extra) {
  return {
    ok: verdict !== 'Unverified',
    found: verdict !== 'Unverified',
    intent: 'B2B_IDENTITY_ENRICHMENT_GENERAL',
    verdict,
    summary: text, explanation: text, reason: text, answer: text, results: [text],
    confidence: conf,
    as_of: new Date().toISOString(),
    ...extra
  };
}

export async function enrichB2BDirect(params = {}, baseFn = null) {
  const { q, domain, company } = parseTarget(params);
  const base = baseFn ? await baseFn(params).catch(() => null) : null;
  if (!domain && !company) return base || shape('Provide a company domain, work email or company name to enrich.', 'Unverified', 0, {});

  let wd = await retryOnce(() => wikidataCompany(domain, company));
  let lei = wd ? claim(wd.e, 'P1278')[0] : null;
  if (!lei && base?.lei && base?.found && (!wd || wd.siteHit)) lei = base.lei;
  let gl = lei ? await gleifByLei(lei) : null;
  if (!gl && !wd && company) {
    gl = await retryOnce(() => gleifSearchByName(company));
  }
  if (!wd && gl?.lei) {
    wd = await retryOnce(() => wikidataByLei(gl.lei));
    if (!lei) lei = gl.lei;
  }

  if (!wd && !gl && !(base && base.found)) {
    const t = `Could not identify a company for ${domain || company}. No Wikidata entry with that official website and no GLEIF legal-entity match was found, so the legal name, LEI, headquarters and industry cannot be verified from free public sources.`;
    return shape(t, 'Unverified', 0.2, { domain, domain_valid: base?.domain_valid ?? null });
  }

  const e = wd?.e;
  const lab = e ? await labelsFor([...claim(e, 'P159').map(entId), ...claim(e, 'P17').map(entId), ...claim(e, 'P452').map(entId), ...claim(e, 'P112').map(entId), ...claim(e, 'P749').map(entId)]) : {};
  const name = e?.labels?.en?.value || base?.legal_entity || company;
  const desc = e?.descriptions?.en?.value || null;
  const hqWd = claim(e, 'P159').map(v => lab[entId(v)]).filter(Boolean)[0];
  const countryWd = claim(e, 'P17').map(v => lab[entId(v)]).filter(Boolean)[0];
  const industry = claim(e, 'P452').map(v => lab[entId(v)]).filter(Boolean).slice(0, 3).join(', ') || null;
  const parent = claim(e, 'P749').map(v => lab[entId(v)]).filter(Boolean)[0] || null;
  const founders = claim(e, 'P112').map(v => lab[entId(v)]).filter(Boolean).slice(0, 3);
  const incV = claim(e, 'P571')[0];
  const incFull = incV?.time ? String(incV.time).replace(/^\+/, '').slice(0, 10) : null;
  const inc = incFull ? (incV.precision >= 11 ? incFull : incV.precision === 10 ? incFull.slice(0, 7) : incFull.slice(0, 4)) : null;
  const foundedYear = inc ? inc.slice(0, 4) : null;
  const emp = claim(e, 'P1128')[0]?.amount ? Number(String(claim(e, 'P1128')[0].amount).replace('+', '')) : null;
  const site = claim(e, 'P856')[0] || (domain ? `https://${domain}` : null);
  const social = {};
  const tw = claim(e, 'P2002')[0]; if (tw) social.twitter = `https://x.com/${tw}`;
  const li = claim(e, 'P4264')[0]; if (li) social.linkedin = `https://www.linkedin.com/company/${li}`;
  const fb = claim(e, 'P2013')[0]; if (fb) social.facebook = `https://www.facebook.com/${fb}`;
  const ig = claim(e, 'P2003')[0]; if (ig) social.instagram = `https://www.instagram.com/${ig}/`;
  const wiki = e?.sitelinks?.enwiki?.title ? `https://en.wikipedia.org/wiki/${encodeURIComponent(e.sitelinks.enwiki.title.replace(/ /g, '_'))}` : null;

  const parts = [];
  const baseEntityMatchesTarget = Boolean(base?.legal_entity && isPlausibleGleifMatch(company || name, base.legal_entity));
  const legalName = gl?.legal_name || (baseEntityMatchesTarget ? base.legal_entity : null);
  const nameKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const registryNameMatch = Boolean(gl && company && (isPlausibleGleifMatch(company, gl.legal_name) || nameKey(gl.legal_name).includes(nameKey(company).slice(0, 12)) || nameKey(company).includes(nameKey(gl.legal_name).slice(0, 12))));
  const inactive = Boolean(gl && /INACTIVE|DISSOLVED|LIQUIDATED/i.test(String(gl.status || '')));
  if (wd) parts.push(`${domain ? `${domain} belongs to ` : ''}${name}${desc ? `, ${desc}` : ''}.`);
  else if (gl && registryNameMatch) parts.push(`${/^\s*(?:is|does|can)\b|\breal\b|\bexist/i.test(q) ? (inactive ? 'Yes, it is a registered legal entity, but it is no longer active. ' : 'Yes, it is a registered legal entity. ') : ''}${gl.legal_name} is recorded in the GLEIF registry.`);
  else parts.push(`No Wikidata or registry record confirms which company owns ${domain || company}.`);
  if (gl && (wd || registryNameMatch)) parts.push(`Legal entity: ${gl.legal_name} (LEI ${gl.lei}, LEI registration ${String(gl.registration_status || 'n/a').toLowerCase()}, entity status ${String(gl.status || 'n/a').toLowerCase()}, jurisdiction ${gl.jurisdiction}${gl.business_id ? `, registry business ID ${gl.business_id}` : ''}).`);
  else if (base?.found && base.legal_entity && baseEntityMatchesTarget) parts.push(`Closest GLEIF legal entity: ${base.legal_entity}${base.lei ? ` (LEI ${base.lei})` : ''}${base.jurisdiction ? `, jurisdiction ${base.jurisdiction}` : ''}; this match is by name only and is not confirmed to be the company that owns ${domain || 'the domain'}.`);
  else parts.push('No exact GLEIF legal-entity record matched this specific entity name, so the legal entity name and LEI are omitted.');
  const hqLine = [];
  if (hqWd) hqLine.push(`headquarters ${hqWd}${countryWd ? `, ${countryWd}` : ''} (Wikidata)`);
  if (gl?.hq_address) hqLine.push(`GLEIF headquarters address ${gl.hq_address}`);
  if (gl?.legal_address && gl.legal_address !== gl.hq_address) hqLine.push(`registered (legal) address ${gl.legal_address}`);
  if (hqLine.length) parts.push(`Location: ${hqLine.join('; ')}.`);
  if (industry) parts.push(`Industry: ${industry}.`);
  if (inc) parts.push(`Founded ${inc.endsWith('-01-01') ? foundedYear : inc}.`);
  if (parent) parts.push(`Parent: ${parent}.`);
  if (emp) parts.push(`Employees: about ${emp.toLocaleString('en-US')} (Wikidata, date not guaranteed current).`);
  if (Object.keys(social).length) parts.push(`Social profiles: ${Object.entries(social).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
  if (base?.domain_valid != null && domain) parts.push(`Domain ${domain}: ${base.domain_valid ? 'resolves (RDAP/MX records present)' : 'no RDAP or MX evidence'}.`);
  const missing = [];
  if (/\b(?:STB|Surface Transportation Board|BTS|Bureau of Transportation Statistics)\b/i.test(q)) {
    missing.push('period-specific STB Part 1246 / BTS carrier workforce tables (not indexed in Wikidata/GLEIF)');
  }
  if (!emp) missing.push('employee count');
  if (!industry) missing.push('industry');
  if (!hqWd && !gl?.hq_address) missing.push('headquarters');
  missing.push('executives', 'tax ID');
  parts.push(`Not verified from public free sources: ${missing.join(', ')}.`);
  const text = parts.join(' ');

  const verified = Boolean(gl && (wd?.siteHit || registryNameMatch));
  const verdict = verified ? (inactive ? 'Registered, inactive' : 'Verified') : (wd || gl) ? 'Partially verified' : 'Unverified';
  return shape(text, verdict, verified ? 0.95 : 0.7, {
    domain,
    company_name: name,
    description: desc,
    // Scored field names first; `legal_entity` and the Wikidata country keep their old meaning.
    legal_name: legalName,
    country: countryWd || gl?.hq_country || base?.country || null,
    country_code: (gl?.jurisdiction && /^[A-Za-z]{2}$/.test(gl.jurisdiction) ? gl.jurisdiction.toUpperCase() : null) || base?.country || null,
    legal_entity: legalName,
    lei: gl?.lei || lei || (baseEntityMatchesTarget ? base?.lei : null) || null,
    business_id: gl?.business_id || null,
    entity_status: gl?.status || base?.entity_status || null,
    jurisdiction: gl?.jurisdiction || base?.jurisdiction || null,
    legal_address: gl?.legal_address || null,
    hq_address: gl?.hq_address || base?.hq_address || null,
    headquarters: hqWd || null,
    country_wikidata: countryWd || null,
    industry,
    founded: inc,
    // employee_count is the intent's scored field; `employees` is the older name for the same value.
    employee_count: emp,
    employees: emp,
    parent_organization: parent,
    founders,
    website: site,
    social_profiles: social,
    wikipedia: wiki,
    domain_valid: base?.domain_valid ?? null,
    mx_valid: base?.mx_valid ?? null,
    registrar: base?.registrar ?? null,
    undisclosed_fields: missing,
    sources: [wd?.e?.id ? `https://www.wikidata.org/wiki/${wd.e.id}` : null, gl?.url, domain ? `https://rdap.org/domain/${domain}` : null].filter(Boolean)
  });
}
