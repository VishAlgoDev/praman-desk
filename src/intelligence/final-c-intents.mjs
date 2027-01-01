/**
 * Final sprint (agent C) answer engines used by catalog-expansion-intents.mjs:
 * date-ranged storm risk, flight/airport travel disruption, dated FRED loan rates,
 * described-scenario fraud heuristics, cross-chain finality, hashprice payout methods.
 * Keyless public sources only; every fetch is bounded by AbortSignal.timeout.
 */

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)' };

function cleanStr(v) {
  return String(v || '').trim();
}

function pack(intent, verdict, confidence, summary, extra = {}) {
  return {
    ok: true,
    intent,
    verdict,
    confidence,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    as_of: new Date().toISOString(),
    ...extra
  };
}

// ---------------------------------------------------------------------------
// Date parsing helpers
// ---------------------------------------------------------------------------
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}

function mkIso(y, m, d) {
  const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (Number.isNaN(dt.getTime()) || dt.getUTCDate() !== Number(d)) return null;
  return isoDay(dt);
}

/** Return all explicit calendar dates in text (ISO, "Sep 29, 2024", "29 September 2024"), in order of appearance. */
export function extractDates(text) {
  const s = cleanStr(text);
  const found = [];
  for (const m of s.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) {
    const iso = mkIso(m[1], m[2], m[3]);
    if (iso) found.push({ idx: m.index, iso });
  }
  for (const m of s.matchAll(new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi'))) {
    const iso = mkIso(m[3], MONTHS[m[1].toLowerCase().slice(0, m[1].toLowerCase().startsWith('sept') ? 4 : 3)] || MONTHS[m[1].toLowerCase().slice(0, 3)], m[2]);
    if (iso) found.push({ idx: m.index, iso });
  }
  for (const m of s.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE}\\.?,?\\s+(\\d{4})\\b`, 'gi'))) {
    const iso = mkIso(m[3], MONTHS[m[2].toLowerCase().slice(0, 3)], m[1]);
    if (iso) found.push({ idx: m.index, iso });
  }
  return found.sort((a, b) => a.idx - b.idx).map(f => f.iso);
}

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDay(d);
}

/** Resolve a requested date window from text; null when no time window is stated. */
export function resolveDateWindow(text) {
  const s = cleanStr(text).toLowerCase();
  const today = isoDay(new Date());
  const dates = extractDates(text);
  if (dates.length >= 2) {
    const [a, b] = [dates[0], dates[1]].sort();
    return { start: a, end: b, explicit: true };
  }
  if (dates.length === 1) return { start: dates[0], end: dates[0], explicit: true };
  let m;
  if ((m = s.match(/\b(?:next|coming|upcoming)\s+(\d{1,2})\s+days?\b/))) return { start: today, end: addDays(today, Math.min(15, Number(m[1]))), explicit: false };
  if ((m = s.match(/\b(?:last|past|previous)\s+(\d{1,2})\s+days?\b/))) return { start: addDays(today, -Number(m[1])), end: today, explicit: false };
  if (/\b(?:next|this|coming)\s+week\b/.test(s)) return { start: today, end: addDays(today, 7), explicit: false };
  if (/\b(?:last|past|previous)\s+week\b/.test(s)) return { start: addDays(today, -7), end: today, explicit: false };
  if (/\bweekend\b/.test(s)) {
    const dow = new Date().getUTCDay();
    const toSat = (6 - dow + 7) % 7;
    return { start: addDays(today, toSat), end: addDays(today, toSat + 1), explicit: false };
  }
  if (/\btomorrow\b/.test(s)) return { start: addDays(today, 1), end: addDays(today, 1), explicit: false };
  if (/\byesterday\b/.test(s)) return { start: addDays(today, -1), end: addDays(today, -1), explicit: false };
  if (/\btonight|today\b/.test(s)) return { start: today, end: today, explicit: false };
  return null;
}

// ---------------------------------------------------------------------------
// 1. STORM_ALERT_GENERAL — date-ranged storm / cyclone risk
// ---------------------------------------------------------------------------
const STORM_GUST_KMH = 75; // Beaufort 9 (strong gale/storm) gust threshold
const GALE_GUST_KMH = 62; // Beaufort 8 gale
const SEVERE_GUST_KMH = 103; // Beaufort 11 violent storm

function samplePoints(geo) {
  const lat = Number(geo.latitude);
  const lon = Number(geo.longitude);
  const fc = String(geo.feature_code || '');
  const pts = [{ label: geo.name || 'centre', lat, lon }];
  if (/^PCL/.test(fc) || /^ADM1/.test(fc)) {
    const dLat = /^PCL/.test(fc) ? 2.2 : 0.9;
    const dLon = /^PCL/.test(fc) ? 3.0 : 1.2;
    pts.push(
      { label: 'north', lat: lat + dLat, lon },
      { label: 'south', lat: lat - dLat, lon },
      { label: 'west', lat, lon: lon - dLon },
      { label: 'east', lat, lon: lon + dLon }
    );
  }
  return pts.map(p => ({ ...p, lat: Math.max(-89, Math.min(89, p.lat)), lon: ((p.lon + 540) % 360) - 180 }));
}

function cycloneNote(geo) {
  const lat = Math.abs(Number(geo.latitude));
  const place = geo.country && /^PCL/.test(String(geo.feature_code || '')) ? geo.country : (geo.name || 'this location');
  if (lat >= 40) {
    return `Tropical cyclones (hurricanes/typhoons) do not form over ${place}; at ${lat.toFixed(0)}° latitude the relevant hazard is extratropical windstorms, which this check measures via peak gusts.`;
  }
  if (lat >= 35) {
    return `${place} is at the poleward edge of tropical-cyclone tracks; only remnant/extratropical systems usually reach it. The peak gusts here show whether any such system affected the period.`;
  }
  return `${place} lies in a tropical-cyclone basin; the gust and thunderstorm data here capture any system affecting the period, but named-storm status should be confirmed with NHC/JTWC/IMD advisories.`;
}

const WMO_TEXT = { 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with heavy hail', 65: 'heavy rain', 82: 'violent rain showers', 75: 'heavy snow', 86: 'heavy snow showers' };

async function fetchDailyStorm(points, start, end, archive) {
  const host = archive ? 'https://archive-api.open-meteo.com/v1/archive' : 'https://api.open-meteo.com/v1/forecast';
  const url = `${host}?latitude=${points.map(p => p.lat.toFixed(3)).join(',')}&longitude=${points.map(p => p.lon.toFixed(3)).join(',')}`
    + `&start_date=${start}&end_date=${end}&daily=wind_gusts_10m_max,wind_speed_10m_max,precipitation_sum,weather_code&timezone=UTC`;
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(4500) });
  if (!r.ok) return null;
  const j = await r.json();
  return Array.isArray(j) ? j : [j];
}

/**
 * @param {object} params request params
 * @param {{geocode: Function, extractLoc: Function, current: Function}} deps
 */
export async function stormRiskAnswer(params, deps) {
  const q = cleanStr(params.query || params.q || params.question || params.prompt || params.text);
  const asked = resolveDateWindow(`${q} ${cleanStr(params.date || '')} ${cleanStr(params.start_date || '')} ${cleanStr(params.end_date || '')}`);
  // No time window asked: answer for the next 24-48 h and merge live alerts (NWS for US points).
  const todayIso = isoDay(new Date());
  const window = asked || { start: todayIso, end: addDays(todayIso, 1), explicit: false, nowcast: true };
  const touchesNow = window.end >= addDays(todayIso, -1);
  const currentP = touchesNow ? deps.current(params).catch(() => null) : Promise.resolve(null);
  const out = await rangedStorm(params, q, window, deps).catch(() => null);
  const current = await currentP;
  if (!out) return window.nowcast ? current : null;
  if (current?.ok) {
    out.wind_kmh = current.wind_kmh;
    out.wmo_code = current.wmo_code;
    out.alerts = current.alerts || [];
    if (out.alerts.length) {
      const alertTxt = `Official alerts in effect now: ${out.alerts.map(a => `${a.event} (${a.severity})`).join('; ')} (US National Weather Service).`;
      const stormy = out.alerts.some(a => /hurricane|tropical|storm|tornado|thunderstorm|wind|gale|blizzard/i.test(a.event || ''));
      if (stormy && !/storm/i.test(out.verdict)) out.verdict = 'Storm alert active';
      out.active_alert = out.active_alert || stormy;
      for (const k of ['summary', 'explanation', 'reason', 'answer']) out[k] = stormy ? `${out.verdict}: ${alertTxt} ${out[k]}` : `${out[k]} ${alertTxt}`;
    }
  }
  return out;
}

async function rangedStorm(params, q, window, deps) {
  const rawLoc = cleanStr(params.location || params.city || params.area || params.region);
  const loc = rawLoc || deps.extractLoc(q);
  if (!loc) return null;
  const geo = await deps.geocode(loc);
  if (!geo) return null;
  const today = isoDay(new Date());
  let { start, end } = window;
  const notes = [];
  const maxFuture = addDays(today, 15);
  if (start > maxFuture) {
    const msg = `Storm risk for ${loc} from ${start} to ${end} cannot be assessed yet: it is beyond the 16-day weather-forecast horizon (latest forecast day ${maxFuture}). Climatologically, ${cycloneNote(geo)}`;
    return pack('STORM_ALERT_GENERAL', 'Beyond forecast horizon', 0.4, msg, { location: loc, start_date: start, end_date: end });
  }
  if (end > maxFuture) {
    notes.push(`forecast only extends to ${maxFuture}`);
    end = maxFuture;
  }
  const archive = end < addDays(today, -5);
  if (!archive && start < addDays(today, -90)) {
    notes.push(`recent-forecast data starts ${addDays(today, -90)}`);
    start = addDays(today, -90);
  }
  const points = samplePoints(geo);
  let data = null;
  try {
    data = await fetchDailyStorm(points, start, end, archive);
  } catch {
    data = null;
  }
  if (!data || !data.length || !data[0]?.daily?.time) return null;
  const days = data[0].daily.time;
  let peak = { gust: -1 };
  let maxWind = -1;
  let maxPrecip = { mm: -1 };
  const thunderDays = new Set();
  const stormDays = new Set();
  const galeDays = new Set();
  let precipTotal = 0;
  data.forEach((p, pi) => {
    const d = p.daily || {};
    days.forEach((day, di) => {
      const g = Number(d.wind_gusts_10m_max?.[di]);
      const w = Number(d.wind_speed_10m_max?.[di]);
      const pr = Number(d.precipitation_sum?.[di]);
      const c = Number(d.weather_code?.[di]);
      if (Number.isFinite(g) && g > peak.gust) peak = { gust: g, day, point: points[pi] };
      if (Number.isFinite(w) && w > maxWind) maxWind = w;
      if (Number.isFinite(pr) && pr > maxPrecip.mm) maxPrecip = { mm: pr, day, point: points[pi] };
      // The window total comes from the first sample point only, so overlapping points are not
      // counted twice.
      if (pi === 0 && Number.isFinite(pr)) precipTotal += pr;
      if (c >= 95) thunderDays.add(`${day}${WMO_TEXT[c] && c !== 95 ? ` (${WMO_TEXT[c]})` : ''}`);
      if (g >= STORM_GUST_KMH) stormDays.add(day);
      else if (g >= GALE_GUST_KMH) galeDays.add(day);
    });
  });
  if (peak.gust < 0) return null;
  const hail = [...thunderDays].some(t => /hail/.test(t));
  const verdict = (peak.gust >= SEVERE_GUST_KMH || (hail && peak.gust >= STORM_GUST_KMH))
    ? 'Severe storm'
    : (peak.gust >= STORM_GUST_KMH || thunderDays.size)
    ? 'Storm risk'
    : peak.gust >= GALE_GUST_KMH
    ? 'Gale risk (no storm)'
    : 'No storm';
  const label = /^PCL/.test(String(geo.feature_code || '')) ? (geo.country || geo.name) : [geo.name, geo.admin1, geo.country].filter(Boolean).join(', ');
  const tense = archive ? 'recorded' : (start >= today || window.nowcast ? 'forecast' : 'observed/forecast');
  const range = window.nowcast ? `over the next 48 hours (${start} to ${end} UTC)` : start === end ? `on ${start}` : `from ${start} to ${end}`;
  const where = peak.point && points.length > 1 ? ` (${peak.point.label} sample point ${peak.point.lat.toFixed(1)}°, ${peak.point.lon.toFixed(1)}°)` : '';
  const lead = verdict === 'No storm'
    ? (archive
      ? `No storm: ${label} had no storm-force winds or thunderstorms ${range}, so the storm risk for that period was low.`
      : `No storm: no storm-force winds or thunderstorms are ${tense} for ${label} ${range}, so the storm risk is low.`)
    : verdict === 'Gale risk (no storm)'
    ? `No storm, but gale-force gusts: ${label} ${tense} gusts of ${GALE_GUST_KMH}-${STORM_GUST_KMH - 1} km/h on ${[...galeDays].join(', ')} ${range}, below the ${STORM_GUST_KMH} km/h storm threshold.`
    : `${verdict}: ${label} ${tense} ${stormDays.size ? `storm-force gusts (>= ${STORM_GUST_KMH} km/h) on ${[...stormDays].join(', ')}` : ''}${stormDays.size && thunderDays.size ? ' and ' : ''}${thunderDays.size ? `thunderstorms on ${[...thunderDays].join(', ')}` : ''} ${range}.`;
  const evidence = `Peak gust ${peak.gust.toFixed(1)} km/h on ${peak.day}${where}; max sustained wind ${maxWind.toFixed(1)} km/h; wettest day ${maxPrecip.day} with ${maxPrecip.mm.toFixed(1)} mm. Thresholds: gale >= ${GALE_GUST_KMH} km/h, storm >= ${STORM_GUST_KMH} km/h, severe >= ${SEVERE_GUST_KMH} km/h gusts or thunderstorm codes 95-99.`;
  const src = archive ? 'Open-Meteo ERA5 historical archive' : 'Open-Meteo forecast';
  const summary = `${lead} ${cycloneNote(geo)} ${evidence} Sampled ${points.length} point${points.length > 1 ? 's' : ''} across ${label}${notes.length ? `; note: ${notes.join('; ')}` : ''}. Source: ${src} (daily wind gusts, wind speed, precipitation, WMO weather codes).`.replace(/\s+/g, ' ');
  return pack('STORM_ALERT_GENERAL', verdict, archive ? 0.9 : 0.8, summary, {
    location: label,
    country_code: geo.country_code || null,
    start_date: start,
    end_date: end,
    storm_risk: verdict !== 'No storm' && verdict !== 'Gale risk (no storm)',
    active_alert: verdict === 'Storm risk' || verdict === 'Severe storm',
    // Peak gust as a percentage of the storm threshold, capped at 100. It is a stated function of
    // the measured gust, not a forecast probability, and it makes two locations comparable.
    risk_score: Math.min(100, Math.round((peak.gust / STORM_GUST_KMH) * 100)),
    risk_score_basis: `peak gust ${peak.gust.toFixed(1)} km/h as a percentage of the ${STORM_GUST_KMH} km/h storm threshold`,
    risk_level: verdict,
    precipitation_mm: Number(precipTotal.toFixed(1)),
    window: `${start}/${end}`,
    max_gust_kmh: Number(peak.gust.toFixed(1)),
    max_gust_date: peak.day,
    max_wind_kmh: Number(maxWind.toFixed(1)),
    storm_days: [...stormDays],
    gale_days: [...galeDays],
    thunderstorm_days: [...thunderDays],
    tropical_cyclone_possible: Math.abs(Number(geo.latitude)) < 35,
    sample_points: points.length,
    source: src
  });
}

// ---------------------------------------------------------------------------
// 2. TRAVEL_DISRUPTION_GENERAL — flight / airport disruption context
// ---------------------------------------------------------------------------
const AIRLINES = {
  UA: 'United', AA: 'American', DL: 'Delta', WN: 'Southwest', B6: 'JetBlue', AS: 'Alaska', NK: 'Spirit', F9: 'Frontier', HA: 'Hawaiian', G4: 'Allegiant', SY: 'Sun Country',
  AC: 'Air Canada', WS: 'WestJet', BA: 'British Airways', VS: 'Virgin Atlantic', LH: 'Lufthansa', AF: 'Air France', KL: 'KLM', IB: 'Iberia', EI: 'Aer Lingus', LX: 'SWISS', OS: 'Austrian',
  SK: 'SAS', AY: 'Finnair', TK: 'Turkish Airlines', EK: 'Emirates', QR: 'Qatar Airways', EY: 'Etihad', SQ: 'Singapore Airlines', CX: 'Cathay Pacific', JL: 'Japan Airlines', NH: 'ANA',
  QF: 'Qantas', NZ: 'Air New Zealand', AI: 'Air India', '6E': 'IndiGo', UK: 'Vistara', AM: 'Aeromexico', LA: 'LATAM', AV: 'Avianca', CM: 'Copa', FR: 'Ryanair', U2: 'easyJet', W6: 'Wizz Air', KE: 'Korean Air', OZ: 'Asiana', CA: 'Air China', MU: 'China Eastern', CZ: 'China Southern'
};
const AIRLINE_NAMES = Object.entries(AIRLINES).map(([code, name]) => ({ code, re: new RegExp(`\\b${name.replace(/\s+/g, '\\s+')}(?:\\s+airlines?|\\s+air\\s*lines)?\\b`, 'i') }));

// [IATA, ICAO, name, city aliases]
const AIRPORTS = [
  ['ATL', 'KATL', 'Atlanta Hartsfield-Jackson', ['atlanta']], ['LAX', 'KLAX', 'Los Angeles Intl', ['los angeles']], ['ORD', 'KORD', "Chicago O'Hare", ['chicago', "o'hare", 'ohare']],
  ['MDW', 'KMDW', 'Chicago Midway', ['midway']], ['DFW', 'KDFW', 'Dallas/Fort Worth', ['dallas', 'fort worth', 'dfw']], ['DAL', 'KDAL', 'Dallas Love Field', ['love field']],
  ['DEN', 'KDEN', 'Denver Intl', ['denver']], ['JFK', 'KJFK', 'New York JFK', ['new york', 'nyc', 'jfk']], ['LGA', 'KLGA', 'New York LaGuardia', ['laguardia']], ['EWR', 'KEWR', 'Newark Liberty', ['newark']],
  ['SFO', 'KSFO', 'San Francisco Intl', ['san francisco']], ['OAK', 'KOAK', 'Oakland Intl', ['oakland']], ['SJC', 'KSJC', 'San Jose Intl', ['san jose']], ['SEA', 'KSEA', 'Seattle-Tacoma', ['seattle']],
  ['LAS', 'KLAS', 'Las Vegas Harry Reid', ['las vegas']], ['MCO', 'KMCO', 'Orlando Intl', ['orlando']], ['MIA', 'KMIA', 'Miami Intl', ['miami']], ['FLL', 'KFLL', 'Fort Lauderdale', ['fort lauderdale']],
  ['CLT', 'KCLT', 'Charlotte Douglas', ['charlotte']], ['PHX', 'KPHX', 'Phoenix Sky Harbor', ['phoenix']], ['IAH', 'KIAH', 'Houston Bush Intercontinental', ['houston']], ['HOU', 'KHOU', 'Houston Hobby', ['hobby']],
  ['BOS', 'KBOS', 'Boston Logan', ['boston']], ['MSP', 'KMSP', 'Minneapolis-St Paul', ['minneapolis', 'st paul']], ['DTW', 'KDTW', 'Detroit Metro', ['detroit']], ['PHL', 'KPHL', 'Philadelphia Intl', ['philadelphia']],
  ['IAD', 'KIAD', 'Washington Dulles', ['dulles', 'washington']], ['DCA', 'KDCA', 'Washington Reagan National', ['reagan']], ['BWI', 'KBWI', 'Baltimore/Washington', ['baltimore']],
  ['SLC', 'KSLC', 'Salt Lake City', ['salt lake city', 'salt lake']], ['SAN', 'KSAN', 'San Diego Intl', ['san diego']], ['TPA', 'KTPA', 'Tampa Intl', ['tampa']], ['PDX', 'KPDX', 'Portland Intl', ['portland']],
  ['HNL', 'PHNL', 'Honolulu', ['honolulu']], ['AUS', 'KAUS', 'Austin-Bergstrom', ['austin']], ['BNA', 'KBNA', 'Nashville', ['nashville']], ['MSY', 'KMSY', 'New Orleans', ['new orleans']],
  ['STL', 'KSTL', 'St Louis Lambert', ['st louis', 'st. louis']], ['RDU', 'KRDU', 'Raleigh-Durham', ['raleigh']], ['SNA', 'KSNA', 'Orange County John Wayne', ['orange county', 'santa ana']], ['ANC', 'PANC', 'Anchorage', ['anchorage']],
  ['YYZ', 'CYYZ', 'Toronto Pearson', ['toronto']], ['YVR', 'CYVR', 'Vancouver', ['vancouver']], ['YUL', 'CYUL', 'Montreal Trudeau', ['montreal']], ['MEX', 'MMMX', 'Mexico City', ['mexico city']],
  ['LHR', 'EGLL', 'London Heathrow', ['london', 'heathrow']], ['LGW', 'EGKK', 'London Gatwick', ['gatwick']], ['CDG', 'LFPG', 'Paris Charles de Gaulle', ['paris']], ['FRA', 'EDDF', 'Frankfurt', ['frankfurt']],
  ['MUC', 'EDDM', 'Munich', ['munich']], ['AMS', 'EHAM', 'Amsterdam Schiphol', ['amsterdam']], ['MAD', 'LEMD', 'Madrid Barajas', ['madrid']], ['BCN', 'LEBL', 'Barcelona', ['barcelona']], ['FCO', 'LIRF', 'Rome Fiumicino', ['rome']],
  ['ZRH', 'LSZH', 'Zurich', ['zurich']], ['DUB', 'EIDW', 'Dublin', ['dublin']], ['IST', 'LTFM', 'Istanbul', ['istanbul']], ['DXB', 'OMDB', 'Dubai', ['dubai']], ['DOH', 'OTHH', 'Doha Hamad', ['doha']],
  ['DEL', 'VIDP', 'Delhi Indira Gandhi', ['delhi', 'new delhi']], ['BOM', 'VABB', 'Mumbai', ['mumbai', 'bombay']], ['BLR', 'VOBL', 'Bengaluru', ['bangalore', 'bengaluru']], ['SIN', 'WSSS', 'Singapore Changi', ['singapore']],
  ['HKG', 'VHHH', 'Hong Kong', ['hong kong']], ['NRT', 'RJAA', 'Tokyo Narita', ['narita']], ['HND', 'RJTT', 'Tokyo Haneda', ['tokyo', 'haneda']], ['ICN', 'RKSI', 'Seoul Incheon', ['seoul']], ['SYD', 'YSSY', 'Sydney', ['sydney']]
];
const AIRPORT_BY_IATA = new Map(AIRPORTS.map(a => [a[0], a]));

function findAirportAt(text) {
  const s = cleanStr(text);
  const hits = [];
  for (const a of AIRPORTS) {
    const iata = new RegExp(`\\b${a[0]}\\b`).exec(s);
    if (iata) hits.push({ idx: iata.index, a });
    const icao = new RegExp(`\\b${a[1]}\\b`).exec(s);
    if (icao) hits.push({ idx: icao.index, a });
    for (const alias of a[3]) {
      const m = new RegExp(`\\b${alias.replace(/[.']/g, c => `\\${c}`)}\\b`, 'i').exec(s);
      if (m) hits.push({ idx: m.index, a, len: alias.length });
    }
  }
  // prefer longer alias matches at the same start (e.g. "san francisco" over a substring)
  hits.sort((x, y) => x.idx - y.idx || (y.len || 3) - (x.len || 3));
  const out = [];
  for (const h of hits) if (!out.some(o => o[0] === h.a[0])) out.push(h.a);
  return out;
}

export function parseFlightRequest(params) {
  const q = cleanStr(params.query || params.q || params.question || params.prompt || params.text);
  const rf = cleanStr(params.route_or_flight || params.flight || params.flight_number || '');
  const all = `${rf} ${q} ${cleanStr(params.airport || '')} ${cleanStr(params.origin || '')} ${cleanStr(params.destination || '')}`;
  let flight = null;
  const fm = all.match(/\b([A-Z][A-Z0-9]|[0-9][A-Z])\s?(\d{1,4})\b/g) || [];
  for (const cand of fm) {
    const m = cand.match(/^([A-Z][A-Z0-9]|[0-9][A-Z])\s?(\d{1,4})$/);
    if (m && (AIRLINES[m[1]] || /\bflight\b/i.test(all))) {
      flight = { code: `${m[1]}${m[2]}`, airline: AIRLINES[m[1]] || null, carrier: m[1] };
      break;
    }
  }
  if (!flight) {
    const nm = all.match(/\bflight\s+(?:no\.?\s*|number\s*)?#?\s*(\d{1,4})\b/i);
    const al = AIRLINE_NAMES.find(x => x.re.test(all));
    if (nm && al) flight = { code: `${al.code}${nm[1]}`, airline: AIRLINES[al.code], carrier: al.code };
  }
  let origin = null;
  let destination = null;
  const fromM = all.match(/\bfrom\s+(.+?)(?=\s+(?:to|into|for|->|→)\s+|[?.,;]|$)/i);
  const toM = all.match(/\b(?:to|into|->|→)\s+(.+?)(?=\s+(?:this|today|tonight|tomorrow|on|at|in|departing|arriving|leaving|around|later|now)\b|[?.,;]|$)/i);
  if (fromM) origin = findAirportAt(fromM[1])[0] || null;
  if (toM) destination = findAirportAt(toM[1])[0] || null;
  const mentioned = findAirportAt(all);
  if (!origin && !destination && mentioned.length >= 2) [origin, destination] = mentioned;
  const airports = [origin, destination, ...mentioned].filter(Boolean).filter((a, i, arr) => arr.findIndex(b => b[0] === a[0]) === i).slice(0, 3);
  return { q, flight, origin, destination, airports };
}

function parseFaaXml(xml) {
  const out = [];
  for (const blk of String(xml || '').split('<Delay_type>').slice(1)) {
    const typeName = (blk.match(/<Name>([^<]+)<\/Name>/) || [])[1] || '';
    for (const rec of blk.matchAll(/<(Ground_Delay|Program|Delay|Airport)>([\s\S]*?)<\/\1>/g)) {
      const body = rec[2];
      const get = (t) => (body.match(new RegExp(`<${t}[^>]*>([^<]*)</${t}>`)) || [])[1] || null;
      const adType = (body.match(/<Arrival_Departure Type="([^"]+)"/) || [])[1] || null;
      out.push({
        type: typeName,
        airport: get('ARPT'),
        reason: get('Reason'),
        avg: get('Avg'),
        min: get('Min'),
        max: get('Max'),
        trend: get('Trend'),
        end_time: get('End_Time'),
        reopen: get('Reopen'),
        direction: adType
      });
    }
  }
  return out;
}

function faaText(e) {
  if (/ground delay/i.test(e.type)) return `FAA Ground Delay Program for arrivals into ${e.airport} (${e.reason || 'reason n/a'}; average delay ${e.avg || 'n/a'}, max ${e.max || 'n/a'})`;
  if (/ground stop/i.test(e.type)) return `FAA Ground Stop for ${e.airport} (${e.reason || 'reason n/a'}${e.end_time ? `; until ${e.end_time}` : ''})`;
  if (/closure/i.test(e.type)) return `${e.airport} closure (${e.reason || ''}; reopens ${e.reopen || 'n/a'})`;
  return `${e.direction || 'General'} delays at ${e.airport} of ${e.min || '?'}-${e.max || '?'} (${e.reason || 'reason n/a'}${e.trend ? `, ${e.trend.toLowerCase()}` : ''})`;
}

const WX_CODES = { RA: 'rain', SN: 'snow', DZ: 'drizzle', TS: 'thunderstorm', BR: 'mist', FG: 'fog', HZ: 'haze', GR: 'hail', FZ: 'freezing', SH: 'showers', PL: 'ice pellets', GS: 'small hail', SQ: 'squalls', FU: 'smoke' };
function metarText(m) {
  if (!m) return null;
  const wx = cleanStr(m.wxString).split(/\s+/).filter(Boolean).map(tok => {
    const inten = tok.startsWith('-') ? 'light ' : tok.startsWith('+') ? 'heavy ' : '';
    const codes = tok.replace(/^[-+]|^VC/, '').match(/.{2}/g) || [];
    return `${inten}${codes.map(c => WX_CODES[c] || c).join(' ')}`;
  }).join(', ');
  const ceil = (m.clouds || []).find(c => /BKN|OVC|VV/.test(c.cover));
  const wind = m.wspd != null ? `wind ${m.wdir ?? 'VRB'}° at ${m.wspd} kt${m.wgst ? ` gusting ${m.wgst} kt` : ''}` : 'wind n/a';
  const parts = [
    m.temp != null ? `${m.temp}°C` : null,
    wind,
    m.visib != null ? `visibility ${m.visib} SM` : null,
    wx || null,
    ceil ? `ceiling ${ceil.cover} ${ceil.base} ft` : 'no low ceiling',
    m.fltCat ? `${m.fltCat} conditions` : null
  ].filter(Boolean);
  return parts.join(', ');
}

function metarSevere(m) {
  if (!m) return false;
  return /LIFR|IFR/.test(String(m.fltCat || '')) || Number(m.wgst || 0) >= 35 || /TS|FZ|\+SN|GR/.test(String(m.wxString || ''));
}

function routeEndpoints(params, q) {
  const rf = cleanStr(params.route_or_flight || params.route || '');
  const stop = '(?=\\s+(?:today|tonight|tomorrow|this|on|now|right|later|by|via|due)\\b|[?.,;!]|$)';
  for (const s of [rf, q]) {
    if (!s) continue;
    let m = s.match(new RegExp(`\\bbetween\\s+(.+?)\\s+and\\s+(.+?)${stop}`, 'i'))
      || s.match(new RegExp(`\\bfrom\\s+(.+?)\\s+to\\s+(.+?)${stop}`, 'i'))
      || (s === rf ? s.match(/^(.+?)(?:\s+to\s+|\s*->\s*|\s*→\s*|\s+[-–]\s+)(.+)$/i) : null);
    if (m) {
      const clean = (x) => cleanStr(x).replace(/\b(?:trains?|rail|services?|the|by|car|road|bus|ferry)\b/gi, ' ').replace(/\s+/g, ' ').trim();
      const a = clean(m[1]);
      const b = clean(m[2]);
      if (a && b && a.length <= 60 && b.length <= 60) return [a, b];
    }
  }
  return null;
}

async function routeWeatherAnswer(params, req, deps) {
  const ends = routeEndpoints(params, req.q);
  if (!ends) return null;
  const checks = await Promise.all(ends.map(loc => deps.storm({ location: loc }).catch(() => null)));
  if (checks.some(c => !c || !c.ok)) return null;
  const bad = checks.filter(c => c.active_alert || (c.wind_kmh != null && c.wind_kmh >= 55));
  const verdict = bad.length ? 'Weather disruption possible' : 'No weather disruption';
  const parts = checks.map(c => `${c.location}: ${c.alerts?.length ? `alerts ${c.alerts.map(a => a.event).join(', ')}` : 'no active storm alerts'}, wind ${c.wind_kmh ?? 'n/a'} km/h, WMO code ${c.wmo_code ?? 'n/a'}`);
  const lead = bad.length
    ? `${verdict}: severe weather at ${bad.map(c => c.location).join(' and ')} could disrupt travel between ${ends[0]} and ${ends[1]}.`
    : `${verdict}: no storm alerts or high winds at either end of the ${ends[0]} to ${ends[1]} route right now.`;
  const summary = `${lead} Live operator status (cancellations, strikes, engineering works) is not available from our public sources, so check the operator before travelling. ${parts.join('; ')}. Source: Open-Meteo current weather${checks.some(c => c.country_code === 'US') ? ' + NWS alerts' : ''}.`;
  return pack('TRAVEL_DISRUPTION_GENERAL', verdict, 0.7, summary, {
    route: `${ends[0]} to ${ends[1]}`,
    disrupted: bad.length > 0,
    endpoints: checks.map(c => ({ location: c.location, active_alert: c.active_alert, wind_kmh: c.wind_kmh, wmo_code: c.wmo_code })),
    location: `${ends[0]} to ${ends[1]}`,
    source: 'Open-Meteo + NWS alerts'
  });
}

/**
 * @param {object} params
 * @param {{legacy: Function, geocode?: Function, storm?: Function}} deps legacy weather-only check for non-flight, non-airport prompts
 */
export async function travelDisruptionAnswer(params, deps) {
  const req = parseFlightRequest(params);
  const groundMode = !req.flight && /\b(?:trains?|rail|eurostar|amtrak|metro|subway|road|highway|motorway|interstate|traffic|drive|driving|ferry|ferries|bus|coach)\b/i.test(req.q) && !/\b(?:flights?|airports?|airline)\b/i.test(req.q);
  if (groundMode || (!req.flight && !req.airports.length)) {
    const routed = deps.storm ? await routeWeatherAnswer(params, req, deps).catch(() => null) : null;
    return routed || deps.legacy(params);
  }
  const icaos = req.airports.map(a => a[1]);
  // Open-Meteo current weather in parallel, used when aviationweather.gov is slow (latency varies 2-7 s).
  const meteoFallback = Promise.all(req.airports.map(async (a) => {
    try {
      const g = deps.geocode ? await deps.geocode(a[3][0]) : null;
      if (!g) return null;
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&current=temperature_2m,wind_speed_10m,wind_gusts_10m,weather_code&wind_speed_unit=kn`, { headers: UA, signal: AbortSignal.timeout(3500) });
      const j = r.ok ? await r.json() : null;
      return j?.current ? { iata: a[0], ...j.current } : null;
    } catch {
      return null;
    }
  }));
  const [faaXml, metars, meteo] = await Promise.all([
    fetch('https://nasstatus.faa.gov/api/airport-status-information', { headers: UA, signal: AbortSignal.timeout(3500) })
      .then(r => (r.ok ? r.text() : null)).catch(() => null),
    icaos.length
      ? fetch(`https://aviationweather.gov/api/data/metar?ids=${icaos.join(',')}&format=json`, { headers: UA, signal: AbortSignal.timeout(4000) })
        .then(r => (r.ok ? r.json() : null)).catch(() => null)
      : Promise.resolve(null),
    meteoFallback
  ]);
  const meteoBy = new Map((meteo || []).filter(Boolean).map(w => [w.iata, w]));
  const faa = faaXml ? parseFaaXml(faaXml) : null;
  const relevantFaa = (faa || []).filter(e => e.airport && !( /closure/i.test(e.type) && /CLSD TO /i.test(e.reason || '')));
  const metarBy = new Map((Array.isArray(metars) ? metars : []).map(m => [m.icaoId, m]));
  const flightLabel = req.flight ? `${req.flight.airline ? `${req.flight.airline} ` : ''}flight ${req.flight.code}` : null;
  const routeLabel = req.origin && req.destination
    ? `${req.origin[3][0].replace(/\b\w/g, c => c.toUpperCase())} (${req.origin[0]}) to ${req.destination[3][0].replace(/\b\w/g, c => c.toUpperCase())} (${req.destination[0]})`
    : req.airports.map(a => `${a[2]} (${a[0]})`).join(', ');
  const perAirport = req.airports.map(a => {
    const events = relevantFaa.filter(e => e.airport === a[0]);
    const m = metarBy.get(a[1]);
    const w = m ? null : meteoBy.get(a[0]) || null;
    const wSevere = w ? (Number(w.weather_code) >= 95 || Number(w.wind_gusts_10m) >= 35 || [45, 48, 56, 57, 66, 67, 71, 73, 75, 77, 85, 86].includes(Number(w.weather_code))) : false;
    return { iata: a[0], icao: a[1], name: a[2], faa: events, metar: m || null, meteo: w, severeWx: m ? metarSevere(m) : wSevere };
  });
  const isUS = (a) => /^[KP]/.test(a.icao);
  const anyStop = perAirport.some(p => p.faa.some(e => /ground stop|closure/i.test(e.type)));
  const anyProgram = perAirport.some(p => p.faa.length);
  const anyWx = perAirport.some(p => p.severeWx);
  const verdict = anyStop ? 'Ground stop / closure' : anyProgram ? 'Delays likely' : anyWx ? 'Weather delays possible' : (faa || metarBy.size || meteoBy.size) ? 'No reported disruption' : 'Status unavailable';
  const statusNote = flightLabel
    ? `Live gate, departure-time and delay status for ${flightLabel}${routeLabel ? ` (${routeLabel})` : ''} is not available from our free public sources (it needs an airline or FlightAware/ADS-B feed), so gate changes cannot be confirmed; check the airline app or flight-status page.`
    : `Disruption check for ${routeLabel}.`;
  const airportLines = perAirport.map(p => {
    const faaPart = p.faa.length
      ? p.faa.map(faaText).join('; ')
      : (faa && isUS(p) ? `no FAA ground delay, ground stop or closure at ${p.iata}` : (isUS(p) ? 'FAA status feed unavailable' : 'outside FAA NAS coverage'));
    const wxPart = p.metar
      ? `current METAR ${metarText(p.metar)}`
      : p.meteo
      ? `current weather ${p.meteo.temperature_2m}°C, wind ${Math.round(p.meteo.wind_speed_10m)} kt gusting ${Math.round(p.meteo.wind_gusts_10m)} kt, WMO code ${p.meteo.weather_code}${p.severeWx ? ' (adverse)' : ''} (Open-Meteo)`
      : 'current weather unavailable';
    return `${p.iata}: ${faaPart}; ${wxPart}.`;
  });
  let impact = '';
  const dest = req.destination ? perAirport.find(p => p.iata === req.destination[0]) : null;
  const orig = req.origin ? perAirport.find(p => p.iata === req.origin[0]) : null;
  if (dest?.faa.some(e => /ground delay|ground stop/i.test(e.type))) impact = `Flights into ${dest.iata}${orig ? ` from ${orig.iata}` : ''} are being held by the FAA program, so a delay${flightLabel ? ` for ${req.flight.code}` : ''} is likely.`;
  else if (orig?.faa.length) impact = `Departures from ${orig.iata} are affected, so a delay${flightLabel ? ` for ${req.flight.code}` : ''} is likely.`;
  else if (anyWx) impact = 'Weather at the airports may cause delays; no FAA traffic program is in effect.';
  else if (verdict === 'No reported disruption') impact = `${perAirport.some(isUS) ? 'No FAA delay programs and no' : 'No'} significant weather at ${perAirport.map(p => p.iata).join(' or ')} right now, so no airport-level disruption is reported.`;
  const lead = verdict === 'Status unavailable'
    ? `${statusNote} FAA and METAR feeds were unreachable, so airport conditions are unknown.`
    : `${verdict}: ${statusNote} ${impact}`;
  const summary = `${lead} ${airportLines.join(' ')} Sources: FAA NAS Status (nasstatus.faa.gov), aviationweather.gov METAR.`.replace(/\s+/g, ' ').trim();
  return pack('TRAVEL_DISRUPTION_GENERAL', verdict, verdict === 'Status unavailable' ? 0.2 : 0.75, summary, {
    flight: req.flight?.code || null,
    airline: req.flight?.airline || null,
    origin: req.origin?.[0] || null,
    destination: req.destination?.[0] || null,
    live_flight_status_available: false,
    disrupted: anyStop || anyProgram || anyWx,
    airports: perAirport.map(p => ({ iata: p.iata, icao: p.icao, name: p.name, faa_events: p.faa, metar_raw: p.metar?.rawOb || null, flight_category: p.metar?.fltCat || null })),
    location: routeLabel,
    source: 'FAA NAS Status + aviationweather.gov METAR'
  });
}

// ---------------------------------------------------------------------------
// 3. LOAN_INTEREST_RATE_QUOTE_GENERAL — rate in effect on a requested date
// ---------------------------------------------------------------------------
const FRED_ROWS_CACHE = new Map();
async function fetchFredRows(seriesId) {
  const hit = FRED_ROWS_CACHE.get(seriesId);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.rows;
  const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}`, { headers: UA, signal: AbortSignal.timeout(4500) });
  if (!r.ok) return null;
  const rows = (await r.text()).trim().split(/\r?\n/).map(l => l.split(',')).filter(p => /^\d{4}-\d{2}-\d{2}$/.test(cleanStr(p[0])) && Number.isFinite(Number(p[1])) && cleanStr(p[1]) !== '')
    .map(p => ({ date: cleanStr(p[0]), value: Number(p[1]) }));
  if (!rows.length) return null;
  FRED_ROWS_CACHE.set(seriesId, { at: Date.now(), rows });
  return rows;
}

const SERIES_CADENCE = { MORTGAGE30US: 'weekly', MORTGAGE15US: 'weekly', DPRIME: 'daily', TERMCBPER24NS: 'quarterly', TERMCBAUTO48NS: 'quarterly' };

export function extractRateDate(q) {
  const dates = extractDates(q);
  return dates[0] || null;
}

/** Answer "what was <series> on <date>" with the observation in effect on that date. Returns null if not resolvable. */
export async function datedLoanRateAnswer(seriesSpec, targetDate, { principal, termMonths } = {}) {
  let rows = null;
  try {
    rows = await fetchFredRows(seriesSpec.id);
  } catch {
    rows = null;
  }
  if (!rows) return null;
  const cadence = SERIES_CADENCE[seriesSpec.id] || 'periodic';
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (targetDate < first.date) {
    const msg = `No ${seriesSpec.name} value exists for ${targetDate}: the FRED series ${seriesSpec.id} starts on ${first.date}.`;
    return pack('LOAN_INTEREST_RATE_QUOTE_GENERAL', 'No data for date', 0.6, msg, { fred_series_id: seriesSpec.id, requested_date: targetDate, found: false });
  }
  let idx = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].date <= targetDate) { idx = i; break; }
  }
  const obs = rows[idx];
  const prev = rows[idx - 1] || null;
  const next = rows[idx + 1] || null;
  const exact = obs.date === targetDate;
  const futureNote = targetDate > last.date ? ` ${targetDate} is after the latest published observation (${last.date}), so this is the most recent rate available, not a value published for that date.` : '';
  const weekNote = cadence === 'weekly'
    ? (exact
      ? `This is the Freddie Mac PMMS weekly average released Thursday ${obs.date}, which applied for the week of ${obs.date}${next ? ` until the next release on ${next.date}` : ''}.`
      : `${targetDate} falls in the week covered by the Freddie Mac PMMS release of ${obs.date} (the latest weekly release on or before that date${next && next.date > targetDate ? `; next release ${next.date}` : ''}).`)
    : (exact ? `Observation dated ${obs.date}.` : `Most recent ${cadence} observation on or before ${targetDate} is dated ${obs.date}.`);
  const change = prev ? ` Previous reading ${prev.value.toFixed(2)}% on ${prev.date} (${obs.value - prev.value >= 0 ? '+' : ''}${(obs.value - prev.value).toFixed(2)} pts).` : '';
  let payment = '';
  let monthlyPayment = null;
  if (Number.isFinite(principal) && principal > 0 && Number.isFinite(termMonths) && termMonths > 0) {
    const r = obs.value / 100 / 12;
    monthlyPayment = Number(((principal * r * Math.pow(1 + r, termMonths)) / (Math.pow(1 + r, termMonths) - 1)).toFixed(2));
    payment = ` At that rate a $${principal.toLocaleString('en-US')} loan over ${termMonths} months costs $${monthlyPayment.toLocaleString('en-US')}/month.`;
  }
  const summary = `The ${seriesSpec.name} that applied on ${targetDate} was ${obs.value.toFixed(2)}%. ${weekNote}${change}${futureNote}${payment} Source: ${seriesSpec.publisher}, FRED series ${seriesSpec.id}.`;
  return pack('LOAN_INTEREST_RATE_QUOTE_GENERAL', `${obs.value.toFixed(2)}%`, targetDate > last.date ? 0.6 : 0.95, summary, {
    found: true,
    rate_name: seriesSpec.name,
    rate_pct: obs.value,
    quoted_apr_pct: obs.value,
    requested_date: targetDate,
    observation_date: obs.date,
    fred_series_id: seriesSpec.id,
    fred_date: obs.date,
    publisher: seriesSpec.publisher,
    previous_observation: prev,
    monthly_payment_usd: monthlyPayment,
    source: `${seriesSpec.publisher} (FRED ${seriesSpec.id})`,
    as_of: obs.date
  });
}

// ---------------------------------------------------------------------------
// 4. FRAUD_DETECTION_GENERAL — described-scenario heuristics
// ---------------------------------------------------------------------------
const FRAUD_PATTERNS = [
  { key: 'credential_harvest', kind: 'phishing', w: 45, re: /\b(?:verify|confirm|validate|re-?activate|unlock|update)\b[^.?!]{0,60}\b(?:account|identity|login|credentials?|details)\b|\b(?:enter|provide|type|re-?enter|confirm)\b[^.?!]{0,40}\b(?:password|passcode|pin|login|credentials?|ssn|social security|card number|cvv)\b/i, text: 'asks you to verify an account / enter a password or card details through a message (credential harvesting)' },
  { key: 'link_click', kind: 'phishing', w: 20, re: /\b(?:click(?:ing)?|tap|follow|open)\b[^.?!]{0,30}\b(?:link|button|url|attachment)\b|\bhttps?:\/\//i, text: 'pushes you to click a link or open an attachment' },
  { key: 'urgency', kind: 'phishing', w: 15, re: /\b(?:urgent(?:ly)?|immediately|within\s+\d+\s*(?:hours?|minutes?)|suspend(?:ed)?|locked|deactivat|final\s+notice|act\s+now|expire[sd]?)\b/i, text: 'uses urgency or account-suspension threats' },
  { key: 'payment_change', kind: 'bec', w: 50, re: /\b(?:new|updated?|changed?|different)\b[^.?!]{0,30}\b(?:bank\s*(?:account|details)|iban|routing|beneficiary|remittance|wire\s+instructions|payment\s+details)\b|\bchanged?\s+(?:our|their|the)\s+(?:bank|account)/i, text: 'requests a change of bank / payment details (classic business-email-compromise invoice redirect)' },
  { key: 'exec_wire', kind: 'bec', w: 35, re: /\b(?:ceo|cfo|director|boss|president|executive)\b[^.?!]{0,60}\b(?:wire|transfer|payment|gift\s*cards?)\b|\bwire\s+(?:transfer\s+)?(?:now|today|asap|immediately)\b/i, text: 'executive-impersonation pressure to wire money' },
  { key: 'gift_card', kind: 'scam', w: 55, re: /\bgift\s*cards?\b|\bitunes\s+cards?\b|\bsteam\s+cards?\b|\bgoogle\s+play\s+cards?\b/i, text: 'asks for payment in gift cards (no legitimate business or agency does this)' },
  { key: 'otp_share', kind: 'account_takeover', w: 55, re: /\b(?:share|send|give|read\s+(?:out|back)|tell)\b[^.?!]{0,40}\b(?:otp|one[-\s]?time\s+(?:pass)?code|verification\s+code|2fa\s+code|security\s+code|sms\s+code)\b|\b(?:otp|verification\s+code)\b[^.?!]{0,30}\b(?:share|send|give)\b/i, text: 'asks you to share a one-time / verification code (account-takeover tactic)' },
  { key: 'crypto_or_wire_only', kind: 'scam', w: 25, re: /\b(?:pay|payment|send)\b[^.?!]{0,30}\b(?:bitcoin|btc|usdt|crypto|western\s+union|moneygram|zelle)\b/i, text: 'demands irreversible payment (crypto / wire / Zelle)' },
  { key: 'prize_advance_fee', kind: 'scam', w: 35, re: /\b(?:you(?:'ve| have)?\s+won|lottery|prize|inheritance|unclaimed\s+funds|processing\s+fee|release\s+fee|customs\s+fee)\b/i, text: 'prize / inheritance / advance-fee lure' },
  { key: 'invoice_unexpected', kind: 'bec', w: 20, re: /\b(?:overdue|unpaid|outstanding)\s+invoice\b|\binvoice\b[^.?!]{0,40}\b(?:attached|link|pay\s+now)\b/i, text: 'unexpected overdue-invoice payment request' },
  { key: 'remote_access', kind: 'scam', w: 40, re: /\b(?:anydesk|teamviewer|remote\s+access|install\s+(?:this|an?)\s+app|tech\s+support)\b/i, text: 'tech-support / remote-access request' }
];

const BRANDS = ['paypal', 'microsoft', 'apple', 'amazon', 'google', 'netflix', 'chase', 'wellsfargo', 'bankofamerica', 'dropbox', 'docusign', 'coinbase', 'binance', 'metamask', 'facebook', 'instagram', 'linkedin', 'icloud', 'outlook', 'office365', 'fedex', 'dhl', 'ups', 'usps', 'irs', 'hmrc'];
const FREE_MAIL = /@(?:gmail|yahoo|outlook|hotmail|aol|proton(?:mail)?|icloud|gmx|mail)\.(?:com|net|me|de)$/i;

function domainSignals(text) {
  const out = [];
  const emails = [...cleanStr(text).matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)].map(m => ({ email: m[0], domain: m[1].toLowerCase() }));
  const urls = [...cleanStr(text).matchAll(/https?:\/\/([A-Za-z0-9.-]+)/gi)].map(m => m[1].toLowerCase());
  const domains = [...new Set([...emails.map(e => e.domain), ...urls])];
  for (const d of domains) {
    const base = d.split('.').slice(-2, -1)[0] || d;
    const brand = BRANDS.find(b => d.includes(b) && base !== b);
    if (brand) out.push({ w: 35, kind: 'phishing', text: `domain ${d} embeds the brand "${brand}" but is not ${brand}'s own domain (lookalike)` });
    if (/(?:0|1|rn|vv)/.test(base) && BRANDS.some(b => base.replace(/0/g, 'o').replace(/1/g, 'l').replace(/rn/g, 'm').replace(/vv/g, 'w') === b)) out.push({ w: 45, kind: 'phishing', text: `domain ${d} is a character-swap typosquat of a known brand` });
    if (/(?:-|\.)(?:support|secure|verify|login|account|billing|update|service)s?(?:-|\.)/.test(`.${d}.`) || /(?:support|secure|verify|login|account|billing)[-.]/.test(d)) out.push({ w: 15, kind: 'phishing', text: `sender/link domain ${d} uses generic security words typical of phishing infrastructure` });
    if (/\.(?:zip|mov|top|xyz|click|country|gq|tk|ml|cf|work|rest)$/.test(d)) out.push({ w: 15, kind: 'phishing', text: `domain ${d} uses a high-abuse TLD` });
  }
  for (const e of emails) {
    if (FREE_MAIL.test(e.email) && /\b(?:bank|support|security|billing|ceo|invoice|irs|paypal|microsoft|apple)\b/i.test(text)) out.push({ w: 20, kind: 'phishing', text: `"official" request sent from a free webmail address (${e.email})` });
  }
  return { signals: out, domains };
}

/** Returns an answer object when the text describes a fraud/phishing scenario, else null. */
export function fraudScenarioAnswer(params) {
  const text = cleanStr([params.query, params.q, params.question, params.prompt, params.text, params.subject, params.message, params.email, params.sender].filter(Boolean).join(' '));
  if (!text) return null;
  const hits = FRAUD_PATTERNS.filter(p => p.re.test(text));
  const dom = domainSignals(text);
  const all = [...hits.map(h => ({ w: h.w, kind: h.kind, text: h.text })), ...dom.signals];
  const asksScenario = /\b(?:phish|scam|fraud|legit(?:imate)?|suspicious|fake|spoof|safe\s+to|should\s+i|is\s+this|does\s+this)\b/i.test(text);
  if (!all.length && !asksScenario) return null;
  if (!all.length) return null;
  const score = Math.min(98, all.reduce((s, x) => s + x.w, 0));
  const kinds = all.reduce((m, x) => ((m[x.kind] = (m[x.kind] || 0) + x.w), m), {});
  const topKind = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0][0];
  const kindLabel = { phishing: 'phishing', bec: 'business email compromise (payment-redirect fraud)', scam: 'scam', account_takeover: 'account-takeover attempt' }[topKind];
  const verdict = score >= 60
    ? ({ phishing: 'Likely phishing', bec: 'Likely BEC fraud', scam: 'Likely scam', account_takeover: 'Likely account takeover' }[topKind])
    : score >= 30 ? 'Suspicious' : 'Low risk';
  const advice = {
    phishing: 'Do not click the link or enter your password. Go to the provider by typing its address yourself, check the account there, and report the email. If you already entered the password, change it now and enable MFA.',
    bec: 'Do not pay or change bank details. Confirm the request by phone using a number you already have on file (not one in the message), and require dual approval for any banking change.',
    scam: 'Do not send money, gift cards or crypto; these payments are irreversible. Stop contact and report it (e.g. reportfraud.ftc.gov).',
    account_takeover: 'Never share one-time or verification codes with anyone; a real provider will not ask for them. Change your password and review account sessions.'
  }[topKind];
  const lead = verdict === 'Low risk'
    ? 'Low risk: only a weak fraud indicator was found.'
    : `${verdict}: yes, this has the hallmarks of ${kindLabel}${verdict === 'Suspicious' ? ' and should be treated with caution' : ''}.`;
  const summary = `${lead} Red flags: ${all.map(x => x.text).join('; ')}. ${advice} Legitimate services do not ask you to confirm passwords, codes or payment changes through an emailed link. (Risk score ${score}/100 from rule-based scenario analysis.)`;
  return pack('FRAUD_DETECTION_GENERAL', verdict, score >= 60 ? 0.88 : 0.7, summary, {
    risk_score: score,
    fraud_type: topKind,
    signals: all.map(x => x.text),
    domains: dom.domains,
    source: 'Praman rule-based fraud scenario heuristics (FTC/FBI IC3 phishing & BEC indicators)'
  });
}

// ---------------------------------------------------------------------------
// 5. CROSS_CHAIN_STATE_VERIFY_GENERAL — finality / confirmation questions
// ---------------------------------------------------------------------------
const FINALITY = {
  ethereum: 'Ethereum: finalized after 2 epochs (~64 blocks, ~12.8 min); bridges commonly wait for finality or 12-64 confirmations',
  bitcoin: 'Bitcoin: probabilistic; 6 confirmations (~60 min) is the usual standard for large transfers',
  arbitrum: 'Arbitrum (optimistic rollup): soft-confirmed by the sequencer in seconds, final on L1 once the batch is posted and Ethereum finalizes (~15-20 min); withdrawals to L1 wait the 7-day challenge period',
  optimism: 'Optimism/OP Stack (optimistic rollup): safe after the L1 batch finalizes (~15-20 min); withdrawals to L1 wait the 7-day fault-proof window',
  base: 'Base (OP Stack optimistic rollup): same as Optimism, ~15-20 min L1-finalized, 7-day challenge for L1 withdrawals',
  polygon: 'Polygon PoS: checkpointed to Ethereum roughly every 30 min; ~2-5 min deterministic finality since the Heimdall v2 upgrade',
  solana: 'Solana: "confirmed" in ~0.4 s, "finalized" after 32 slots (~13 s)',
  avalanche: 'Avalanche C-Chain: sub-second to ~2 s deterministic finality',
  bsc: 'BNB Smart Chain: fast finality in ~2 blocks (a few seconds) under BEP-126; bridges often wait 15+ blocks',
  zksync: 'zkSync / ZK rollups: final on L1 once the validity proof is verified (minutes to hours depending on prover cadence)'
};

/** "How large is X on chain A at N relative to chain B at M?" — answer the ratio from the supplied figures. */
function crossChainRatioAnswer(params) {
  const q = cleanStr(params.query || params.q || params.question || params.prompt || params.text);
  if (!/\b(?:relative\s+to|compared\s+(?:to|with)|ratio|times\s+(?:larger|bigger|smaller)|how\s+(?:large|big|much\s+larger))\b/i.test(q)) return null;
  const nums = [...q.matchAll(/(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:\s*(million|billion|m|bn|k))?\b/gi)]
    .map(m => {
      const mult = { million: 1e6, m: 1e6, billion: 1e9, bn: 1e9, k: 1e3 }[String(m[2] || '').toLowerCase()] || 1;
      return { v: Number(m[1].replace(/,/g, '')) * mult, idx: m.index, txt: m[0] };
    })
    .filter(n => Number.isFinite(n.v) && n.v > 0);
  if (nums.length < 2) return null;
  const [a, b] = nums;
  const chains = ['ethereum', 'optimism', 'arbitrum', 'base', 'polygon', 'avalanche', 'solana', 'bsc', 'bnb', 'zksync', 'linea', 'scroll', 'gnosis']
    .map(c => ({ c, i: q.toLowerCase().search(new RegExp(`\\b${c}\\b`)) })).filter(x => x.i >= 0).sort((x, y) => x.i - y.i).map(x => x.c[0].toUpperCase() + x.c.slice(1));
  const asset = (q.match(/\b(?:is|of)\s+([A-Z][A-Za-z0-9.]*(?:\.[a-z])?)\s+on\b/) || [])[1] || 'the asset';
  const ratio = a.v / b.v;
  const diff = a.v - b.v;
  const fmt = (v) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const sideA = chains[0] ? `${asset} on ${chains[0]}` : 'The first amount';
  const sideB = chains[1] ? `its ${chains[1]} counterpart` : 'the second amount';
  const summary = `${sideA} (${fmt(a.v)}) is ${ratio.toFixed(2)} times ${sideB} (${fmt(b.v)}): ${fmt(Math.abs(diff))} ${diff >= 0 ? 'larger' : 'smaller'}, a ${diff >= 0 ? '+' : ''}${((diff / b.v) * 100).toFixed(1)}% difference. ${chains[1] ? `${chains[1]} holds ${((b.v / (a.v + b.v)) * 100).toFixed(1)}% and ${chains[0]} ${((a.v / (a.v + b.v)) * 100).toFixed(1)}% of the combined ${fmt(a.v + b.v)}.` : ''} Computed from the figures supplied in the request; they were not re-read on-chain.`.trim();
  return pack('CROSS_CHAIN_STATE_VERIFY_GENERAL', `${ratio.toFixed(2)}x`, 0.9, summary, {
    found: true,
    ratio: Number(ratio.toFixed(4)),
    difference: diff,
    values: [a.v, b.v],
    chains,
    source: 'Arithmetic on request-supplied measurements'
  });
}

export function crossChainFinalityAnswer(params, { allowFinality = true } = {}) {
  const ratioAns = crossChainRatioAnswer(params);
  if (ratioAns) return ratioAns;
  const raw = cleanStr([params.query, params.q, params.question, params.prompt, params.text, params.bridge, params.chains].filter(Boolean).join(' '));
  // LayerZero V2: a source-chain success is not destination verification. Without the DVN verification on the
  // destination EndpointV2 the message is still in flight, whatever an oracle claims.
  if (/\bDVN\b/i.test(raw) && /\b(?:no|missing|absent|without|lacks?|does\s+not\s+exist|not\s+(?:yet\s+)?(?:present|submitted|committed))\b[^.?!]{0,60}\b(?:DVN|verification)\b|\bDVN\b[^.?!]{0,40}\b(?:missing|absent|does\s+not\s+exist|not\s+(?:yet\s+)?(?:submitted|committed|present))\b/i.test(raw)) {
    const dst = (raw.match(/\b(?:verified|executed|delivered)\s+on\s+([A-Z][A-Za-z]+)/i) || raw.match(/\bon\s+([A-Z][A-Za-z]+)\s+EndpointV2\b/) || [])[1] || 'the destination chain';
    const nonce = (raw.match(/\bnonce\s*#?\s*(\d+)/i) || [])[1];
    const blk = (raw.match(/\bblock\s*#?\s*(\d[\d,]*\d|\d)/i) || [])[1];
    const summary = `Not verified: the LayerZero message${nonce ? ` with nonce ${nonce}` : ''} is still in flight, not verified on ${dst}. A successful source transaction${blk ? ` (block ${blk})` : ''} only means the packet was sent. In LayerZero V2 a message becomes verified only after the required DVNs submit their verification for its payload hash to the destination ReceiveUln/EndpointV2 and it is committed there; only then can the executor call lzReceive. With no DVN verification on ${dst}, the oracle's "verified" claim is wrong and nothing should be released against this message.`;
    return pack('CROSS_CHAIN_STATE_VERIFY_GENERAL', 'Not verified (in flight)', 0.88, summary, {
      found: true,
      executed: false,
      execution_ok: false,
      verified_on_destination: false,
      bridge: 'LayerZero',
      source: 'LayerZero V2 message lifecycle (Endpoint/ReceiveUln/DVN specification)'
    });
  }
  if (!allowFinality) return null;
  if (!/\b(?:finality|finalized|final|confirmations?|confirmed|reorg|re-org|awaiting|pending|challenge\s+period|safe\s+to\s+release)\b/i.test(raw)) return null;
  if (/\b0x[a-fA-F0-9]{64}\b/.test(raw)) return null; // a concrete tx is supplied: let the live lookup answer
  const confM = raw.match(/\b(\d{1,4})\s*(?:\/\s*\d+\s*)?(?:block\s+)?confirmations?\b/i) || raw.match(/\bconfirmations?\s*[:=]?\s*(\d{1,4})\b/i);
  const confirmations = confM ? Number(confM[1]) : (/\b(?:zero|no)\s+confirmations?\b/i.test(raw) ? 0 : null);
  const chains = Object.keys(FINALITY).filter(c => new RegExp(`\\b${c === 'bsc' ? '(?:bsc|bnb)' : c}\\b`, 'i').test(raw));
  const shown = chains.length ? chains : ['ethereum', 'arbitrum', 'optimism', 'base', 'polygon', 'solana'];
  const awaitingSource = /\bawaiting\s+(?:source|origin)|\bsource\s+(?:chain\s+)?(?:confirmation|finality)|\bunconfirmed|\bpending\b/i.test(raw);
  let verdict;
  let lead;
  if (confirmations === 0 || (confirmations == null && awaitingSource)) {
    verdict = 'Not final';
    lead = `Not final: a bridge message whose source transaction has ${confirmations === 0 ? '0 confirmations' : 'not yet been confirmed'} has no finality. The source transaction can still be dropped, replaced or reorged out, so the destination side must not execute or release funds yet; treat the message as pending until the source chain reaches its finality threshold.`;
  } else if (confirmations != null) {
    const ethFinal = confirmations >= 64;
    verdict = ethFinal ? 'Final (Ethereum-equivalent)' : 'Pending finality';
    lead = `${verdict}: ${confirmations} confirmation${confirmations === 1 ? '' : 's'} ${ethFinal ? 'meets Ethereum\'s ~64-block (2-epoch) finalized checkpoint, so reorg risk is negligible' : 'is below the finalized checkpoint on Ethereum-class chains (~64 blocks); reorg risk is low but non-zero, so high-value releases should wait for the chain-specific threshold below'}.`;
  } else {
    verdict = 'Finality depends on chain';
    lead = 'Cross-chain finality is reached only when the source chain transaction is final and the bridge\'s verification (oracle/DVN signatures, light-client proof, or optimistic challenge window) has completed.';
  }
  const summary = `${lead} Typical source-chain finality: ${shown.map(c => FINALITY[c]).join('; ')}. A bridge is only as final as its source chain plus its own verification step (e.g. LayerZero DVN block confirmations, Wormhole guardian signatures after source finality, Across relayer fills backed by UMA optimistic settlement). Supply a source tx hash to check live confirmations.`;
  return pack('CROSS_CHAIN_STATE_VERIFY_GENERAL', verdict, confirmations != null || awaitingSource ? 0.88 : 0.75, summary, {
    found: true,
    confirmations,
    final: verdict.startsWith('Final'),
    safe_to_release: verdict.startsWith('Final'),
    chains: shown,
    source: 'Chain consensus specifications (Ethereum Gasper, OP Stack, Arbitrum Nitro, Solana Tower BFT)'
  });
}

// ---------------------------------------------------------------------------
// 6. MINING_HASHPRICE_VERIFY_GENERAL — payout method concepts with live numbers
// ---------------------------------------------------------------------------
export async function hashpricePayoutAnswer(params, live) {
  const q = cleanStr([params.query, params.q, params.question, params.prompt, params.text].filter(Boolean).join(' '));
  if (!/\b(?:fpps|pps\+|pps\s*plus|pplns|pps|payout\s+(?:method|scheme)|pool\s+pay(?:ment|out))\b/i.test(q)) return null;
  let rewardStats = null;
  try {
    const r = await fetch('https://mempool.space/api/v1/mining/reward-stats/144', { headers: UA, signal: AbortSignal.timeout(3500) });
    if (r.ok) rewardStats = await r.json();
  } catch {
    rewardStats = null;
  }
  const thPerSec = live?.ok ? Number(live.hashrate_eh_s) * 1e6 : null;
  const btcUsd = live?.ok ? Number(live.btc_price_usd) : null;
  let nums = '';
  let extra = {};
  if (thPerSec && btcUsd) {
    const blocks = rewardStats ? Number(rewardStats.endBlock) - Number(rewardStats.startBlock) + 1 : 144;
    const feesBtcPerBlock = rewardStats ? Number(rewardStats.totalFee) / 1e8 / blocks : null;
    const subsidyHp = (144 * 3.125 * btcUsd) / thPerSec;
    const feeHp = feesBtcPerBlock != null ? (144 * feesBtcPerBlock * btcUsd) / thPerSec : null;
    const fppsHp = feeHp != null ? subsidyHp + feeHp : null;
    const feeShare = feeHp != null && fppsHp ? (feeHp / fppsHp) * 100 : null;
    const phs = Number(live.hashrate_eh_s) * 1000;
    const subsidySats = Math.round((144 * 3.125 * 1e8) / phs);
    const feeSats = feesBtcPerBlock != null ? Math.round((144 * feesBtcPerBlock * 1e8) / phs) : null;
    nums = fppsHp != null
      ? ` Live numbers (last ${blocks} blocks, mempool.space): BTC $${btcUsd.toLocaleString('en-US')}, network ${Number(live.hashrate_eh_s).toFixed(1)} EH/s, average fees ${feesBtcPerBlock.toFixed(4)} BTC/block. Gross hashprice = $${(fppsHp * 1000).toFixed(2)}/PH/day (${(subsidySats + feeSats).toLocaleString('en-US')} sats/PH/day), of which subsidy $${(subsidyHp * 1000).toFixed(2)} (${subsidySats.toLocaleString('en-US')} sats) and fees $${(feeHp * 1000).toFixed(2)} (${feeSats.toLocaleString('en-US')} sats, ${feeShare.toFixed(1)}%). So FPPS pays about $${(fppsHp * 1000).toFixed(2)}/PH/day before pool fee; PPS+ pays the same $${(subsidyHp * 1000).toFixed(2)} subsidy part plus a fee part that tracks the fees in the pool's own found blocks (about $${(feeHp * 1000).toFixed(2)} on average, higher or lower week to week); plain PPS pays only about $${(subsidyHp * 1000).toFixed(2)}.`
      : ` Live gross hashprice: $${Number(live.hashprice_usd_ph_day).toFixed(2)}/PH/day (mempool.space); fee breakdown unavailable.`;
    extra = {
      hashprice_usd_ph_day: fppsHp != null ? Number((fppsHp * 1000).toFixed(2)) : live.hashprice_usd_ph_day,
      subsidy_hashprice_usd_ph_day: Number((subsidyHp * 1000).toFixed(2)),
      fee_hashprice_usd_ph_day: feeHp != null ? Number((feeHp * 1000).toFixed(2)) : null,
      fee_share_pct: feeShare != null ? Number(feeShare.toFixed(2)) : null,
      btc_price_usd: btcUsd,
      hashrate_eh_s: live.hashrate_eh_s
    };
  }
  const summary = `FPPS and PPS+ pay the same block subsidy; they differ only in how transaction fees are paid. FPPS (Full Pay Per Share) pays the subsidy plus the expected transaction fees on every share at a fixed rate, so the pool takes the luck and fee variance and the miner gets a steady, full hashprice. PPS+ pays the subsidy on a PPS (fixed per-share) basis but pays transaction fees on a PPLNS-like basis from fees actually earned in blocks the pool finds, so the fee part varies with pool luck and mempool activity. Over time both give about the same expected hashprice; FPPS is steadier, and PPS+ can pay more when fees spike. Plain PPS pays subsidy only. Pool fees (typically ~2-4% for FPPS/PPS+) come off the gross figure.${nums}`;
  return pack('MINING_HASHPRICE_VERIFY_GENERAL', 'FPPS vs PPS+ compared', live?.ok ? 0.9 : 0.75, summary, {
    ...extra,
    source: 'mempool.space mining reward stats + price feed; pool payout definitions (FPPS/PPS+/PPS/PPLNS)'
  });
}
