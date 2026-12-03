/**
 * Turns resolved public-source data (GSQ register + Wikipedia) or a curated Queensland dossier
 * into one profile shape that the Gold Rush page and API render.
 */
import { distanceKm } from './final-k-live.mjs';

const GSQ_REGISTER_URL = 'https://www.business.qld.gov.au/industries/mining-energy-water/resources/geoscience-information/maps-datasets/digital-data/mineral-occurrence';
const WIKIDATA_URL = (q) => `https://www.wikidata.org/wiki/${q}`;

const article = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a');
const lcFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const sentence = (s) => { const t = String(s || '').trim(); return t ? (/[.!?]$/.test(t) ? t : `${t}.`) : ''; };
const mapUrl = (lat, lon) => (lat != null && lon != null ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=11/${lat}/${lon}` : null);
const fmt = (n) => Number(n).toLocaleString('en-AU', { maximumFractionDigits: Math.abs(Number(n)) < 10 ? 2 : 1 });
const uniq = (arr) => [...new Set(arr.filter(Boolean))];

function introSentences(text, max = 2, limit = 430) {
  const t = String(text || '').replace(/\s*\([^)]*(?:pronounc|listen|[^\x00-\x7F])[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
  const out = [];
  let len = 0;
  for (const sent of t.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
    if (len + sent.length > limit && out.length) break;
    out.push(sent); len += sent.length;
    if (out.length >= max) break;
  }
  return out.join(' ');
}

function gsqIdentity(r, name) {
  const st = String(r.mine_status || '').toLowerCase();
  const com = String(r.main_commodity || 'mineral').toLowerCase();
  let noun;
  if (/mine$/.test(st)) noun = `${st.replace(/ mine$/, '')} ${com} mine`;
  else if (/workings/.test(st)) noun = `historic ${com} workings`;
  else noun = `${com} occurrence`;
  const where = r.locality ? `, ${r.locality}` : '';
  return `${name} is ${article(noun)} ${noun} in Queensland, Australia${where}.`;
}

function closureSentence(clos) {
  if (clos.underground_closure_year) {
    const bits = [`Underground mining ended in ${clos.underground_closure_year}`];
    if (clos.open_cut_closure_year) bits.push(`open-cut mining in ${clos.open_cut_closure_year}`);
    if (clos.tailings_re_treatment_end) bits.push(`tailings retreatment in ${clos.tailings_re_treatment_end}`);
    return `${bits.join(', ')}.`;
  }
  const y = clos.closure_year || clos.historical_closure_year || clos.abandonment_year;
  return y ? `Mining ended in ${y}.` : '';
}

const joinAnd = (arr) => (arr.length > 1 ? `${arr.slice(0, -1).join(', ')} and ${arr[arr.length - 1]}` : arr[0] || '');

function splitList(s) {
  return uniq(String(s || '').split(/\s*(?:,|;|\band\b|\/)\s*/).map((x) => x.replace(/^\W+|\W+$/g, '')).filter((x) => x && x.length < 40)).map((x) => x.charAt(0).toUpperCase() + x.slice(1));
}

function regionFrom(wiki) {
  const sd = wiki?.shortdesc || '';
  const m = sd.match(/\b(?:in|to)\s+(?:the\s+)?([^,]+(?:,\s*[^,]+)*)$/i);
  const loc = wiki?.infobox?.location || '';
  const parts = (m ? m[1] : loc).split(',').map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 2) return { state: parts[parts.length - 2].replace(/^.*\b(?:in|to|of)\s+/i, ''), country: parts[parts.length - 1] };
  if (parts.length === 1) {
    if (/^(Queensland|New South Wales|Victoria|Western Australia|South Australia|Tasmania|Northern Territory)$/i.test(parts[0])) return { state: parts[0], country: 'Australia' };
    return { state: null, country: parts[0] };
  }
  return { state: null, country: null };
}

function gsqLine(r) {
  const bits = [];
  if (r.mine_status) bits.push(r.mine_status.toLowerCase());
  const main = r.main_commodity ? r.main_commodity.toLowerCase() : null;
  if (r.deposit_size && main) bits.push(`${r.deposit_size} ${main} deposit${r.size_range ? ` (${r.size_range.replace(/tonnes?/, 't')} contained ${main})` : ''}`);
  else if (main) bits.push(`${main} occurrence`);
  if (r.workings) bits.push(`workings ${r.workings}`);
  return `GSQ site ${r.site_no}: ${bits.join(', ')}${r.updated ? ` (register entry updated ${r.updated})` : ''}`;
}

function buildProductionFromWiki(wiki) {
  const out = [];
  const ib = wiki?.infobox || {};
  const amount = ib.amount || ib.production;
  if (amount) out.push({ label: ib.financial_year ? `Production, ${ib.financial_year}` : 'Production', value: amount, source: 'Wikipedia infobox' });
  for (const s of (wiki?.production_sentences || []).slice(0, amount ? 2 : 3)) out.push({ label: 'Stated figure', value: s, source: 'Wikipedia' });
  return out;
}

/** Profile for a live-resolved mine. Returns null when nothing matched. */
export function buildLiveProfile(res, asOf = new Date().toISOString()) {
  const gsq = Array.isArray(res.gsq) ? res.gsq : [];
  const wiki = res.wiki || null;
  if (!gsq.length && !wiki) return null;
  const primary = gsq[0] || null;
  const ib = wiki?.infobox || {};
  const partial = !!wiki?.partial;
  const region = wiki && !partial ? regionFrom(wiki) : { state: null, country: null };
  const inQld = !!primary;
  const state = inQld ? 'Queensland' : (region.state || (partial && /Queensland/i.test(wiki?.shortdesc || '') ? 'Queensland' : null));
  const country = inQld ? 'Australia' : (region.country || (/Australia/i.test(wiki?.shortdesc || '') ? 'Australia' : null));
  const lat = primary?.lat ?? wiki?.coord?.lat ?? null;
  const lon = primary?.lon ?? wiki?.coord?.lon ?? null;
  const name = partial && primary ? primary.name : (wiki && !partial ? wiki.title : (primary?.name || wiki?.title));

  const commodities = primary?.commodities?.length
    ? primary.commodities.map((c) => ({ name: c.name, size: c.size }))
    : splitList(ib.products).map((n) => ({ name: n, size: null }));
  const operator = ib.operator || ib.company || null;
  const owner = ib.owner || null;
  const opened = ib.date_opened || ib.opened || ib.date_discovered || null;
  const closed = ib.date_closed || ib.closed || null;
  const activeYears = ib.active_years || null;

  let status = null;
  if (primary?.mine_status) status = `${primary.mine_status} (GSQ register${primary.updated ? `, updated ${primary.updated}` : ''})`;
  if (!status && closed) status = `Closed ${closed}`;
  if (!status && activeYears && /present/i.test(activeYears)) status = 'Operating';

  const production = buildProductionFromWiki(wiki);
  const history = (wiki?.history_sentences || []).slice(0, 3);
  const geology = (wiki?.geology_sentences || []).slice(0, 2);

  const sources = [];
  for (const r of gsq.slice(0, 1)) sources.push({ name: 'Geological Survey of Queensland, mineral occurrence register', detail: `Site ${r.site_no}, ${r.name}`, url: r.url });
  if (wiki) sources.push({ name: 'Wikipedia', detail: wiki.title, url: wiki.url });
  if (wiki?.wikidata) sources.push({ name: 'Wikidata', detail: wiki.wikidata, url: WIKIDATA_URL(wiki.wikidata) });
  if (gsq.length) sources.push({ name: 'GSQ mineral occurrence data (dataset description)', detail: 'Queensland mineral occurrence and geological observation data', url: GSQ_REGISTER_URL });

  // ---- summary prose
  const inQldBox = lat != null && lat < -9 && lat > -29.3 && lon > 138 && lon < 154;
  const outside = !primary && (lat != null ? !inQldBox : !!(state && state !== 'Queensland'));
  const parts = [];
  const intro = wiki && !partial ? introSentences(wiki.intro) : '';
  if (intro) parts.push(intro);
  else if (primary) parts.push(gsqIdentity(primary, name));
  else if (partial && history[0]) parts.push(history[0]);
  else if (wiki?.shortdesc) parts.push(`${wiki.title} is ${article(wiki.shortdesc)} ${lcFirst(wiki.shortdesc)}.`);
  if (commodities.length) parts.push(`Commodities${primary ? ' (GSQ size class)' : ''}: ${commodities.slice(0, 6).map((c) => c.name.toLowerCase() + (c.size && primary ? ` (${c.size})` : '')).join(', ')}.`);
  if (owner || operator) parts.push(`${operator ? `Operator: ${operator}. ` : ''}${owner ? `Owner: ${owner}.` : ''}`.trim());
  const life = [];
  if (ib.date_discovered) life.push(`discovered ${ib.date_discovered}`);
  if (ib.date_opened || ib.opened) life.push(`opened ${ib.date_opened || ib.opened}`);
  if (closed) life.push(`closed ${closed}`);
  if (life.length) parts.push(`${life.join(', ').replace(/^./, (c) => c.toUpperCase())}${activeYears ? ` (active ${activeYears})` : ''}.`);
  const recent = production.find((x) => x.source === 'Wikipedia infobox' || /\b(19[89]\d|20\d\d)\b/.test(x.value)) || (partial ? production[0] : null);
  if (recent && !(intro && intro.includes(recent.value.slice(0, 40)))) parts.push(sentence(recent.label === 'Stated figure' ? recent.value : `${recent.label}: ${recent.value}`));
  if (primary) parts.push(sentence(gsqLine(primary)));
  if (partial && primary && history[0] && !parts.includes(history[0])) parts.push(history[0]);
  const extraNotes = [];
  if (outside) extraNotes.push('This site is outside Queensland, so the Geological Survey of Queensland register does not cover it. Details are from public references.');
  else if (!primary && !res.gsqUnreachable && state === 'Queensland') extraNotes.push('It is not listed under this name in the GSQ mineral occurrence register.');
  else if (primary && !wiki) parts.push('No public reference article exists for this site, so the details come from the GSQ register.');
  if (res.sameNameElsewhere?.length) extraNotes.push(`Queensland also has a site called ${res.sameNameElsewhere[0].name} (GSQ site ${res.sameNameElsewhere[0].site_no}).`);

  const profile = {
    name,
    coverage: primary && wiki ? 'gsq_and_public' : (primary ? 'gsq_register' : 'public_reference'),
    in_gsq_dataset: !!primary,
    outside_gsq_dataset: !!outside,
    label: primary && wiki ? 'GSQ register and public sources' : (primary ? 'GSQ register record' : (outside ? 'Public sources, outside GSQ dataset' : 'Public sources')),
    location: {
      description: primary?.locality || ib.location || (wiki?.shortdesc || null),
      state, country, lat, lon, map_url: mapUrl(lat, lon)
    },
    commodities,
    status, operator, owner,
    opened: opened || null, closed: closed || null, active_years: activeYears,
    deposit_size: primary?.deposit_size ? `${primary.deposit_size}${primary.size_range ? ` (${primary.size_range})` : ''}` : null,
    workings: primary?.workings || null,
    production, history, geology,
    gsq_records: gsq.slice(0, 1),
    other_gsq_records: gsq.slice(1, 7).map((r) => ({ site_no: r.site_no, name: r.name, status: r.mine_status, commodity: r.main_commodity, locality: r.locality })),
    same_name_elsewhere: (res.sameNameElsewhere || []).slice(0, 3).map((r) => ({ site_no: r.site_no, name: r.name, status: r.mine_status, commodity: r.main_commodity, locality: r.locality })),
    alternatives: res.alternatives || [],
    sources, notes: [...(res.notes || []), ...extraNotes],
    as_of: asOf
  };
  return { profile, summary: parts.filter(Boolean).join(' ') };
}

/** Profile for a curated Queensland dossier (Mount Morgan, Tyrconnel, Charters Towers ...). */
const CURATED_COORDS = {
  'Charters Towers Goldfield': [-20.0765, 146.2612],
  'Charters Towers Goldfield (Brilliant Lode)': [-20.0765, 146.2612],
  'Gympie Goldfield': [-26.19, 152.665],
  'Palmer River Goldfield': [-15.9167, 144.3167],
  'Ravenswood Goldfield': [-20.1, 146.89],
  'Hodgkinson Goldfield': [-16.94, 145.01]
};
const CURATED_SOURCES = {
  'Mount Morgan Mine': [{ name: 'Queensland Heritage Register, Mount Morgan Mine (600752)', url: 'https://apps.des.qld.gov.au/heritage-register/detail/?id=600752' }, { name: 'Wikipedia, Mount Morgan Mine', url: 'https://en.wikipedia.org/wiki/Mount_Morgan_Mine' }],
  'Tyrconnel Mine (Hodgkinson Reef)': [{ name: 'Queensland Heritage Register (600687)', url: 'https://apps.des.qld.gov.au/heritage-register/detail/?id=600687' }],
  'Charters Towers Goldfield': [{ name: 'Wikipedia, Charters Towers', url: 'https://en.wikipedia.org/wiki/Charters_Towers' }],
  'Gympie Goldfield': [{ name: 'Wikipedia, Gympie', url: 'https://en.wikipedia.org/wiki/Gympie' }],
  'Palmer River Goldfield': [{ name: 'Wikipedia, Palmer River Gold Rush', url: 'https://en.wikipedia.org/wiki/Palmer_River_Gold_Rush' }],
  'Ravenswood Goldfield': [{ name: 'Wikipedia, Ravenswood, Queensland', url: 'https://en.wikipedia.org/wiki/Ravenswood,_Queensland' }]
};

export function buildCuratedProfile(base, gsqRecs = [], asOf = new Date().toISOString()) {
  const g = gsqRecs[0] || null;
  const coords = g ? [g.lat, g.lon] : CURATED_COORDS[base.site] || (CURATED_COORDS[String(base.site).replace(/ \(.*\)$/, '')] || [null, null]);
  const prod = base.production || {};
  const disc = base.discovery || {};
  const clos = base.closure_timeline || {};
  const geo = base.geology || {};
  const production = [];
  const tonnes = prod.gold_tonnes ?? prod.historical_gold_tonnes;
  const oz = prod.gold_oz ?? prod.historical_gold_oz;
  if (tonnes != null) production.push({ label: `Gold${prod.span_years ? `, ${prod.span_years}` : ''}`, value: `${fmt(tonnes)} t${oz ? ` (${fmt(oz)} oz)` : ''}`, source: 'GSQ and Queensland Government historical records' });
  if (prod.copper_tonnes) production.push({ label: 'Copper', value: `${fmt(prod.copper_tonnes)} t`, source: 'Queensland Government historical records' });
  if (prod.ore_processed_tonnes) production.push({ label: 'Ore processed', value: `${fmt(prod.ore_processed_tonnes)} t`, source: 'Queensland Government historical records' });
  if (prod.modern_annual_production_oz) production.push({ label: 'Current output', value: `about ${fmt(prod.modern_annual_production_oz)} oz of gold per year`, source: 'Operator reports' });
  const rec = prod.discrepancy_reconciliation;
  if (rec) production.push({ label: 'Reconciliation', value: `${fmt(rec.survey_dated_rows_tonnes)} t (survey rows) and ${fmt(rec.queensland_gov_primary_tonnes)} t (Queensland Government baseline) differ by ${fmt(rec.survey_dated_rows_tonnes - rec.queensland_gov_primary_tonnes)} t. ${fmt(rec.tailings_dump_retreatment_1983_1990_tonnes)} t was recovered from dump and tailings retreatment (1983 to 1990), which accounts for the gap.`, source: 'GSQ, Queensland Government' });
  if (prod.shaft_breakdown?.variance_explanation) production.push({ label: 'Scope of figures', value: prod.shaft_breakdown.variance_explanation, source: 'GSQ' });
  if (prod.estimated_unrecorded_oz) production.push({ label: 'Unrecorded exports', value: `about ${fmt(prod.estimated_unrecorded_oz)} oz`, source: 'Historical estimates' });

  const history = [];
  if (disc.year) history.push(`Discovered in ${disc.year}${disc.discoverers?.length ? ` by ${disc.discoverers.join(', ')}` : ''}.`);
  if (disc.historical_prominence) history.push(sentence(disc.historical_prominence));
  if (disc.historical_impact) history.push(sentence(disc.historical_impact));
  if (disc.rush_demographics) history.push(sentence(disc.rush_demographics));
  if (disc.metallurgical_milestone) history.push(sentence(disc.metallurgical_milestone));
  if (disc.historical_owners?.length) history.push(`Owners and operators: ${disc.historical_owners.join('; ')}.`);
  if (disc.operators?.length) history.push(`Operators: ${disc.operators.join('; ')}.`);
  if (clos.closures) history.push(sentence(clos.closures));
  const closeYear = clos.closure_year || clos.historical_closure_year || clos.underground_closure_year;
  const closeLine = closureSentence(clos);
  if (closeLine) history.push(closeLine);
  if (clos.primary_causes) history.push(`Reasons: ${clos.primary_causes.charAt(0).toLowerCase()}${sentence(clos.primary_causes).slice(1)}`);
  if (clos.modern_status) history.push(sentence(clos.modern_status));
  if (prod.active_status) history.push(`Status: ${prod.active_status}.`);

  const geology = [];
  if (geo.deposit_type) geology.push(`Deposit type: ${geo.deposit_type}.`);
  if (geo.host_stratigraphy) geology.push(`Host rocks: ${geo.host_stratigraphy}.`);
  if (geo.mineralization || geo.mineralization_control || geo.ore_characteristics) geology.push(sentence(geo.mineralization || geo.mineralization_control || geo.ore_characteristics));
  if (geo.remaining_resource_potential) geology.push(`Remaining potential: ${geo.remaining_resource_potential}`);
  if (geo.critical_mineral_association) geology.push(sentence(geo.critical_mineral_association));

  const sources = [];
  if (g) sources.push({ name: 'Geological Survey of Queensland, mineral occurrence register', detail: `Site ${g.site_no}, ${g.name}`, url: g.url });
  for (const s of CURATED_SOURCES[base.site] || []) sources.push({ name: s.name, url: s.url });
  sources.push({ name: 'Geological Survey of Queensland (GSQ)', detail: base.provenance?.authority, url: base.provenance?.source_url || GSQ_REGISTER_URL });

  const lines = [];
  lines.push(g ? gsqIdentity(g, base.site) : `${base.site} is ${/goldfield/i.test(base.site) ? 'a goldfield' : 'a mine'} in ${base.state}, ${base.country}.`);
  if (disc.year) lines.push(`It was discovered in ${disc.year}${disc.discoverers?.length ? ` by ${joinAnd(disc.discoverers.slice(0, 6))}` : ''}.`);
  if (tonnes != null) lines.push(`Recorded production is ${fmt(tonnes)} t of gold${oz ? ` (about ${fmt(oz)} oz)` : ''}${prod.span_years ? ` between ${prod.span_years.replace('-', ' and ')}` : ''}${prod.copper_tonnes ? ` and ${fmt(prod.copper_tonnes)} t of copper` : ''}.`);
  const closeSentence = closureSentence(clos);
  if (closeSentence) lines.push(closeSentence);
  if (clos.primary_causes) lines.push(`Reasons: ${clos.primary_causes.charAt(0).toLowerCase()}${sentence(clos.primary_causes).slice(1)}`);
  if (clos.modern_status) lines.push(sentence(clos.modern_status));
  if (geo.deposit_type) lines.push(`Deposit type: ${geo.deposit_type}${geo.host_stratigraphy ? `, hosted in ${geo.host_stratigraphy}` : ''}.`);
  if (g) lines.push(sentence(gsqLine(g)));

  return {
    profile: {
      name: base.site,
      coverage: 'curated_gsq',
      in_gsq_dataset: true,
      label: 'Verified against GSQ and Queensland Government records',
      location: { description: g?.locality || base.goldfield || null, state: base.state, country: base.country, lat: coords[0], lon: coords[1], map_url: mapUrl(coords[0], coords[1]) },
      commodities: /Morgan/.test(base.site) ? [{ name: 'Gold' }, { name: 'Copper' }] : [{ name: 'Gold' }],
      status: g?.mine_status ? `${g.mine_status} (GSQ register${g.updated ? `, updated ${g.updated}` : ''})` : (clos.modern_status ? 'Operating' : (closeYear ? `Closed ${closeYear}` : null)),
      opened: disc.year || null, closed: clos.open_cut_closure_year || closeYear || null, active_years: prod.span_years || null,
      operator: base.__owner || null, owner: base.__owner || null,
      deposit_size: g?.deposit_size ? `${g.deposit_size}${g.size_range ? ` (${g.size_range})` : ''}` : null,
      workings: g?.workings || null,
      production, history, geology,
      gsq_records: g ? [g] : [], other_gsq_records: [], same_name_elsewhere: [], alternatives: [],
      sources, notes: [], as_of: asOf
    },
    summary: lines.filter(Boolean).join(' ')
  };
}

export function buildNoMatch(res) {
  const q = res.query || '';
  const isId = !!res.siteNo;
  const summary = isId
    ? `No record exists for GSQ site ${res.siteNo} in the Geological Survey of Queensland mineral occurrence register. Check the number, or search by mine name.`
    : `No mine, goldfield or GSQ site matching "${q}" was found in the Geological Survey of Queensland register, Wikipedia or Wikidata.${res.suggestion ? ` Did you mean "${res.suggestion}"?` : ''} Try the mine name with its town or state, or a GSQ site number.`;
  return {
    summary,
    profile: {
      name: q || 'No match', coverage: 'none', in_gsq_dataset: false, label: 'No record found',
      location: {}, commodities: [], production: [], history: [], geology: [], gsq_records: [], other_gsq_records: [], same_name_elsewhere: [],
      alternatives: res.alternatives || [], suggestion: res.suggestion || null,
      sources: [{ name: 'Geological Survey of Queensland, mineral occurrence register', detail: 'Searched', url: GSQ_REGISTER_URL }, { name: 'Wikipedia', detail: 'Searched', url: 'https://en.wikipedia.org/' }],
      notes: res.notes || [], as_of: new Date().toISOString()
    }
  };
}

export { distanceKm };
