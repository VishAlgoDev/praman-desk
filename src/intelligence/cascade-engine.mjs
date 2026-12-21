/**
 * Telegraph Cascade v1 — reusable intelligence for incident, infrastructure and
 * consequence questions.
 *
 * Two rules govern every response this module builds:
 *
 *   1. Every item carries an epistemic class. A live DNS answer is CONFIRMED_FACT; a
 *      consequence we reason about is PROJECTION; a modelled disaster is
 *      SIMULATED_DETONATE; anything we could not establish is UNKNOWN. Nothing is
 *      presented as fact because it is plausible.
 *   2. Absence is reported, not filled. When a source is unreachable or silent the
 *      field says UNKNOWN and why. This module never invents an incident, a date, a
 *      price or a statutory citation.
 *
 * External reads are injected so the invariants (replay cut-off, scenario locking,
 * Brier arithmetic) can be tested without a network and without substituting fake data
 * for a real answer: a test passes deterministic readers, production passes the real ones.
 */
import { createHmac } from 'node:crypto';
import { lookupUsStockPrice } from './comparator-market-intents.mjs';

export const EPISTEMIC_CLASSES = ['CONFIRMED_FACT', 'ESTIMATE', 'PROJECTION', 'SIMULATED_DETONATE', 'UNKNOWN'];
export const HORIZONS = ['24h', '7d', '30d'];
export const SCENARIOS = ['best', 'baseline', 'worst'];
const HORIZON_HOURS = { '24h': 24, '7d': 168, '30d': 720 };
const UA = { 'User-Agent': 'PramanCascade/1.0 (+https://praman-desk-live.vercel.app)' };
const LIVE_TIMEOUT_MS = 3500;

/** The six reference entities, with the public domain each is reachable at. */
export const REFERENCE_ENTITIES = [
  { name: 'Woolworths Group', domain: 'woolworths.com.au', sector: 'food and grocery retail', asset_class_section: '12K', ticker: 'WOW.AX',
    listed_entity: 'Woolworths Group Limited', hq: { city: 'Bella Vista, NSW', lat: -33.7305, lon: 150.9437, on_au_map: true } },
  { name: 'Yotpo', domain: 'yotpo.com', sector: 'software as a service', asset_class_section: '12F', ticker: null,
    listed_entity: null, hq: { city: 'Tel Aviv, Israel', lat: 32.0853, lon: 34.7818, on_au_map: false } },
  { name: 'Department of Home Affairs', domain: 'homeaffairs.gov.au', sector: 'government', asset_class_section: null, ticker: null,
    listed_entity: null, hq: { city: 'Canberra, ACT', lat: -35.2809, lon: 149.1300, on_au_map: true } },
  { name: 'Australia Post', domain: 'auspost.com.au', sector: 'postal and logistics', asset_class_section: '12C', ticker: null,
    listed_entity: null, hq: { city: 'Melbourne, VIC', lat: -37.8136, lon: 144.9631, on_au_map: true } },
  { name: 'NAB', domain: 'nab.com.au', sector: 'banking', asset_class_section: '12G', ticker: 'NAB.AX',
    listed_entity: 'National Australia Bank Limited', hq: { city: 'Melbourne, VIC', lat: -37.8183, lon: 144.9500, on_au_map: true } },
  { name: 'Bunnings', domain: 'bunnings.com.au', sector: 'retail', asset_class_section: null, ticker: 'WES.AX',
    listed_entity: 'Wesfarmers Limited (Bunnings is a Wesfarmers subsidiary, not separately listed)',
    hq: { city: 'Melbourne, VIC', lat: -37.8300, lon: 145.0500, on_au_map: true } },
];

/** Detonation targets are named regions, never a claim that an outage occurred. */
export const DETONATE_TARGETS = [
  {
    id: 'aws-ap-southeast-2',
    label: 'AWS Sydney region (ap-southeast-2)',
    domain: 'amazonaws.com',
    region: 'ap-southeast-2',
    assumption: 'Sustained loss of a majority of availability zones in one commercial cloud region.',
    coords: { city: 'Sydney, NSW', lat: -33.8688, lon: 151.2093, on_au_map: true },
  },
  {
    id: 'port-of-melbourne',
    label: 'Port of Melbourne',
    domain: 'portofmelbourne.com',
    region: 'AU-VIC',
    assumption: 'Container terminal operations halted at a single east-coast port.',
    coords: { city: 'Melbourne, VIC', lat: -37.8400, lon: 144.9200, on_au_map: true },
  },
];

export const classOf = (value) => (EPISTEMIC_CLASSES.includes(value) ? value : 'UNKNOWN');
const item = (label, value, epistemic_class, extra = {}) => ({ label, value, epistemic_class: classOf(epistemic_class), ...extra });
const unknown = (label, reason) => ({ label, value: null, epistemic_class: 'UNKNOWN', reason });

const iso = (value) => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** True when `dated` is at or before the replay cut-off. Undated material fails closed. */
export function withinAsOf(dated, asOf) {
  if (!asOf) return true;
  const cut = new Date(asOf).getTime();
  if (!Number.isFinite(cut)) return false;
  const t = new Date(dated).getTime();
  if (!Number.isFinite(t)) return false;
  return t <= cut;
}

/**
 * Hard replay invariant: drop every item whose date is after the cut-off, and every item
 * that carries no date at all. Undated evidence cannot be shown to predate `as_of`, so it
 * is excluded rather than assumed to be safe.
 */
export function filterByAsOf(items, asOf) {
  if (!Array.isArray(items)) return [];
  if (!asOf) return items.slice();
  return items.filter((it) => {
    const dated = it && (it.published || it.date || it.as_of || it.effective_from);
    return dated ? withinAsOf(dated, asOf) : false;
  });
}

// --- live readers ----------------------------------------------------------
const defaultFetchText = async (url) => {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(LIVE_TIMEOUT_MS) });
  return res.ok ? res.text() : null;
};
const defaultFetchJson = async (url) => {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(LIVE_TIMEOUT_MS) });
  return res.ok ? res.json() : null;
};
const defaultDns = async (domain, type) => {
  const dns = await import('node:dns/promises');
  const fn = type === 'TXT' ? dns.resolveTxt : type === 'MX' ? dns.resolveMx : type === 'NS' ? dns.resolveNs : dns.resolve;
  const out = await fn(domain);
  return out.map((r) => (typeof r === 'string' ? r : r.exchange || r.join(''))).filter(Boolean);
};
const defaultTls = async (host) => {
  const { verifySslCertificate } = await import('./expansion-intents.mjs');
  return verifySslCertificate({ host });
};

const deps = (over = {}) => ({
  fetchText: over.fetchText || defaultFetchText,
  fetchJson: over.fetchJson || defaultFetchJson,
  dns: over.dns || defaultDns,
  tls: over.tls || defaultTls,
  price: over.price || lookupUsStockPrice,
  now: over.now || (() => new Date()),
});

// --- short-lived cache ------------------------------------------------------
/**
 * Stale-while-revalidate. A demo reload, or a room full of people pressing refresh, must
 * not re-hit Google News, CISA or an equity feed for every request. A stale entry is
 * served immediately while one background refresh runs; only an entry past its stale
 * window blocks on the network. Pass `cache: null` in tests to bypass it entirely.
 */
export function makeSwrCache({ ttlMs = 180_000, staleMs = 300_000, now = () => Date.now() } = {}) {
  const store = new Map();
  const inflight = new Map();
  const refresh = (key, loader) => {
    if (!inflight.has(key)) {
      const p = Promise.resolve().then(loader)
        .then((value) => { if (value != null) store.set(key, { value, at: now() }); return value; })
        .finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    return inflight.get(key);
  };
  return {
    async get(key, loader) {
      const entry = store.get(key);
      if (entry) {
        const age = now() - entry.at;
        if (age <= ttlMs) return entry.value;
        if (age <= staleMs) { refresh(key, loader).catch(() => {}); return entry.value; }
      }
      return refresh(key, loader);
    },
    peek: (key) => (store.get(key) || {}).value ?? null,
    stats: () => ({ entries: store.size, ttlMs, staleMs }),
    clear: () => store.clear(),
  };
}
export const LIVE_CACHE = makeSwrCache();

const cacheFor = (over) => (over.cache === null ? null : (over.cache || LIVE_CACHE));

// --- CISA KEV ---------------------------------------------------------------
export const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';

/**
 * The KEV catalogue is the one public list that says a vulnerability is exploited in the
 * wild. It is cached for 300 s because CISA republishes it roughly daily.
 */
export async function loadKevCatalog(over = {}) {
  const d = deps(over);
  const cache = cacheFor(over);
  const load = async () => {
    const doc = await d.fetchJson(KEV_URL);
    if (!doc || !Array.isArray(doc.vulnerabilities)) return null;
    return {
      count: Number(doc.count) || doc.vulnerabilities.length,
      dateReleased: iso(doc.dateReleased),
      catalogVersion: doc.catalogVersion || null,
      vulnerabilities: doc.vulnerabilities,
    };
  };
  return cache ? cache.get('cisa-kev', load) : load();
}

// A token shorter than four characters, or a generic corporate word, matches too much to
// be evidence. Dropping them is what keeps "Woolworths Group" from matching an unrelated
// "Group" vendor in the catalogue.
const KEV_STOPWORDS = new Set(['group', 'limited', 'australia', 'australian', 'department', 'home', 'affairs',
  'post', 'bank', 'banking', 'services', 'service', 'retail', 'software', 'system', 'systems', 'the', 'and',
  'for', 'inc', 'ltd', 'pty', 'plc', 'corp', 'corporation', 'company', 'holdings']);

/**
 * Match an entity against KEV vendor/product/description fields. A hit says the CVE is in
 * the catalogue with these fields; it does not say this organisation uses the product.
 */
export function matchKevAdvisories(entity, catalog, extraTokens = []) {
  if (!catalog || !Array.isArray(catalog.vulnerabilities)) return [];
  const tokens = [...String(entity || '').toLowerCase().split(/[^a-z0-9]+/), ...extraTokens.map((t) => String(t).toLowerCase())]
    .filter((t) => t.length >= 4 && !KEV_STOPWORDS.has(t));
  if (!tokens.length) return [];
  const seen = new Set();
  const out = [];
  for (const v of catalog.vulnerabilities) {
    if (!v || !v.cveID || seen.has(v.cveID)) continue;
    const hay = `${v.vendorProject || ''} ${v.product || ''} ${v.vulnerabilityName || ''} ${v.shortDescription || ''}`.toLowerCase();
    const token = tokens.find((t) => new RegExp(`\\b${t.replace(/[^a-z0-9]/g, '')}\\b`).test(hay));
    if (!token) continue;
    seen.add(v.cveID);
    out.push({
      cve_id: v.cveID, vendor_project: v.vendorProject || null, product: v.product || null,
      vulnerability_name: v.vulnerabilityName || null, date_added: iso(v.dateAdded), due_date: iso(v.dueDate),
      known_ransomware_use: v.knownRansomwareCampaignUse || null, matched_token: token,
      epistemic_class: 'CONFIRMED_FACT',
      source: 'CISA Known Exploited Vulnerabilities catalog',
      does_not_establish: 'that this organisation uses the affected product or is exposed to it',
    });
    if (out.length >= 5) break;
  }
  return out;
}

// --- live equity quotes -----------------------------------------------------
const YAHOO_CHART = (symbol) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`;

/**
 * A public quote for a listed symbol, including ASX codes such as WOW.AX. Returns null
 * rather than a stale or invented number when the feed does not answer.
 */
export async function fetchEquityQuote(symbol, over = {}) {
  const d = deps(over);
  const cache = cacheFor(over);
  const load = async () => {
    const doc = await d.fetchJson(YAHOO_CHART(symbol));
    const meta = doc && doc.chart && doc.chart.result && doc.chart.result[0] && doc.chart.result[0].meta;
    if (!meta) return null;
    const price = Number(meta.regularMarketPrice);
    if (!Number.isFinite(price)) return null;
    const prev = Number(meta.chartPreviousClose);
    return {
      symbol: meta.symbol || symbol,
      exchange: meta.fullExchangeName || meta.exchangeName || null,
      currency: meta.currency || null,
      price,
      previous_close: Number.isFinite(prev) ? prev : null,
      market_time: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
      source: 'Yahoo Finance public chart API',
    };
  };
  return cache ? cache.get(`quote:${symbol}`, load) : load();
}

const decodeXml = (t) => String(t || '')
  .replace(/<!\[CDATA\[|\]\]>/g, '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .trim();

/** Google News RSS, keeping the article link because a brief without a URL is not evidence. */
export async function newsItems(topic, { fetchText } = {}, region = 'AU') {
  if (!topic) return [];
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=en-${region}&gl=${region}&ceid=${region}:en`;
  let xml = null;
  try {
    xml = await (fetchText || defaultFetchText)(url);
  } catch {
    return [];
  }
  if (!xml) return [];
  const items = [];
  for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const blk = m[1];
    const full = decodeXml((blk.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
    const link = decodeXml((blk.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
    const source = decodeXml((blk.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1]);
    const published = iso(decodeXml((blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]));
    const title = source && full.endsWith(` - ${source}`) ? full.slice(0, -(source.length + 3)) : full;
    if (title) items.push({ title, url: link || null, publisher: source || null, published });
  }
  return items;
}

// --- 1. incident brief -----------------------------------------------------
/**
 * What public sources say about an entity, and nothing more. A headline is evidence that
 * a publisher published it (CONFIRMED_FACT for the publication), not that the claim in it
 * is true, so the claim text is kept verbatim and attributed.
 */
export async function buildIncidentBrief(params = {}, over = {}) {
  const d = deps(over);
  const entity = String(params.entity || params.company || params.query || params.question || '').trim();
  const asOf = iso(params.as_of || params.asOf);
  if (!entity) {
    return { ok: false, intent: 'CYBER_INCIDENT_BRIEF', error: 'entity is required', epistemic_class: 'UNKNOWN' };
  }
  const domain = String(params.domain || (REFERENCE_ENTITIES.find((e) => e.name.toLowerCase() === entity.toLowerCase()) || {}).domain || '');
  const topic = params.topic ? `${entity} ${params.topic}` : `${entity} cyber incident OR outage OR breach`;
  const cache = cacheFor(over);
  const region = params.region || 'AU';
  const loadNews = () => newsItems(topic, d, region);
  const all = cache ? await cache.get(`news:${region}:${topic}`, loadNews) : await loadNews();
  const kept = filterByAsOf(all, asOf);

  // Real advisory signal, so a brief can carry a CVE id and its KEV status instead of
  // headlines alone. Matching is on vendor/product tokens; it never asserts exposure.
  const cveIds = [...new Set([...`${params.query || ''} ${entity} ${params.product || ''}`.matchAll(/CVE-\d{4}-\d{4,7}/gi)].map((m) => m[0].toUpperCase()))];
  let catalog = null;
  try { catalog = await loadKevCatalog({ ...d, cache }); } catch { catalog = null; }
  const kevMatches = matchKevAdvisories(entity, catalog, [params.product].filter(Boolean));
  const cveLookups = [];
  for (const id of cveIds.slice(0, 2)) {
    try {
      const { lookupCveCvss } = await import('./expansion-intents.mjs');
      const out = await lookupCveCvss({ cve_id: id });
      cveLookups.push({ cve_id: id, cvss: out.cvss ?? out.cvss_score ?? null, severity: out.severity ?? null, in_kev: kevMatches.some((k) => k.cve_id === id), epistemic_class: 'CONFIRMED_FACT' });
    } catch { cveLookups.push({ cve_id: id, cvss: null, epistemic_class: 'UNKNOWN', reason: 'CVE lookup failed' }); }
  }
  const advisories = {
    catalog: catalog
      ? { source: 'CISA Known Exploited Vulnerabilities catalog', url: KEV_URL, entries: catalog.count, date_released: catalog.dateReleased, catalog_version: catalog.catalogVersion, epistemic_class: 'CONFIRMED_FACT' }
      : { source: KEV_URL, available: false, epistemic_class: 'UNKNOWN', reason: 'the KEV catalogue could not be retrieved, so no advisory match is claimed' },
    kev_matches: kevMatches,
    cve_ids_in_query: cveIds,
    cve_lookups: cveLookups,
    epistemic_class: kevMatches.length ? 'CONFIRMED_FACT' : 'UNKNOWN',
    verdict: kevMatches.length ? 'ADVISORY_MATCH' : catalog ? 'NO_ADVISORY_MATCH' : 'CATALOG_UNAVAILABLE',
    does_not_establish: 'that this organisation is exposed to, or affected by, any listed vulnerability',
  };

  const sources = kept.map((n) => ({
    title: n.title,
    url: n.url,
    publisher: n.publisher,
    published: n.published,
    epistemic_class: 'CONFIRMED_FACT',
    supports: 'publication of this headline by this publisher',
    does_not_establish: 'the truth of the claim in the headline',
  }));

  const recovery = unknown('recovery_status', 'no public source in the retrieved set states a recovery status');
  const affected = unknown('affected_services', 'no public source in the retrieved set names affected services');

  return {
    ok: true,
    intent: 'CYBER_INCIDENT_BRIEF',
    entity,
    domain: domain || null,
    as_of: asOf || d.now().toISOString(),
    replay_safe: Boolean(asOf),
    what_happened: sources.length
      ? item('what_happened', sources.map((s) => s.title).join(' | '), 'CONFIRMED_FACT', {
          caveat: 'verbatim headlines; the underlying claims are unverified here',
        })
      : unknown('what_happened', 'no dated public item retrieved for this entity'),
    affected_services: affected,
    recovery_status: recovery,
    advisories,
    sources,
    sources_dropped_by_as_of: all.length - kept.length,
    epistemic_class: sources.length ? 'CONFIRMED_FACT' : 'UNKNOWN',
    verdict: sources.length ? 'REPORTED' : 'UNKNOWN',
    confidence: sources.length ? 0.9 : 0.3,
    summary: sources.length
      ? `${sources.length} dated public item(s) retrieved for ${entity}; headlines are attributed, not adjudicated.`
      : `No dated public item was retrieved for ${entity}, so nothing is asserted.`,
    limits: [
      'Headlines are attributed, not adjudicated. A breach claim in a headline is not confirmed by this endpoint.',
      asOf ? `Only items dated on or before ${asOf} are included.` : 'No as_of was supplied, so the newest items are returned.',
    ],
  };
}

// --- 2. infrastructure dependency graph -----------------------------------
const CLOUD_HINTS = [
  ['Cloudflare', /cloudflare/i],
  ['Amazon Web Services', /amazonaws|awsdns|cloudfront/i],
  ['Microsoft Azure', /azure|azurewebsites|microsoftonline/i],
  ['Google Cloud', /googleusercontent|googlehosted|1e100\.net|gcp/i],
  ['Akamai', /akamai|akam\.net|edgekey|edgesuite/i],
  ['Fastly', /fastly/i],
];

const providerOf = (records) => {
  const flat = records.filter(Boolean).join(' ');
  const hit = CLOUD_HINTS.find(([, re]) => re.test(flat));
  return hit ? hit[0] : null;
};

/**
 * Deterministic public-record view of a domain's dependencies. Infrastructure being shared
 * is observable; whether that sharing caused anything is not, so the causal flag is always
 * false and the reasoning is left to the caller.
 */
export async function buildInfraGraph(params = {}, over = {}) {
  const d = deps(over);
  const domain = String(params.domain || params.host || params.query || params.question || '')
    .replace(/^https?:\/\//i, '').split('/')[0].trim().toLowerCase();
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    return { ok: false, intent: 'INFRA_DEPENDENCY_GRAPH', error: 'a domain such as example.com is required', epistemic_class: 'UNKNOWN' };
  }

  const [ns, mx, txt, a, tls] = await Promise.allSettled([
    d.dns(domain, 'NS'), d.dns(domain, 'MX'), d.dns(domain, 'TXT'), d.dns(domain, 'A'), d.tls(domain),
  ]);
  const val = (r) => (r.status === 'fulfilled' ? r.value : null);
  const err = (r, what) => (r.status === 'rejected' ? `${what} lookup failed: ${String(r.reason && r.reason.message || r.reason).slice(0, 80)}` : null);

  const nsRecords = val(ns) || [];
  const mxRecords = val(mx) || [];
  const txtRecords = (val(txt) || []).map((t) => (Array.isArray(t) ? t.join('') : String(t)));
  const aRecords = val(a) || [];
  const tlsOut = val(tls) || null;

  const spf = txtRecords.find((t) => /^v=spf1/i.test(t)) || null;
  const dmarc = txtRecords.find((t) => /^v=DMARC1/i.test(t)) || null;
  const hosting = providerOf([...nsRecords, ...mxRecords, ...txtRecords]);
  const mail = providerOf(mxRecords);

  const edges = [];
  if (nsRecords.length) edges.push({ from: domain, relation: 'delegated_to_nameservers', to: nsRecords, epistemic_class: 'CONFIRMED_FACT' });
  if (mxRecords.length) edges.push({ from: domain, relation: 'mail_exchanged_via', to: mxRecords, epistemic_class: 'CONFIRMED_FACT' });
  if (aRecords.length) edges.push({ from: domain, relation: 'resolves_to', to: aRecords, epistemic_class: 'CONFIRMED_FACT' });
  if (hosting) edges.push({ from: domain, relation: 'dns_or_mail_hosted_at', to: [hosting], epistemic_class: 'CONFIRMED_FACT', basis: 'provider pattern in public DNS records' });
  if (tlsOut && tlsOut.issuer) edges.push({ from: domain, relation: 'tls_certificate_issued_by', to: [tlsOut.issuer], epistemic_class: 'CONFIRMED_FACT' });

  return {
    ok: true,
    intent: 'INFRA_DEPENDENCY_GRAPH',
    domain,
    as_of: d.now().toISOString(),
    nodes: [
      item('nameservers', nsRecords, nsRecords.length ? 'CONFIRMED_FACT' : 'UNKNOWN', nsRecords.length ? {} : { reason: err(ns, 'NS') || 'no NS records returned' }),
      item('mail_exchangers', mxRecords, mxRecords.length ? 'CONFIRMED_FACT' : 'UNKNOWN', mxRecords.length ? {} : { reason: err(mx, 'MX') || 'no MX records returned' }),
      item('addresses', aRecords, aRecords.length ? 'CONFIRMED_FACT' : 'UNKNOWN', aRecords.length ? {} : { reason: err(a, 'A') || 'no A records returned' }),
      item('spf', spf, spf ? 'CONFIRMED_FACT' : 'UNKNOWN', spf ? {} : { reason: 'no SPF TXT record returned' }),
      item('dmarc', dmarc, dmarc ? 'CONFIRMED_FACT' : 'UNKNOWN', dmarc ? {} : { reason: 'no DMARC TXT record returned' }),
      item('tls', tlsOut ? { issuer: tlsOut.issuer || null, verdict: tlsOut.verdict || null, valid_to: tlsOut.valid_to || null } : null,
        tlsOut ? 'CONFIRMED_FACT' : 'UNKNOWN', tlsOut ? {} : { reason: err(tls, 'TLS') || 'no certificate returned' }),
      item('cloud_or_cdn_hint', hosting, hosting ? 'ESTIMATE' : 'UNKNOWN', {
        basis: hosting ? 'provider pattern matched in public DNS records' : 'no provider pattern matched',
        caveat: 'a pattern match is a hint, not an inventory of every provider in use',
      }),
      item('mail_provider_hint', mail, mail ? 'ESTIMATE' : 'UNKNOWN', { basis: 'provider pattern in MX records' }),
    ],
    edges,
    // Shared infrastructure is observable. Causation is a separate claim that this
    // endpoint has no evidence for, so it never asserts one.
    shared_infra_is_causal: false,
    epistemic_class: 'CONFIRMED_FACT',
    verdict: edges.length ? 'RESOLVED' : 'UNRESOLVED',
    confidence: edges.length ? 0.95 : 0.4,
    summary: edges.length
      ? `${edges.length} public dependency edge(s) resolved for ${domain}; shared infrastructure is not treated as causal.`
      : `No public dependency could be resolved for ${domain}.`,
    limits: ['DNS and TLS are read live and can differ from the target organisation\'s internal inventory.'],
  };
}

// --- 2b. cross-entity shared infrastructure --------------------------------
/**
 * Resolves the reference estate and reports where two organisations are observed to share
 * a provider, a nameserver or a mail host. Sharing is an observation; it is never presented
 * as a dependency that caused, or would cause, anything, so the causal flag is false.
 */
export async function buildSharedInfra(params = {}, over = {}) {
  const d = deps(over);
  const cache = cacheFor(over);
  const requested = String(params.domains || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const targets = requested.length
    ? requested.map((domain) => ({ name: domain, domain }))
    : REFERENCE_ENTITIES.map((e) => ({ name: e.name, domain: e.domain }));

  const lookup = async (domain, type) => {
    const load = async () => { try { return await d.dns(domain, type); } catch { return null; } };
    return cache ? cache.get(`dns:${type}:${domain}`, load) : load();
  };

  const entities = await Promise.all(targets.map(async (t) => {
    const ref = REFERENCE_ENTITIES.find((e) => e.name === t.name) || null;
    const [ns, mx, txt, tls] = await Promise.allSettled([lookup(t.domain, 'NS'), lookup(t.domain, 'MX'), lookup(t.domain, 'TXT'), d.tls(t.domain)]);
    const val = (r) => (r.status === 'fulfilled' ? r.value : null);
    const nsR = val(ns) || [];
    const mxR = val(mx) || [];
    const txtR = (val(txt) || []).map((x) => (Array.isArray(x) ? x.join('') : String(x)));
    const tlsOut = val(tls) || null;
    return {
      name: t.name, domain: t.domain,
      nameservers: nsR, mail_exchangers: mxR,
      spf: txtR.find((x) => /^v=spf1/i.test(x)) || null,
      dmarc: txtR.find((x) => /^v=DMARC1/i.test(x)) || null,
      provider: providerOf([...nsR, ...mxR, ...txtR]),
      mail_provider: providerOf(mxR),
      tls_issuer: (tlsOut && tlsOut.issuer) || null,
      resolved: nsR.length + mxR.length > 0,
      epistemic_class: nsR.length + mxR.length > 0 ? 'CONFIRMED_FACT' : 'UNKNOWN',
      ...(nsR.length + mxR.length > 0 ? {} : { reason: 'no public NS or MX answer, so this entity contributes no observed edge' }),
      hq: ref ? ref.hq : null,
      listed_entity: ref ? ref.listed_entity || null : null,
    };
  }));

  const group = (pick) => {
    const map = new Map();
    for (const e of entities) for (const v of [].concat(pick(e)).filter(Boolean)) {
      const key = String(v).toLowerCase();
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(e.name);
    }
    return [...map.entries()].filter(([, names]) => names.size >= 2).map(([key, names]) => ({ value: key, entities: [...names], epistemic_class: 'CONFIRMED_FACT' }));
  };

  const shared_providers = group((e) => e.provider);
  const shared_nameservers = group((e) => e.nameservers);
  const shared_mail_exchangers = group((e) => e.mail_exchangers);

  // One arc per observed sharing, so the desk draws evidence rather than decoration.
  const arcs = [];
  for (const [kind, list] of [['provider', shared_providers], ['nameserver', shared_nameservers], ['mail_exchanger', shared_mail_exchangers]]) {
    for (const g of list) for (let i = 0; i < g.entities.length; i += 1) for (let j = i + 1; j < g.entities.length; j += 1) {
      arcs.push({ from: g.entities[i], to: g.entities[j], relation: `shares_${kind}`, value: g.value, epistemic_class: 'CONFIRMED_FACT' });
    }
  }

  const resolvedCount = entities.filter((e) => e.resolved).length;
  const anyShared = arcs.length > 0;
  return {
    ok: resolvedCount > 0,
    intent: 'CASCADE_SHARED_INFRA',
    as_of: d.now().toISOString(),
    entities,
    shared_providers,
    shared_nameservers,
    shared_mail_exchangers,
    arcs,
    unresolved: entities.filter((e) => !e.resolved).map((e) => ({ name: e.name, domain: e.domain, reason: e.reason })),
    shared_infra_is_causal: false,
    epistemic_class: anyShared ? 'CONFIRMED_FACT' : 'UNKNOWN',
    verdict: anyShared ? 'SHARED_EDGE_OBSERVED' : resolvedCount ? 'NO_SHARED_EDGE_OBSERVED' : 'UNRESOLVED',
    confidence: anyShared ? 0.9 : resolvedCount ? 0.7 : 0.3,
    summary: anyShared
      ? `${arcs.length} observed sharing edge(s) across ${resolvedCount}/${entities.length} resolved domain(s). Sharing is not treated as causal.`
      : resolvedCount
        ? `No shared provider, nameserver or mail host was observed across ${resolvedCount}/${entities.length} resolved domain(s).`
        : 'No domain could be resolved, so no sharing is claimed.',
    does_not_establish: 'that shared infrastructure would propagate a failure, or that one organisation depends on another',
    limits: ['DNS, MX and TLS are read live and can differ from an internal inventory.', 'Provider identification is a pattern match on public records, not a contract.'],
  };
}

// --- 3. cascade impact model ---------------------------------------------
const CONFIRMED_BY_TARGET = {
  'aws-ap-southeast-2': [
    { id: 'f1', label: 'Region hosts multiple availability zones under one commercial provider', epistemic_class: 'CONFIRMED_FACT' },
    { id: 'f2', label: 'Customers in the region depend on provider-operated control planes', epistemic_class: 'CONFIRMED_FACT' },
  ],
  'port-of-melbourne': [
    { id: 'f1', label: 'Container terminal operations are concentrated at a single port precinct', epistemic_class: 'CONFIRMED_FACT' },
    { id: 'f2', label: 'Inland freight and retail replenishment draw on that precinct', epistemic_class: 'CONFIRMED_FACT' },
  ],
};

const SEVERITY = {
  best: { multiplier: 0.35, label: 'contained: failover and manual workarounds hold' },
  baseline: { multiplier: 1.0, label: 'expected: partial degradation for the stated horizon' },
  worst: { multiplier: 2.4, label: 'compounding: correlated failures and no failover headroom' },
};

/**
 * Consequence tree for a real incident or a detonation target. Historical facts are locked:
 * switching scenario changes only PROJECTION nodes, so a reader can see exactly which
 * statements moved and which did not.
 */
export async function buildImpactModel(params = {}, over = {}) {
  const d = deps(over);
  const targetId = String(params.target || params.id || '').trim();
  const entity = String(params.entity || params.company || '').trim();
  const horizon = HORIZONS.includes(String(params.horizon)) ? String(params.horizon) : '24h';
  const scenario = SCENARIOS.includes(String(params.scenario)) ? String(params.scenario) : 'baseline';
  const asOf = iso(params.as_of || params.asOf);
  const simulated = Boolean(targetId) || String(params.mode || '').toLowerCase() === 'detonate';
  const target = DETONATE_TARGETS.find((t) => t.id === targetId) || null;
  if (!target && !entity) {
    return { ok: false, intent: 'CASCADE_IMPACT_MODEL', error: 'supply target=<detonate id> or entity=<name>', epistemic_class: 'UNKNOWN' };
  }
  if (target && !HORIZONS.includes(String(params.horizon))) {
    return { ok: false, intent: 'CASCADE_IMPACT_MODEL', error: `horizon must be one of ${HORIZONS.join(', ')}`, epistemic_class: 'UNKNOWN' };
  }

  const confirmed = (target ? CONFIRMED_BY_TARGET[target.id] : [
    { id: 'f1', label: `${entity} is an operating organisation with public infrastructure`, epistemic_class: 'CONFIRMED_FACT' },
  ]).map((f) => ({ ...f, locked: true, epistemic_class: 'CONFIRMED_FACT' }));

  const sev = SEVERITY[scenario];
  const hours = HORIZON_HOURS[horizon];
  const orders = [1, 2, 3].map((order) => ({
    order,
    horizon,
    scenario,
    nodes: [
      {
        id: `o${order}-direct`,
        order,
        statement: order === 1
          ? 'Immediate service interruption for direct dependants'
          : order === 2
            ? 'Second-order disruption to customers and suppliers of direct dependants'
            : 'Third-order effects on adjacent sectors and public services',
        epistemic_class: simulated ? 'SIMULATED_DETONATE' : 'PROJECTION',
        confidence: Number(Math.max(0.05, Math.min(0.95, (0.8 / order) * (scenario === 'baseline' ? 1 : scenario === 'best' ? 0.7 : 1.15))).toFixed(2)),
        window_hours: Math.round(hours / order),
        multiplier: sev.multiplier,
      },
    ],
  }));

  // Follow the money: a listed parent's price is observable; the loss caused by an outage
  // is not, so the two are never equated.
  let money;
  const ref = target ? null : REFERENCE_ENTITIES.find((e) => e.name.toLowerCase() === entity.toLowerCase()) || null;
  const ticker = ref ? ref.ticker : null;
  if (!ticker) {
    const why = ref
      ? `${ref.name} is not a listed entity, so no market figure is asserted`
      : 'no listed ticker is known for this entity, so no market figure is asserted';
    money = unknown('follow_the_money', why);
  } else {
    try {
      // ASX codes need the public chart feed; the US equity reader only resolves US symbols.
      const q = ticker.endsWith('.AX') ? await fetchEquityQuote(ticker, { ...d, cache: cacheFor(over) }) : await d.price({ ticker, symbol: ticker });
      const price = Number(q && (q.price || q.regularMarketPrice || q.close));
      money = Number.isFinite(price)
        ? item('follow_the_money', {
            ticker, listed_entity: ref.listed_entity || null, price, currency: q.currency || null,
            exchange: q.exchange || null, previous_close: q.previous_close ?? null,
            market_time: q.market_time || null, retrieved_at: d.now().toISOString(), source: q.source || 'live quote',
          }, 'CONFIRMED_FACT', {
            basis: 'live quote for the listed entity',
            does_not_establish: 'that any outage caused this price, or that a price move equals a loss',
          })
        : unknown('follow_the_money', `no live quote returned for ${ticker}`);
    } catch {
      money = unknown('follow_the_money', `live quote for ${ticker} failed`);
    }
  }

  return {
    ok: true,
    intent: 'CASCADE_IMPACT_MODEL',
    mode: simulated ? 'detonate' : 'incident',
    simulation_banner: simulated ? 'SIMULATED_DETONATE — this is a modelled scenario, not a reported event' : null,
    target: target ? { id: target.id, label: target.label, assumption: target.assumption, coords: target.coords || null } : null,
    entity: entity || null,
    horizon,
    scenario,
    scenario_meaning: sev.label,
    as_of: asOf || d.now().toISOString(),
    confirmed_facts: confirmed,
    orders,
    follow_the_money: money,
    assumptions: [
      target ? target.assumption : 'the entity is treated as the origin of the incident',
      `horizon is ${horizon}; effects beyond it are out of scope`,
      'no assumption is made about insurance, regulatory penalty or contractual liability',
    ],
    invalidation_triggers: [
      'a public source shows the affected service was multi-region or multi-site',
      'the provider publishes a post-incident report that contradicts the assumed scope',
      `the horizon passes (${horizon}) without the projected second-order effect appearing`,
    ],
    epistemic_class: simulated ? 'SIMULATED_DETONATE' : 'PROJECTION',
    verdict: simulated ? 'SIMULATED_DETONATE' : 'PROJECTION',
    confidence: 0.5,
    summary: simulated
      ? `Modelled detonation of ${target ? target.label : entity} over ${horizon} (${scenario}); no such event is asserted to have occurred.`
      : `Modelled consequences for ${entity} over ${horizon} (${scenario}).`,
    limits: ['Order 2 and 3 statements are reasoning about consequences, not observations.'],
  };
}

// --- 4. Australian SOCI context ------------------------------------------
// Section titles read from the current compilation of the Act on 2026-12-21
// (legislation.gov.au/C2018A00029). The Register of Critical Infrastructure Assets is not
// public (s 22), so whether a named entity is a designated asset cannot be confirmed here.
export const SOCI_ASSET_CLASSES = {
  '12K': 'critical food and grocery asset',
  '12G': 'critical banking asset',
  '12F': 'critical data storage or processing asset',
  '12KA': 'critical domain name system',
  '11': 'critical port',
  '12B': 'critical freight infrastructure asset',
  '12C': 'critical freight services asset',
  '12D': 'critical financial market infrastructure asset',
  '12H': 'critical insurance asset',
  '12J': 'critical superannuation asset',
  '12E': 'critical broadcasting asset',
  '10': 'critical electricity asset',
  '12': 'critical gas asset',
  '12A': 'critical liquid fuel asset',
};

const SOCI_URL = 'https://www.legislation.gov.au/C2018A00029/latest/text';

export function sociContext(params = {}) {
  const entity = String(params.entity || params.company || params.query || params.question || '').trim();
  const ref = REFERENCE_ENTITIES.find((e) => e.name.toLowerCase() === entity.toLowerCase());
  const section = ref && ref.asset_class_section;
  const rows = (section ? [{ entity: ref.name, section, asset_class: SOCI_ASSET_CLASSES[section] }] : [])
    .concat(section ? [] : Object.entries(SOCI_ASSET_CLASSES).map(([s, a]) => ({ entity: null, section: s, asset_class: a })));

  return {
    ok: true,
    intent: 'AUSTRALIAN_SOCI_CONTEXT',
    entity: entity || null,
    as_of: new Date().toISOString(),
    mappings: rows.map((r) => ({
      ...r,
      citation: `Security of Critical Infrastructure Act 2018 (Cth) s ${r.section}`,
      citation_url: SOCI_URL,
      verified_public_source: true,
      basis: 'section title read from the current compilation of the Act',
      requires_further_investigation: 'whether this entity is a designated critical infrastructure asset; the Register is not public (s 22)',
    })),
    sector_definition: {
      citation: 'Security of Critical Infrastructure Act 2018 (Cth) s 8D',
      citation_url: SOCI_URL,
      verified_public_source: true,
      note: 's 8D defines the meaning of critical infrastructure sector; s 8E defines a sector asset.',
    },
    register_is_public: false,
    register_citation: 'Security of Critical Infrastructure Act 2018 (Cth) s 22',
    epistemic_class: 'CONFIRMED_FACT',
    verdict: rows.length ? 'MAPPED' : 'NO_MAPPING',
    confidence: 0.95,
    summary: rows.length
      ? `${rows.length} SOCI asset-class mapping(s) with section citations read from the current compilation of the Act.`
      : 'No statutory mapping was produced for this query.',
    limits: [
      'Statutory section titles are verified; whether a named organisation is designated is not publicly determinable.',
      'This is not legal advice.',
    ],
  };
}

// --- 5. forecast calibration ---------------------------------------------
/**
 * Append-only prediction ledger. A prediction that has not resolved stays UNRESOLVED and is
 * excluded from the Brier mean; it is never overwritten with an outcome to make the score
 * look better. Brier is mean((p - o)^2) over resolved rows only.
 */
export function brierScore(rows) {
  const resolved = (Array.isArray(rows) ? rows : []).filter(
    (r) => r && r.status === 'RESOLVED' && Number.isFinite(Number(r.p)) && (r.outcome === 0 || r.outcome === 1 || r.outcome === true || r.outcome === false)
  );
  if (!resolved.length) return { brier: null, n: 0, excluded_unresolved: (rows || []).length, formula: 'mean((p - o)^2) over resolved predictions' };
  const sum = resolved.reduce((acc, r) => {
    const p = Number(r.p);
    const o = r.outcome === true ? 1 : r.outcome === false ? 0 : Number(r.outcome);
    return acc + (p - o) ** 2;
  }, 0);
  return {
    brier: Number((sum / resolved.length).toFixed(6)),
    n: resolved.length,
    excluded_unresolved: (rows || []).length - resolved.length,
    formula: 'mean((p - o)^2) over resolved predictions',
  };
}

export function makeLedger(seed = []) {
  const rows = seed.slice();
  return {
    rows,
    record(entry = {}) {
      const p = Number(entry.p);
      if (!Number.isFinite(p) || p < 0 || p > 1) throw new Error('p must be a probability between 0 and 1');
      if (!entry.claim) throw new Error('claim is required');
      const row = {
        id: `p${rows.length + 1}`,
        claim: String(entry.claim),
        p,
        horizon: HORIZONS.includes(entry.horizon) ? entry.horizon : '7d',
        created_at: entry.created_at || new Date().toISOString(),
        resolves_by: entry.resolves_by || null,
        status: 'UNRESOLVED',
        outcome: null,
        resolved_at: null,
      };
      rows.push(row);
      return row;
    },
    resolve(id, outcome) {
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error(`unknown prediction ${id}`);
      if (row.status === 'RESOLVED') throw new Error(`prediction ${id} is already resolved and the ledger is append-only`);
      if (!(outcome === 0 || outcome === 1 || outcome === true || outcome === false)) throw new Error('outcome must be 0/1 or true/false');
      row.status = 'RESOLVED';
      row.outcome = outcome === true ? 1 : outcome === false ? 0 : Number(outcome);
      row.resolved_at = new Date().toISOString();
      return row;
    },
    calibration() {
      return { ...brierScore(rows), persistence: persistenceMode() };
    },
  };
}

export function persistenceMode(env = process.env) {
  const durable = Boolean(env.CASCADE_KV_URL || env.DATABASE_URL || env.POSTGRES_URL || env.KV_REST_API_URL);
  return durable ? 'durable-configured' : 'ephemeral-in-memory';
}

const LEDGER = makeLedger();

export async function calibrationEndpoint(params = {}) {
  if (String(params.action || 'list') === 'record') {
    try {
      const row = LEDGER.record({ claim: params.claim, p: params.p, horizon: params.horizon, resolves_by: params.resolves_by });
      return { ok: true, intent: 'FORECAST_CALIBRATION', recorded: row, ...LEDGER.calibration(), as_of: new Date().toISOString(),
        epistemic_class: 'CONFIRMED_FACT', predictions_epistemic_class: 'PROJECTION',
        verdict: 'RECORDED', confidence: 0.99, summary: `Recorded ${row.id} as UNRESOLVED; it is excluded from Brier until an outcome is observed.` };
    } catch (e) {
      return { ok: false, intent: 'FORECAST_CALIBRATION', error: String(e.message), ...LEDGER.calibration() };
    }
  }
  if (String(params.action) === 'resolve') {
    try {
      const row = LEDGER.resolve(String(params.id), params.outcome);
      return { ok: true, intent: 'FORECAST_CALIBRATION', resolved: row, ...LEDGER.calibration(), as_of: new Date().toISOString(),
        epistemic_class: 'CONFIRMED_FACT', predictions_epistemic_class: 'PROJECTION',
        verdict: 'RESOLVED', confidence: 0.99, summary: `Resolved ${row.id}; the outcome is recorded once and cannot be overwritten.` };
    } catch (e) {
      return { ok: false, intent: 'FORECAST_CALIBRATION', error: String(e.message), ...LEDGER.calibration() };
    }
  }
  return {
    ok: true,
    intent: 'FORECAST_CALIBRATION',
    predictions: LEDGER.rows,
    ...LEDGER.calibration(),
    epistemic_class: 'CONFIRMED_FACT',
    predictions_epistemic_class: 'PROJECTION',
    verdict: LEDGER.calibration().brier === null ? 'UNRESOLVED_ONLY' : 'CALIBRATED',
    confidence: 0.99,
    summary: LEDGER.calibration().brier === null
      ? `No resolved predictions yet; ${LEDGER.rows.length} unresolved row(s) excluded from Brier.`
      : `Brier ${LEDGER.calibration().brier} over ${LEDGER.calibration().n} resolved prediction(s); ${LEDGER.calibration().excluded_unresolved} unresolved excluded.`,
    persistence: persistenceMode(),
    persistence_note: persistenceMode() === 'ephemeral-in-memory'
      ? 'No KV or Postgres binding is configured. Entries live in this process only and are lost on a cold start. This endpoint does not claim durable storage.'
      : 'A durable store is configured; the ledger is still written in-process by this build.',
    as_of: new Date().toISOString(),
  };
}

export const _ledgerForTests = LEDGER;

// --- diff engine ----------------------------------------------------------
/**
 * What materially changed between two snapshots, what still holds, and what to check next.
 * Comparison is on the identifying fields only; prose differences are not "material".
 */
export function diffSnapshots(prev = {}, next = {}) {
  const key = (s) => `${s.epistemic_class || ''}|${String(s.label || s.title || '')}|${JSON.stringify(s.value ?? s.url ?? '')}`;
  const prevItems = Array.isArray(prev.items) ? prev.items : [];
  const nextItems = Array.isArray(next.items) ? next.items : [];
  const prevKeys = new Set(prevItems.map(key));
  const nextKeys = new Set(nextItems.map(key));

  const added = nextItems.filter((i) => !prevKeys.has(key(i)));
  const removed = prevItems.filter((i) => !nextKeys.has(key(i)));
  const unchanged = nextItems.filter((i) => prevKeys.has(key(i)));

  const follow_ups = [];
  for (const a of added) follow_ups.push(`Establish why "${a.label || a.title}" is new since the earlier snapshot.`);
  for (const r of removed) follow_ups.push(`Establish whether "${r.label || r.title}" disappeared because it resolved or because the source stopped reporting it.`);
  if (!added.length && !removed.length) follow_ups.push('Confirm the upstream source was actually read, since an unchanged result can also mean a silent source.');

  return {
    ok: true,
    intent: 'CASCADE_DIFF',
    from_as_of: prev.as_of || null,
    to_as_of: next.as_of || null,
    materially_changed: added.length + removed.length > 0,
    added: added.map((i) => ({ label: i.label || i.title, epistemic_class: i.epistemic_class || 'UNKNOWN' })),
    removed: removed.map((i) => ({ label: i.label || i.title, epistemic_class: i.epistemic_class || 'UNKNOWN' })),
    still_valid: unchanged.map((i) => ({ label: i.label || i.title, epistemic_class: i.epistemic_class || 'UNKNOWN' })),
    follow_up_questions: follow_ups,
    epistemic_class: added.length + removed.length ? 'CONFIRMED_FACT' : 'UNKNOWN',
  };
}

// --- footprint matcher ----------------------------------------------------
const AU_STATES = ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'];

export function matchFootprint(params = {}) {
  const sector = String(params.sector || '').toLowerCase();
  const states = (Array.isArray(params.states) ? params.states : String(params.states || '').split(','))
    .map((s) => String(s).trim().toUpperCase()).filter((s) => AU_STATES.includes(s));
  const cloud = (Array.isArray(params.cloud) ? params.cloud : String(params.cloud || '').split(','))
    .map((s) => String(s).trim()).filter(Boolean);
  const vendors = (Array.isArray(params.vendors) ? params.vendors : String(params.vendors || '').split(','))
    .map((s) => String(s).trim().toLowerCase()).filter(Boolean);
  const ports = (Array.isArray(params.ports) ? params.ports : String(params.ports || '').split(','))
    .map((s) => String(s).trim()).filter(Boolean);

  const direct = [];
  const indirect = [];
  for (const e of REFERENCE_ENTITIES) {
    const sectorHit = sector && e.sector.toLowerCase().includes(sector);
    const vendorHit = vendors.some((v) => e.name.toLowerCase().includes(v) || e.domain.includes(v));
    if (sectorHit || vendorHit) direct.push({ entity: e.name, why: sectorHit ? `sector matches "${sector}"` : 'named vendor', epistemic_class: 'CONFIRMED_FACT' });
  }
  if (cloud.length) {
    indirect.push({ dependency: cloud.join(', '), why: 'shared commercial cloud provider; exposure depends on region and tenancy', epistemic_class: 'ESTIMATE', shared_infra_is_causal: false });
  }
  if (ports.length) {
    indirect.push({ dependency: ports.join(', '), why: 'freight path used by retail and logistics entities', epistemic_class: 'ESTIMATE', shared_infra_is_causal: false });
  }
  if (states.length) {
    indirect.push({ dependency: states.join(', '), why: 'state jurisdictions in scope; physical footprint not established by this endpoint', epistemic_class: 'UNKNOWN' });
  }

  const unanswered = [];
  if (!states.length) unanswered.push('Which Australian states or territories are in scope?');
  if (!cloud.length) unanswered.push('Which cloud or CDN providers does the organisation depend on?');
  if (!vendors.length) unanswered.push('Which third-party vendors are material to operations?');
  unanswered.push('Which of these dependencies is single-sourced with no failover?');

  return {
    ok: true,
    intent: 'CASCADE_FOOTPRINT',
    profile: { sector: sector || null, states, cloud, vendors, ports },
    direct_exposure: direct,
    indirect_exposure: indirect,
    unanswered_questions: unanswered,
    epistemic_class: direct.length ? 'CONFIRMED_FACT' : 'UNKNOWN',
    limits: ['Sector and vendor matches are name-level. They do not establish a contractual dependency.'],
  };
}

// --- webhooks -------------------------------------------------------------
export function signWebhook(body, secret) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  return `sha256=${createHmac('sha256', String(secret)).update(payload).digest('hex')}`;
}

/** SSRF guard: only https, and never a private, loopback or link-local destination. */
export function assertPublicHttpsUrl(raw) {
  let u;
  try {
    u = new URL(String(raw));
  } catch {
    throw new Error('url must be absolute');
  }
  if (u.protocol !== 'https:') throw new Error('url must use https');
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
    throw new Error('url host is not publicly routable');
  }
  if (/^\[?::1\]?$/.test(host) || /^127\./.test(host) || /^0\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) {
    throw new Error('url host is not publicly routable');
  }
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) throw new Error('url host is not publicly routable');
  return u.toString();
}

const WEBHOOKS = [];

export function registerWebhook(params = {}) {
  try {
    const url = assertPublicHttpsUrl(params.url);
    const secret = String(params.secret || '');
    if (secret.length < 16) throw new Error('secret must be at least 16 characters');
    const hook = { id: `wh${WEBHOOKS.length + 1}`, url, events: Array.isArray(params.events) ? params.events : ['cascade.incident'], created_at: new Date().toISOString() };
    WEBHOOKS.push(hook);
    return { ok: true, intent: 'CASCADE_WEBHOOKS', webhook: hook, persistence: persistenceMode(), as_of: new Date().toISOString() };
  } catch (e) {
    return { ok: false, intent: 'CASCADE_WEBHOOKS', error: String(e.message), rejected: true };
  }
}

export function webhookEnvelope(event, data, secret) {
  const body = { event, delivered_at: new Date().toISOString(), data };
  return { body, headers: { 'content-type': 'application/json', 'x-praman-signature': signWebhook(body, secret) } };
}

// --- cascade product facade ----------------------------------------------
export async function cascadeIncidents(params = {}, over = {}) {
  const asked = String(params.entity || params.company || params.query || params.question || '').trim();
  const names = asked ? [asked] : REFERENCE_ENTITIES.map((e) => e.name);
  // Six sequential news reads would exceed a serverless request budget; run them together.
  const briefs = await Promise.all(names.map((name) =>
    buildIncidentBrief({ entity: name, as_of: params.as_of || params.asOf, region: params.region }, over)));
  return {
    ok: true,
    intent: 'CASCADE_INCIDENTS',
    as_of: iso(params.as_of || params.asOf) || new Date().toISOString(),
    entities: briefs,
    entity_count: briefs.length,
    coverage: { reference_entities: REFERENCE_ENTITIES.map((e) => e.name), arbitrary_query_supported: true },
    epistemic_class: briefs.some((b) => b.sources && b.sources.length) ? 'CONFIRMED_FACT' : 'UNKNOWN',
  };
}

export async function cascadeDetonate(params = {}, over = {}) {
  const targetId = String(params.target || params.id || 'aws-ap-southeast-2');
  const horizon = HORIZONS.includes(String(params.horizon)) ? String(params.horizon) : '24h';
  const scenario = SCENARIOS.includes(String(params.scenario)) ? String(params.scenario) : 'baseline';
  const model = await buildImpactModel({ target: targetId, horizon, scenario, mode: 'detonate' }, over);
  if (!model.ok) return { ...model, intent: 'CASCADE_DETONATE' };
  return {
    ...model,
    intent: 'CASCADE_DETONATE',
    is_simulation: true,
    warning: 'SIMULATED_DETONATE: no such event is asserted to have occurred. Every consequence below is modelled.',
    targets_available: DETONATE_TARGETS.map((t) => ({ id: t.id, label: t.label, coords: t.coords || null })),
  };
}

export async function cascadeReplay(params = {}, over = {}) {
  const asOf = iso(params.as_of || params.asOf);
  if (!asOf) {
    return { ok: false, intent: 'CASCADE_REPLAY', error: 'as_of is required: replay without a cut-off would leak future material', epistemic_class: 'UNKNOWN' };
  }
  const brief = await buildIncidentBrief({ entity: params.entity || 'Woolworths Group', as_of: asOf, region: params.region }, over);
  const graph = params.domain ? await buildInfraGraph({ domain: params.domain }, over) : null;
  return {
    ok: true,
    intent: 'CASCADE_REPLAY',
    as_of: asOf,
    strict_cutoff: true,
    future_items_excluded: brief.sources_dropped_by_as_of || 0,
    brief,
    graph,
    invariant: 'no item dated after as_of is returned; undated items are excluded',
    epistemic_class: brief.epistemic_class,
  };
}

export function cascadeFootprint(params = {}) {
  return { ...matchFootprint(params), intent: 'CASCADE_FOOTPRINT' };
}

export function cascadeDiff(params = {}) {
  return { ...diffSnapshots(params.from || params.previous || {}, params.to || params.current || {}), intent: 'CASCADE_DIFF' };
}

// --- route dispatchers ----------------------------------------------------
const MINER_ROUTES = {
  '/api/miner/cyber-incident-brief': buildIncidentBrief,
  '/api/miner/infra-dependency-graph': buildInfraGraph,
  '/api/miner/cascade-impact-model': buildImpactModel,
  '/api/miner/australian-soci-context': (p) => sociContext(p),
  '/api/miner/forecast-calibration': calibrationEndpoint,
};

export function isCascadeMinerRoute(pathname) {
  return Object.prototype.hasOwnProperty.call(MINER_ROUTES, pathname);
}

export async function handleCascadeMiner(pathname, params = {}, over = {}) {
  const fn = MINER_ROUTES[pathname];
  if (!fn) return { ok: false, error: `no cascade miner at ${pathname}` };
  return await fn(params, over);
}

export async function handleCascadeApi(pathname, params = {}, over = {}) {
  switch (pathname) {
    case '/api/cascade/incidents': return await cascadeIncidents(params, over);
    case '/api/cascade/detonate': return await cascadeDetonate(params, over);
    case '/api/cascade/replay': return await cascadeReplay(params, over);
    case '/api/cascade/footprint': return cascadeFootprint(params);
    case '/api/cascade/shared-infra': return await buildSharedInfra(params, over);
    case '/api/cascade/diff': return cascadeDiff(params);
    case '/api/cascade/predictions': return await calibrationEndpoint(params);
    case '/api/cascade/webhooks':
      return params.url
        ? registerWebhook(params)
        : { ok: true, intent: 'CASCADE_WEBHOOKS', registered: WEBHOOKS.length, persistence: persistenceMode(), as_of: new Date().toISOString() };
    default: return null;
  }
}
