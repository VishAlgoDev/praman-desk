// SHIP_RATE_ETA_GENERAL: per-carrier, zone-based list-rate estimates with transit days (no carrier API keys are used).
const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)' };

const US_STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia'
};
const COUNTRY_ALIASES = {
  usa: 'US', 'u.s.a.': 'US', 'united states': 'US', 'united states of america': 'US', us: 'US', america: 'US',
  france: 'FR', germany: 'DE', uk: 'GB', 'united kingdom': 'GB', england: 'GB', spain: 'ES', italy: 'IT', netherlands: 'NL', canada: 'CA',
  australia: 'AU', japan: 'JP', china: 'CN', india: 'IN', singapore: 'SG', 'hong kong': 'HK', mexico: 'MX', brazil: 'BR', 'united arab emirates': 'AE', uae: 'AE'
};
const EUR_COUNTRIES = new Set(['FR', 'DE', 'ES', 'IT', 'NL', 'BE', 'AT', 'IE', 'PT', 'FI', 'GR', 'LU']);
const geoCache = new Map();

function clean(v) { return String(v || '').trim(); }

// A weight the caller supplied under a name we do not read used to fall through to the 5 kg
// default, so the quote described a different parcel than the one asked about. Every alias is
// read here, and anything unreadable is refused rather than defaulted.
const SHIP_WEIGHT_KEYS = ['weight_kg', 'weightKg', 'weightkg', 'weight', 'mass_kg', 'kg'];
const MAX_SHIP_KG = 20000;

export function resolveShipWeight(params = {}) {
  for (const key of SHIP_WEIGHT_KEYS) {
    const raw = params[key];
    if (raw == null || clean(raw) === '') continue;
    const text = clean(raw);
    const m = text.match(/^(-?\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|kilos?|lb|lbs|pounds?)?$/i);
    if (!m) return { kg: null, invalid: text };
    const n = Number(m[1]);
    if (!Number.isFinite(n) || n <= 0 || n > MAX_SHIP_KG) return { kg: null, invalid: text };
    const kg = /^(?:lb|lbs|pound)/i.test(m[2] || 'kg') ? n * 0.45359237 : n;
    return { kg: Number(kg.toFixed(3)), invalid: null };
  }
  return { kg: null, invalid: null };
}

export function invalidShipWeightAnswer(raw) {
  const summary = `Weight "${raw}" could not be read as a number, so no rate is quoted. Supply weight_kg as a number of kilograms (for example weight_kg=12.5), accept weight=27 lb, or state the weight in the question.`;
  return {
    ok: false,
    found: false,
    intent: 'SHIP_RATE_ETA_GENERAL',
    verdict: 'invalid_weight',
    weight_kg: null,
    confidence: 0,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

async function geocodePlace(raw) {
  const text = clean(raw).replace(/\([^)]*\)/g, ' ').replace(/\b\d{5}(?:-\d{4})?\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const key = text.toLowerCase();
  if (geoCache.has(key)) return geoCache.get(key);
  const parts = text.split(',').map(s => s.trim()).filter(Boolean);
  const city = parts[0].replace(/\b(?:city|town)$/i, '').trim() || parts[0];
  const hint = (parts[1] || '').replace(/\./g, '').trim();
  const hintUpper = hint.toUpperCase();
  const hintLower = hint.toLowerCase();
  const stateName = US_STATES[hintUpper] || (Object.values(US_STATES).find(s => s.toLowerCase() === hintLower) || '');
  const countryCode = COUNTRY_ALIASES[hintLower] || (stateName ? 'US' : (/^[A-Z]{2}$/.test(hintUpper) ? hintUpper : ''));
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=15&language=en&format=json`, { headers: UA, signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    const j = await r.json();
    const results = j.results || [];
    let pick = null;
    if (stateName) pick = results.find(x => x.country_code === 'US' && String(x.admin1 || '').toLowerCase() === stateName.toLowerCase());
    if (!pick && countryCode) pick = results.find(x => x.country_code === countryCode);
    if (!pick && hintLower) pick = results.find(x => String(x.country || '').toLowerCase() === hintLower || String(x.admin1 || '').toLowerCase() === hintLower);
    if (!pick) pick = results[0];
    if (!pick) return null;
    const out = { name: pick.name, admin1: pick.admin1 || '', country: pick.country || '', cc: pick.country_code || '', lat: pick.latitude, lon: pick.longitude };
    geoCache.set(key, out);
    return out;
  } catch {
    return null;
  }
}

function haversineMiles(a, b) {
  const R = 3958.8;
  const rad = d => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function zoneForMiles(mi) {
  if (mi <= 150) return 2;
  if (mi <= 300) return 3;
  if (mi <= 600) return 4;
  if (mi <= 1000) return 5;
  if (mi <= 1400) return 6;
  if (mi <= 1800) return 7;
  return 8;
}

function groundDays(zone) {
  return { 2: [1, 2], 3: [2, 2], 4: [2, 3], 5: [3, 3], 6: [3, 4], 7: [4, 5], 8: [5, 5] }[zone];
}

function parseWeight(q) {
  const m = q.match(/(\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|lbs?|pounds?|oz|ounces?|g|grams?)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  const u = m[2].toLowerCase();
  let kg;
  if (/^(?:kg|kgs|kilogram)/.test(u)) kg = n;
  else if (/^(?:lb|pound)/.test(u)) kg = n * 0.45359237;
  else if (/^(?:oz|ounce)/.test(u)) kg = n * 0.0283495;
  else kg = n / 1000;
  return { kg, lb: kg / 0.45359237, text: m[0] };
}

function parseRoute(q) {
  const s = q.replace(/\s+/g, ' ');
  const m = s.match(/\bfrom\s+(.+?)\s+to\s+(.+?)(?=\s+(?:via|with|by|using|for|on|in|and\s+(?:when|how)|when|how)\b|[?.]?\s*$)/i)
    || s.match(/\b(.+?)\s*(?:->|→|to)\s*(.+?)(?=\s+(?:via|with|by|using|for)\b|[?.]?\s*$)/i);
  if (!m) return null;
  return { from: m[1].trim(), to: m[2].trim() };
}

function detectCarriers(q, intl) {
  const found = [];
  if (/fedex|federal express/i.test(q)) found.push('FedEx');
  if (/\bups\b/i.test(q)) found.push('UPS');
  if (/usps|postal service|priority mail|post office/i.test(q)) found.push('USPS');
  if (/\bdhl\b/i.test(q)) found.push('DHL');
  if (found.length) return found;
  return intl ? ['FedEx', 'UPS', 'DHL'] : ['FedEx', 'UPS', 'USPS'];
}

const money = (n, cur) => `${cur === 'EUR' ? '€' : '$'}${Number(n).toFixed(2)}`;
const roundTo = (n, step = 0.5) => Math.round(n / step) * step;

function domesticOptions(carriers, lb, zone) {
  const billLb = Math.max(1, Math.ceil(lb));
  const g = groundDays(zone);
  const days = a => (a[0] === a[1] ? `${a[0]}` : `${a[0]}-${a[1]}`);
  const zm = 1 + 0.1 * (zone - 2);
  const zmx = 1 + 0.07 * (zone - 2);
  const out = [];
  const add = (carrier, service, usd, d, note) => out.push({ carrier, service, est_usd: roundTo(usd), transit_business_days: d, note });
  for (const c of carriers) {
    if (c === 'FedEx') {
      add('FedEx', 'Ground / Home Delivery', (6.6 + 1.15 * billLb) * zm, days(g));
      add('FedEx', '2Day', (21 + 2.9 * billLb) * zmx, '2');
      add('FedEx', 'Standard Overnight', (39 + 4.4 * billLb) * zmx, '1');
    } else if (c === 'UPS') {
      add('UPS', 'Ground (residential Home delivery)', (6.8 + 1.15 * billLb) * zm, days(g));
      add('UPS', '2nd Day Air', (22 + 2.95 * billLb) * zmx, '2');
      add('UPS', 'Next Day Air Saver', (38 + 4.4 * billLb) * zmx, '1');
    } else if (c === 'USPS') {
      const gaDays = [Math.max(2, g[0]), Math.min(5, g[1] + 2)];
      add('USPS', 'Ground Advantage', (5.4 + 1.0 * billLb) * zm, days(gaDays));
      add('USPS', 'Priority Mail', (8.2 + 1.4 * billLb) * zm, zone <= 3 ? '1-2' : zone <= 6 ? '2-3' : '2-4');
      add('USPS', 'Priority Mail Express', (30 + 1.9 * billLb) * zmx, '1-2');
    }
  }
  return out;
}

function intlOptions(carriers, kg, distMi, cur) {
  const billKg = Math.max(0.5, Math.ceil(kg * 2) / 2);
  const band = distMi < 1000 ? 'regional' : distMi < 4500 ? 'long-haul' : 'far';
  const baseUsd = { regional: 72, 'long-haul': 150, far: 195 }[band];
  const wf = 0.55 + 0.09 * billKg;
  const fx = cur === 'EUR' ? 0.92 : 1;
  const expDays = { regional: '1-3', 'long-haul': '2-4', far: '3-5' }[band];
  const ecoDays = { regional: '2-4', 'long-haul': '4-6', far: '5-8' }[band];
  const out = [];
  const add = (carrier, service, mult, d) => {
    const mid = baseUsd * wf * mult * fx;
    out.push({ carrier, service, est_low: roundTo(mid * 0.8, 1), est_high: roundTo(mid * 1.2, 1), est_mid: roundTo(mid, 1), transit_business_days: d });
  };
  for (const c of carriers) {
    if (c === 'DHL') add('DHL', 'Express Worldwide', 1.0, expDays);
    if (c === 'FedEx') { add('FedEx', 'International Priority', 1.06, expDays); add('FedEx', 'International Economy', 0.74, ecoDays); }
    if (c === 'UPS') { add('UPS', 'Worldwide Express Saver', 0.97, expDays); add('UPS', 'Worldwide Expedited', 0.72, ecoDays); }
    if (c === 'USPS') add('USPS', 'Priority Mail International', 0.8, band === 'regional' ? '6-10' : '6-10');
  }
  return { options: out, band };
}

/**
 * The structured fields the intent contract exposes, derived from the options
 * this handler actually computed. Prose alone left ground_usd undefined, so a
 * caller checking a numeric rate saw nothing.
 */
export function structuredRates(options, currency, patterns = {}) {
  const groundRe = patterns.ground || /ground|home|economy|expedited|saver/i;
  const expressRe = patterns.express || /priority|express|overnight|next/i;
  const mid = (o) => (Number.isFinite(o.est_mid) ? o.est_mid : o.est_usd);
  const cheapest = (re) => [...options].filter((o) => re.test(o.service)).sort((a, b) => mid(a) - mid(b))[0];
  const ground = cheapest(groundRe);
  const express = cheapest(expressRe);
  const usd = currency === 'USD';
  return {
    ground_usd: usd && ground ? Math.round(mid(ground)) : null,
    express_usd: usd && express ? Math.round(mid(express)) : null,
    ground_service: ground ? `${ground.carrier} ${ground.service}` : null,
    express_service: express ? `${express.carrier} ${express.service}` : null,
    eta_days: ground ? ground.transit_business_days : null
  };
}

export async function shipRateAnswer(params = {}) {
  const q = clean(params.query || params.q || params.question || params.prompt || params.text);
  const routeFromParams = clean(params.origin) && clean(params.destination) ? { from: clean(params.origin), to: clean(params.destination) } : null;
  const route = routeFromParams || parseRoute(q);
  if (!route) return null;
  const [o, d] = await Promise.all([geocodePlace(route.from), geocodePlace(route.to)]);
  if (!o || !d) return null;
  const proseWeight = parseWeight(q);
  const weightParam = resolveShipWeight(params);
  if (!proseWeight && weightParam.invalid) return invalidShipWeightAnswer(weightParam.invalid);
  const w = proseWeight || (weightParam.kg != null ? { kg: weightParam.kg, lb: weightParam.kg / 0.45359237, text: `${weightParam.kg} kg` } : null);
  const assumed = !w;
  const kg = w ? w.kg : 5;
  const lb = kg / 0.45359237;
  const miles = haversineMiles(o, d);
  const intl = o.cc !== d.cc;
  const placeLabel = p => [p.name, p.cc === 'US' ? p.admin1 : p.country].filter(Boolean).join(', ');
  const carriers = detectCarriers(q, intl || o.cc !== 'US');
  const asOf = new Date().toISOString();
  const weightLabel = `${kg.toFixed(kg < 10 ? 1 : 0)} kg (${lb.toFixed(1)} lb)`;
  let options;
  let summary;
  let verdict;
  let extra = {};
  if (!intl && o.cc === 'US') {
    const zone = zoneForMiles(miles);
    options = domesticOptions(carriers.filter(c => c !== 'DHL'), lb, zone);
    if (!options.length) options = domesticOptions(['FedEx', 'UPS', 'USPS'], lb, zone);
    const lines = options.map(x => `${x.carrier} ${x.service} ≈ ${money(x.est_usd, 'USD')}, ${x.transit_business_days} business day${x.transit_business_days === '1' ? '' : 's'}`);
    const cheapest = [...options].sort((a, b) => a.est_usd - b.est_usd)[0];
    const ground = options.filter(x => /ground|home/i.test(x.service));
    const byCarrier = carriers.filter(c => c !== 'DHL').map(c => {
      const g = options.find(x => x.carrier === c && (/ground|home/i.test(x.service)));
      return g ? `${c} ${g.service.split(' (')[0].split(' / ')[0]} ≈ ${money(g.est_usd, 'USD')} (${g.transit_business_days} business days)` : null;
    }).filter(Boolean);
    summary = `Shipping ${weightLabel} from ${placeLabel(o)} to ${placeLabel(d)} (about ${Math.round(miles)} miles, carrier Zone ${zone}): ${byCarrier.join('; ')}. `
      + `All options: ${lines.join('; ')}. Cheapest: ${cheapest.carrier} ${cheapest.service} ≈ ${money(cheapest.est_usd, 'USD')}. Fastest: next-business-day services (${options.filter(x => x.transit_business_days === '1').map(x => `${x.carrier} ${x.service}`).join(', ')}). `
      + `These are estimates built from published retail list-rate structures by zone and weight (billable ${Math.max(1, Math.ceil(lb))} lb), not live carrier quotes: negotiated, residential, fuel and peak surcharges change the final price, and the transit days are the carriers' typical business-day windows for this zone.${assumed ? ' No weight was given, so 5 kg was assumed.' : ''}`;
    verdict = `Cheapest ${cheapest.carrier} ${cheapest.service} ~${money(cheapest.est_usd, 'USD')}`;
    extra = { zone, ground_only: ground.map(x => x.carrier + ' ' + x.service), ...structuredRates(options, 'USD', { ground: /ground|home/i }) };
    options = options.map(x => ({ ...x, est_usd: x.est_usd }));
  } else {
    const cur = EUR_COUNTRIES.has(o.cc) ? 'EUR' : 'USD';
    const r = intlOptions(carriers, kg, miles, cur);
    options = r.options;
    const lines = options.map(x => `${x.carrier} ${x.service} ≈ ${money(x.est_low, cur)}-${money(x.est_high, cur)} (mid ${money(x.est_mid, cur)}), ${x.transit_business_days} business days`);
    const cheapest = [...options].sort((a, b) => a.est_mid - b.est_mid)[0];
    summary = `Shipping ${weightLabel} from ${placeLabel(o)} to ${placeLabel(d)} (${Math.round(miles)} miles, ${r.band} lane, ${intl ? 'international' : 'domestic'}): ${lines.join('; ')}. `
      + `Cheapest: ${cheapest.carrier} ${cheapest.service} ≈ ${money(cheapest.est_mid, cur)}; fastest: express services at ${options.find(x => /express|priority/i.test(x.service))?.transit_business_days || r.band} business days. `
      + `Price ranges are estimates from published list-rate structures by lane and weight (not live carrier quotes); customs clearance, fuel and remote-area surcharges and negotiated discounts change the final price.${assumed ? ' No weight was given, so 5 kg was assumed.' : ''}`;
    verdict = `Cheapest ${cheapest.carrier} ${cheapest.service} ~${money(cheapest.est_mid, cur)}`;
    extra = { lane: r.band, currency: cur, ...structuredRates(options, cur) };
  }
  return {
    ok: true,
    found: true,
    intent: 'SHIP_RATE_ETA_GENERAL',
    verdict,
    origin: placeLabel(o),
    destination: placeLabel(d),
    weight_kg: Number(kg.toFixed(2)),
    distance_miles: Math.round(miles),
    international: intl,
    carriers,
    options,
    ...extra,
    estimate_basis: 'published list-rate structure estimate, not a live carrier quote',
    confidence: 0.8,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    source: 'Zone/lane list-rate model + Open-Meteo geocoding',
    as_of: asOf
  };
}
