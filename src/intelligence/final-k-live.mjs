/**
 * Live public-source mine lookup for Gold Rush.
 *  - Geological Survey of Queensland (GSQ) mineral occurrence register (ArcGIS, keyless)
 *  - Wikipedia (infobox, intro, stated production figures, coordinates) with Wikidata link
 * Every figure returned carries the source it came from. Nothing is inferred.
 */

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app; mining intelligence)', Accept: 'application/json' };
const GSQ_BASE = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/MiningResources/MapServer/';
const GSQ_LAYERS = [14, 15, 16, 17];
const GSQ_FIELDS = 'site_no,occur_name,site_locality,latitude,longitude,mine_status,explore_status,deposit_size,main_commodity,all_commodities,main_occur_size,main_occur_size_def,work_extent,date_current';
const WIKI_API = 'https://en.wikipedia.org/w/api.php?format=json&formatversion=2&';
const CACHE_TTL_MS = 15 * 60 * 1000;
const cache = new Map();

const ELEMENTS = {
  Au: 'Gold', Ag: 'Silver', Cu: 'Copper', Pb: 'Lead', Zn: 'Zinc', Sn: 'Tin', W: 'Tungsten', Mo: 'Molybdenum', Sb: 'Antimony',
  As: 'Arsenic', Fe: 'Iron', Mn: 'Manganese', Ni: 'Nickel', Co: 'Cobalt', Bi: 'Bismuth', Cd: 'Cadmium', U: 'Uranium', Pt: 'Platinum',
  Pd: 'Palladium', Hg: 'Mercury', Cr: 'Chromium', Ti: 'Titanium', V: 'Vanadium', Al: 'Aluminium', Mg: 'Magnesium', Li: 'Lithium',
  Te: 'Tellurium', Se: 'Selenium', Re: 'Rhenium', Sc: 'Scandium', Ga: 'Gallium', Ge: 'Germanium', In: 'Indium', Ta: 'Tantalum', Nb: 'Niobium',
  Py: 'Pyrite', S: 'Sulphur', REE: 'Rare earths', P: 'Phosphate', Ba: 'Barite', F: 'Fluorite', Gr: 'Graphite', Mica: 'Mica', Coal: 'Coal',
  Dia: 'Diamond', Sap: 'Sapphire', Opal: 'Opal', Gem: 'Gemstones', Ph: 'Phosphate', Mgs: 'Magnesite', Si: 'Silica', Kao: 'Kaolin'
};
const SIZE_WORDS = { g: 'giant', l: 'large', m: 'medium', s: 'small', vs: 'very small', unk: 'size unknown' };
const STOP = new Set(['mine', 'mines', 'mining', 'gold', 'goldfield', 'goldfields', 'gold field', 'deposit', 'project', 'queensland', 'qld', 'australia', 'site', 'the', 'of', 'and', 'what', 'is', 'tell', 'me', 'about', 'history', 'info', 'information', 'on', 'for', 'a', 'in', 'open', 'pit', 'underground', 'district', 'historical', 'records', 'record', 'copper', 'silver', 'lead', 'zinc', 'tin', 'coal']);

function cacheGet(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_TTL_MS) return hit.p;
  if (hit) cache.delete(key);
  return null;
}
function cacheSet(key, p) {
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  cache.set(key, { t: Date.now(), p });
}

async function getJson(url, ms = 4500) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** Strip filler words and expand abbreviations to the name that survey registers use. */
export function normaliseMineQuery(raw = '') {
  let s = String(raw || '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  s = s.replace(/\bsite\s*(?:no\.?|number|id)?\s*[:#]?\s*(\d{3,7})\b/i, '$1');
  s = s.replace(/\b(?:mt\.?)(?=\s)/gi, 'Mount').replace(/\b(?:st\.?)(?=\s)/gi, 'Saint');
  const idMatch = s.match(/^(?:gsq\s*)?#?(\d{3,7})$/i);
  const words = s.replace(/[?!.,"]/g, ' ').split(/\s+/).filter(Boolean);
  const core = words.filter((w) => !STOP.has(w.toLowerCase()));
  const name = (core.length ? core : words).join(' ').trim();
  return { raw: s, siteNo: idMatch ? Number(idMatch[1]) : null, name, tokens: name.toLowerCase().split(/\s+/).filter((t) => t.length >= 3) };
}

function esc(v) { return String(v).replace(/'/g, "''"); }

function decodeCommodities(all) {
  return String(all || '').split(';').map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = x.match(/^([A-Za-z]+)\(([a-z]+)\)$/);
    if (!m) return { code: x, name: ELEMENTS[x] || x, size: null };
    return { code: m[1], name: ELEMENTS[m[1]] || m[1], size: SIZE_WORDS[m[2]] || m[2] };
  });
}

function titleCase(s) { return String(s || '').toLowerCase().replace(/(^|[\s(\-/])([a-z])/g, (m, a, b) => a + b.toUpperCase()); }

const DIRS = new Set(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw', 'nne', 'nnw', 'ene', 'ese', 'sse', 'ssw', 'wnw', 'wsw']);
const SMALL = new Set(['of', 'on', 'and', 'in', 'from', 'at', 'by', 'near', 'between', 'to', 'the']);
function formatLocality(raw) {
  return String(raw).replace(/\.$/, '').toLowerCase()
    .replace(/(\d)\s*km\b/g, '$1 km')
    .split(/(\s+)/).map((w, i, arr) => {
      if (!w.trim()) return w;
      const bare = w.replace(/[,.]/g, '');
      if (DIRS.has(bare) && /^\s*(of|from)\b/.test(String(arr[i + 2] || ''))) return w.toUpperCase();
      if (SMALL.has(bare) || /^\d/.test(bare) || bare === 'km') return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join('');
}

function gsqRecord(a) {
  const comm = decodeCommodities(a.all_commodities);
  const mainName = ELEMENTS[a.main_commodity] || titleCase(a.main_commodity || '') || null;
  return {
    site_no: a.site_no,
    name: titleCase(a.occur_name),
    locality: a.site_locality ? formatLocality(a.site_locality) : null,
    lat: a.latitude, lon: a.longitude,
    mine_status: a.mine_status ? titleCase(a.mine_status) : null,
    explore_status: a.explore_status ? titleCase(a.explore_status) : null,
    deposit_size: a.deposit_size ? String(a.deposit_size).toLowerCase() : null,
    main_commodity: mainName,
    commodities: comm,
    size_range: a.main_occur_size_def ? String(a.main_occur_size_def).toLowerCase().replace(/\s*-\s*/, '\u2013') : null,
    workings: a.work_extent ? String(a.work_extent).replace(/\.$/, '').toLowerCase().replace(/(\d)\s*m\b/g, '$1 m').replace(/^~/, 'about ').replace(/\s+/g, ' ') : null,
    updated: a.date_current ? new Date(a.date_current).getUTCFullYear() : null,
    url: `${GSQ_BASE}${a._layer}/query?where=${encodeURIComponent(`site_no=${a.site_no}`)}&outFields=*&returnGeometry=true&outSR=4326&f=json`
  };
}

const SIZE_RANK = { giant: 5, large: 4, medium: 3, small: 2, 'very small': 1 };
function rankGsq(rec, tokens) {
  const nm = rec.name.toLowerCase();
  let s = (SIZE_RANK[rec.deposit_size] || 0) * 4;
  if (tokens.length && nm === tokens.join(' ')) s += 10;
  else if (tokens.length && tokens.every((t) => nm.split(/[\s,()]+/).includes(t))) s += 4;
  if (/mine/i.test(rec.mine_status || '')) s += 3;
  if (/operating/i.test(rec.mine_status || '')) s += 2;
  if (/quarry|rock|sand|gravel|limestone|clay|aggregate|road/i.test(rec.main_commodity || '')) s -= 15;
  return s;
}

export async function gsqQuery(where, n = 10) {
  let failed = 0;
  const results = await Promise.all(GSQ_LAYERS.map(async (layer) => {
    const u = `${GSQ_BASE}${layer}/query?where=${encodeURIComponent(where)}&outFields=${GSQ_FIELDS}&resultRecordCount=${n}&returnGeometry=false&f=json`;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const j = await getJson(u, 3500);
        if (j.error) throw new Error('gsq');
        return (j.features || []).map((f) => ({ ...f.attributes, _layer: layer }));
      } catch { /* retry once */ }
    }
    failed += 1;
    return [];
  }));
  const seen = new Set();
  const out = [];
  for (const a of results.flat()) {
    if (!a || seen.has(a.site_no)) continue;
    seen.add(a.site_no);
    out.push(gsqRecord(a));
  }
  if (failed) out.unreachable = failed;
  return out;
}

async function gsqByName(name, tokens) {
  const clean = name.replace(/[^A-Za-z0-9 '\-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length < 3) return [];
  const recs = await gsqQuery(`UPPER(occur_name) LIKE '%${esc(clean.toUpperCase())}%'`, 12);
  return recs.sort((a, b) => rankGsq(b, tokens) - rankGsq(a, tokens));
}

/* ---------- Wikipedia ---------- */

function cleanWiki(input) {
  let s = String(input || '');
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, ', ').replace(/<\/?[a-z][^>]*>/gi, '');
  for (let i = 0; i < 6 && /\{\{/.test(s); i += 1) {
    s = s.replace(/\{\{([^{}]*)\}\}/g, (m, body) => {
      const parts = body.split('|').map((p) => p.trim());
      const name = (parts.shift() || '').toLowerCase().replace(/[_\s]+/g, ' ');
      const pos = parts.filter((p) => !/^[a-z_ ]+=/i.test(p));
      if (/^(convert|cvt)$/.test(name)) return pos.slice(0, 2).join(' ');
      if (/^(start date|end date|start date and age|end date and age|start-date|end-date|dts|date)/.test(name)) return pos.filter((p) => /^\d{1,4}$/.test(p))[0] || pos[0] || '';
      if (/^(nowrap|nobr|small|plainlist|flatlist|ubl|unbulleted list|hlist|ill|lang)$/.test(name)) return pos.join(', ');
      if (/^(usd|us\$|aud|a\$|au\$|cad|zar|us dollar)/.test(name)) return `${/^(aud|a\$|au\$)/.test(name) ? 'A$' : 'US$'}${pos.join(' ')}`;
      if (/^(url|official website)$/.test(name)) return pos[0] || '';
      if (/^(plainlist|bulleted list)$/.test(name)) return pos.join(', ');
      return '';
    });
  }
  s = s.replace(/\[\[(?:File|Image|Category):[^\]]*\]\]/gi, '');
  s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1');
  s = s.replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, '$1').replace(/\[https?:\/\/\S+\]/g, '');
  s = s.replace(/'{2,}/g, '').replace(/&nbsp;/g, ' ').replace(/&ndash;/g, '\u2013').replace(/&amp;/g, '&');
  s = s.replace(/^\s*[*#]+\s*/gm, '').replace(/\s*\n\s*/g, ', ').replace(/,\s*,/g, ',').replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '');
  return s;
}

function parseInfobox(wikitext) {
  const start = wikitext.search(/\{\{\s*Infobox\s+(?:mine|mining|quarry|mineral)/i);
  if (start < 0) return {};
  let depth = 0; let end = -1;
  for (let i = start; i < wikitext.length - 1; i += 1) {
    const two = wikitext.slice(i, i + 2);
    if (two === '{{') { depth += 1; i += 1; } else if (two === '}}') { depth -= 1; i += 1; if (depth === 0) { end = i + 1; break; } }
  }
  const block = wikitext.slice(start, end > 0 ? end - 2 : start + 4000);
  const out = {};
  // Split on top-level pipes at line starts
  const lines = block.split(/\n\s*\|/).slice(1);
  for (const ln of lines) {
    const eq = ln.indexOf('=');
    if (eq < 0) continue;
    const key = ln.slice(0, eq).trim().toLowerCase();
    const val = cleanWiki(ln.slice(eq + 1)).replace(/\s+,/g, ',');
    if (val && !/^(yes|no)$/i.test(val)) out[key] = val;
  }
  return out;
}

const MINING_RE = /\b(mine|mines|mining|goldfield|gold field|gold fields|deposit|quarry|open[- ]pit|colliery|mineral|lode|reef|ore|orebody)\b/i;
const NON_MINE_RE = /\b(city|town|suburb|locality|village|river|dam|company|corporation|politician|footballer|person|album|film|band|school|species|disambiguation|topics referred|roller coaster|theme park|amusement|video game|novel|song|ride)\b/i;

const PLACE_WORDS = new Set(['nevada', 'victoria', 'vic', 'nsw', 'wa', 'nt', 'sa', 'tasmania', 'western', 'australia', 'australian', 'new', 'south', 'wales', 'usa', 'us', 'america', 'canada', 'ontario', 'yukon', 'alaska', 'california', 'africa', 'india', 'chile', 'peru', 'utah', 'arizona', 'montana', 'idaho', 'colorado', 'wyoming', 'zealand', 'papua', 'guinea', 'ghana', 'mali', 'brazil', 'mexico', 'indonesia']);
const GENERIC_TITLE = new Set(['mine', 'mines', 'mining', 'gold', 'goldfield', 'goldfields', 'field', 'fields', 'pit', 'super', 'open', 'project', 'reef', 'lode', 'district', 'deposit', 'trend', 'the', 'of', 'and', 'copper', 'silver', 'lead', 'zinc', 'coal', 'tin', 'company', 'limited', 'ltd', 'operations']);

const PLACE_ALIAS = { vic: 'victoria', nsw: 'new south wales', wa: 'western australia', nt: 'northern territory', sa: 'south australia', usa: 'united states', us: 'united states', america: 'united states', western: 'western australia' };

function scoreCandidate(page, tokens) {
  const title = String(page.title || '');
  const t = title.toLowerCase();
  const sd = String(page.pageprops?.['wikibase-shortdesc'] || '');
  const extract = String(page.extract || '');
  const intro = extract.toLowerCase();
  if (page.pageprops && 'disambiguation' in page.pageprops) return -99;
  const core = tokens.filter((x) => !PLACE_WORDS.has(x));
  const need = core.length ? core : tokens;
  const inTitle = need.filter((x) => t.includes(x)).length;
  const inIntro = need.filter((x) => intro.includes(x)).length;
  if (need.length && inTitle === 0 && inIntro < need.length) return -50;
  if (need.length && inTitle < need.length && inIntro < need.length) return -50;
  let s = inTitle * 3 + (inIntro - inTitle);
  if (need.length && inTitle === 0) s -= 6;
  const hints = tokens.filter((x) => PLACE_WORDS.has(x)).map((x) => PLACE_ALIAS[x] || x);
  const where = `${sd} ${intro}`.toLowerCase();
  if (hints.length) s += hints.some((h) => where.includes(h)) ? 4 : -6;
  else if (/australia/.test(where)) s += 4;
  if (MINING_RE.test(sd)) s += 7;
  else if (MINING_RE.test(extract.slice(0, 300))) s += 3;
  else s -= 4;
  if (/\b(mine|mines|mining|goldfields?|super pit|pit|project|reef|lode|deposit|colliery|district|trend)\b/i.test(title)) s += 3;
  if (NON_MINE_RE.test(sd) && !MINING_RE.test(sd)) s -= 8;
  if (/roller coaster|theme park|amusement|video game|novel|song|film/i.test(sd)) s -= 20;
  if (/\b(fire|disaster|accident|explosion|railway|station|school|tram|trams|bank|list of|battle|state park|singles|album)\b/i.test(title)) s -= 8;
  const extra = t.split(/[^a-z0-9]+/).filter((w) => w && !need.includes(w) && !GENERIC_TITLE.has(w) && !PLACE_WORDS.has(w));
  s -= extra.length * 2.5;
  s -= title.length * 0.03;
  return s;
}

async function wikiSearch(term, tokens) {
  const u = `${WIKI_API}action=query&generator=search&gsrsearch=${encodeURIComponent(term)}&gsrlimit=8&gsrinfo=suggestion&prop=pageprops|extracts&exintro=1&explaintext=1&exlimit=max&exchars=700&ppprop=wikibase-shortdesc|wikibase_item|disambiguation`;
  const j = await getJson(u, 4500);
  const pages = (j.query?.pages || []).slice().sort((a, b) => (a.index || 0) - (b.index || 0));
  return { pages, suggestion: j.query?.searchinfo?.suggestion || null };
}

/** Run several search phrasings in parallel, merge candidates and pick the best mine page. */
async function wikiFind(terms, tokens) {
  const runs = await Promise.all(terms.map((t) => wikiSearch(t, tokens).catch(() => ({ pages: [], suggestion: null }))));
  const merged = new Map();
  for (const run of runs) {
    for (const p of run.pages) {
      const prev = merged.get(p.title);
      if (!prev || (p.index || 99) < (prev.index || 99)) merged.set(p.title, p);
    }
  }
  const need = tokens.filter((x) => !PLACE_WORDS.has(x));
  const base = need.length ? need : tokens;
  const scored = [...merged.values()].map((p) => {
    let s = scoreCandidate(p, tokens);
    s += Math.max(0, 6 - (p.index || 8)) * 0.7;
    const words = String(p.title).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (base.length && words.every((w) => base.includes(w) || GENERIC_TITLE.has(w) || PLACE_WORDS.has(w))) s += 4;
    return { p, s };
  }).sort((a, b) => b.s - a.s);
  return {
    best: scored[0] && scored[0].s >= 8 ? scored[0].p : null,
    fallback: scored.find((x) => x.s > -50 && base.some((b) => String(x.p.title).toLowerCase().includes(b)))?.p || null,
    others: scored.filter((x) => x.s > -50).slice(0, 4).map((x) => ({ title: x.p.title, description: x.p.pageprops?.['wikibase-shortdesc'] || null, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(x.p.title.replace(/ /g, '_'))}` })),
    suggestion: runs.map((r) => r.suggestion).find(Boolean) || null
  };
}

const PROD_RE = /(\d[\d,.]*)\s*(?:million|billion|thousand)?\s*(?:ounces?|oz\b|tonnes?|tons?|t\b|kt\b|Mt\b|Moz\b|koz\b|kilograms?|kg\b|pounds?|lbs?\b|carats?)/i;
const PROD_WORD = /\b(produc\w*|yield\w*|output|recover\w*|mined|extracted|reserves?|resources?|processed|milled|ounces)\b/i;

function productionSentences(text) {
  const flat = String(text || '').replace(/==+[^=]+==+/g, ' ').replace(/\s+/g, ' ');
  const sents = flat.split(/(?<=[.!?])\s+(?=[A-Z])/);
  const out = [];
  for (const s of sents) {
    if (s.length < 30 || s.length > 420) continue;
    if (PROD_RE.test(s) && PROD_WORD.test(s) && !/\bmetres?\b.*\bdeep\b/i.test(s)) out.push(s.trim());
    if (out.length >= 8) break;
  }
  const strong = (x) => /\b(produc\w*|yield\w*|output|recover\w*|mined|extracted)\b/i.test(x);
  return out.sort((a, b) => Number(strong(b)) - Number(strong(a))).slice(0, 4);
}

function sentencesMatching(text, re, max, skip = []) {
  const flat = String(text || '').replace(/==+[^=]+==+/g, ' ').replace(/\s+/g, ' ');
  const out = [];
  for (const s of flat.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
    if (s.length < 30 || s.length > 420 || skip.includes(s.trim())) continue;
    if (re.test(s)) out.push(s.trim());
    if (out.length >= max) break;
  }
  return out;
}

async function wikiDetails(title) {
  const u = `${WIKI_API}action=query&prop=revisions|extracts|coordinates|pageprops&rvprop=content&rvslots=main&explaintext=1&redirects=1&titles=${encodeURIComponent(title)}`;
  const j = await getJson(u, 5500);
  const p = j.query?.pages?.[0];
  if (!p || p.missing) return null;
  const wikitext = p.revisions?.[0]?.slots?.main?.content || '';
  const text = String(p.extract || '');
  const info = parseInfobox(wikitext);
  const coord = Array.isArray(p.coordinates) ? p.coordinates[0] : null;
  return {
    title: p.title,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`,
    wikidata: p.pageprops?.wikibase_item || null,
    shortdesc: p.pageprops?.['wikibase-shortdesc'] || null,
    intro: text.split(/\n==/)[0].replace(/\s+/g, ' ').trim(),
    infobox: info,
    coord: coord ? { lat: coord.lat, lon: coord.lon } : null,
    production_sentences: productionSentences(text),
    history_sentences: sentencesMatching(text, /\b(discovered|opened|closed|ceased|commenced|began|sold|acquired|flooded|fire|collapsed|reopened|restarted|operat\w+ (?:by|from|until))\b.*\b(1[6-9]\d\d|20\d\d)\b|\b(1[6-9]\d\d|20\d\d)\b.*\b(discovered|opened|closed|ceased|commenced|sold|acquired|flooded|reopened|restarted)\b/i, 4),
    geology_sentences: sentencesMatching(text, /\b(hosted|mineralis\w+|mineraliz\w+|deposit type|orogenic|epithermal|porphyry|volcanogenic|greenstone|lode|stockwork|vein|shear|formation|batholith|sediment-hosted|placer|skarn|iocg)\b/i, 2)
  };
}

/* ---------- Public API ---------- */

/**
 * Resolve an arbitrary mine/goldfield/site-number query against live public sources.
 * Returns { gsq: [...], wiki: {...}|null, matched_name, corrected_from, suggestions } and never throws.
 */
export async function resolveMineLive(rawQuery) {
  const norm = normaliseMineQuery(rawQuery);
  const key = `r:${norm.raw.toLowerCase()}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  const p = (async () => {
    const notes = [];
    let gsq = [];
    let wiki = null;
    let alternatives = [];
    let name = norm.name;
    let tokens = norm.tokens;
    let suggestion = null;

    if (norm.siteNo) {
      gsq = await gsqQuery(`site_no=${norm.siteNo}`, 2).catch(() => []);
      if (!gsq.length) return { query: norm.raw, name, gsq, wiki: null, alternatives, suggestion, notes, siteNo: norm.siteNo };
      name = gsq[0].name;
      tokens = name.toLowerCase().split(/\s+/).filter((t) => t.length >= 3 && !STOP.has(t));
    }

    const find = async (nm, tk) => wikiFind([`${nm} mine`, `${nm} goldfield`], tk);
    let [g, found] = await Promise.all([
      norm.siteNo ? Promise.resolve(gsq) : gsqByName(name, tokens).catch(() => []),
      find(name, tokens).catch(() => ({ best: null, fallback: null, others: [], suggestion: null }))
    ]);
    gsq = g;
    const gsqUnreachable = !!g.unreachable;
    suggestion = found.suggestion;

    // Misspelling: only when neither source knows the typed name, retry with the search engine's correction
    if (!gsq.length && !found.best && suggestion && !norm.siteNo) {
      const corrected = normaliseMineQuery(suggestion.replace(/\bgoldfields?\b/i, ''));
      if (corrected.name && corrected.name.toLowerCase() !== name.toLowerCase() && editDistance(corrected.name.toLowerCase(), name.toLowerCase()) <= 3) {
        const [g2, f2] = await Promise.all([gsqByName(corrected.name, corrected.tokens).catch(() => []), find(corrected.name, corrected.tokens).catch(() => null)]);
        if (g2.length || f2?.best) {
          notes.push(`Showing results for "${corrected.name}" (searched: "${norm.raw}").`);
          gsq = g2; found = f2 || found; name = corrected.name; tokens = corrected.tokens;
        }
      }
    }

    if (found.best) {
      try { wiki = await wikiDetails(found.best.title); } catch { /* ignore */ }
    }
    // Misspelling resolved by Wikipedia: look the corrected mine name up in the GSQ register
    if (wiki && !gsq.length && !norm.siteNo) {
      const wTokens = normaliseMineQuery(wiki.title.replace(/\b(mines?|gold mine|goldfields?|super pit)\b/gi, '')).tokens;
      if (wTokens.length && wTokens.join(' ') !== tokens.join(' ')) {
        const alt = await gsqByName(wTokens.join(' '), wTokens).catch(() => []);
        if (alt.length) { gsq = alt; notes.push(`Matched "${norm.raw}" to "${wiki.title}".`); }
      }
    }
    // A GSQ record that is far from the Wikipedia mine of the same name is a different place
    let sameNameElsewhere = [];
    if (wiki?.coord && gsq.length && gsq[0].lat != null) {
      const km = distanceKm(wiki.coord, { lat: gsq[0].lat, lon: gsq[0].lon });
      if (km > 250) { sameNameElsewhere = gsq; gsq = []; }
    }
    // Place article (town or district) rather than a mine article: keep only the mining-related sentences
    if (wiki && NON_MINE_RE.test(wiki.shortdesc || '') && !MINING_RE.test(wiki.shortdesc || '')) {
      wiki = placeToPartial(wiki, tokens, 1) || null;
    }
    // No dedicated mine article: use mine-related sentences from the place article
    if (!wiki && found.fallback) {
      try {
        const w = await wikiDetails(found.fallback.title);
        if (w) wiki = placeToPartial(w, tokens, gsq.length ? 1 : 2);
      } catch { /* ignore */ }
    }
    alternatives = (found.others || []).filter((o) => !wiki || o.title !== wiki.title).slice(0, 3);
    return { query: norm.raw, name, gsq, wiki, alternatives, sameNameElsewhere, suggestion, notes, siteNo: norm.siteNo, gsqUnreachable };
  })();
  cacheSet(key, p);
  try { return await p; } catch (e) { cache.delete(key); return { query: norm.raw, name: norm.name, gsq: [], wiki: null, alternatives: [], suggestion: null, notes: [], siteNo: norm.siteNo, error: String(e?.message || e) }; }
}

function placeToPartial(w, tokens, minSentences) {
  const need = tokens.filter((x) => !PLACE_WORDS.has(x));
  const re = /\b(mine|mines|mining|mill|gold|ore|underground|open[- ]pit|goldfield|goldfields|reef|reefs|copper|tin|silver)\b/i;
  const pool = [w.intro, ...(w.production_sentences || []), ...(w.history_sentences || [])].join(' ');
  const sents = [...new Set(sentencesMatching(pool, re, 8))].filter((s) => !need.length || need.some((x) => s.toLowerCase().includes(x))).slice(0, 4);
  if (sents.length < minSentences) return null;
  return { ...w, partial: true, infobox: {}, production_sentences: sents.filter((s) => PROD_RE.test(s)).slice(0, 3), history_sentences: sents.slice(0, 3), geology_sentences: [] };
}

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

export function distanceKm(a, b) {
  const R = 6371; const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat); const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export async function gsqRecordsForSite(siteNo) {
  const key = `s:${siteNo}`;
  const c = cacheGet(key);
  if (c) return c;
  const p = gsqQuery(`site_no=${Number(siteNo)}`, 2).catch(() => []);
  cacheSet(key, p);
  return p;
}

/** Resolve a specific Wikipedia article (used for well-known sites outside Queensland). */
export async function resolveKnownTitle(title, label = '') {
  const key = `k:${title}`;
  const c = cacheGet(key);
  if (c) return c;
  const p = (async () => {
    try {
      let w = await wikiDetails(title);
      if (!w) return null;
      if (NON_MINE_RE.test(w.shortdesc || '') && !MINING_RE.test(w.shortdesc || '')) {
        const tk = normaliseMineQuery(label || title).tokens.filter((x) => !PLACE_WORDS.has(x));
        w = placeToPartial(w, tk, 1) || w;
      }
      return { query: label || title, name: w.title, gsq: [], wiki: w, alternatives: [], sameNameElsewhere: [], suggestion: null, notes: [], siteNo: null };
    } catch { return null; }
  })();
  cacheSet(key, p);
  const r = await p;
  if (!r) cache.delete(key);
  return r;
}
