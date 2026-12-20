import zlib from 'node:zlib';

/**
 * Wholesale Grid Power & LMP Pricing Module
 * Queries live keyless CAISO OASIS SingleZip CSV API for CAISO nodes (NP15/SP15/ZP26).
 * Fails closed / reports `live_feed_unavailable` for blocked or unsupported ISOs (e.g., ERCOT 403)
 * rather than stamping static fallback numbers with current timestamps.
 */

const CAISO_NODE_MAP = {
  NP15: { node: 'TH_NP15_GEN-APND', hub: 'NP15 (North of Path 15)' },
  SP15: { node: 'TH_SP15_GEN-APND', hub: 'SP15 (South of Path 15)' },
  ZP26: { node: 'TH_ZP26_GEN-APND', hub: 'ZP26 (Central Valley)' },
  PGAE: { node: 'DLAP_PGAE-APND', hub: 'PG&E Default Load Aggregation Point' },
  SCE: { node: 'DLAP_SCE-APND', hub: 'SCE Default Load Aggregation Point' },
  SDGE: { node: 'DLAP_SDGE-APND', hub: 'SDG&E Default Load Aggregation Point' },
  VEA: { node: 'DLAP_VEA-APND', hub: 'Valley Electric Association DLAP' }
};

const caisoLiveCache = new Map();

function inflateZipSingleCsv(buf) {
  return new Promise((resolve, reject) => {
    if (!buf || buf.length < 30 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
      return reject(new Error('Invalid CAISO OASIS ZIP payload'));
    }
    const fnLen = buf.readUInt16LE(26);
    const exLen = buf.readUInt16LE(28);
    const compMethod = buf.readUInt16LE(8);
    const start = 30 + fnLen + exLen;
    const cdIdx = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    const compData = buf.subarray(start, cdIdx > start ? cdIdx : buf.length);

    if (compMethod === 0) return resolve(compData.toString('utf8'));
    if (compMethod !== 8) return reject(new Error(`Unsupported ZIP method ${compMethod}`));

    const inf = new zlib.InflateRaw();
    const chunks = [];
    inf.on('data', c => chunks.push(c));
    inf.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    inf.on('error', () => {
      if (chunks.length > 0) resolve(Buffer.concat(chunks).toString('utf8'));
      else reject(new Error('Failed to inflate CAISO OASIS CSV'));
    });
    inf.end(compData);
  });
}

function parseCaisoCsvLmp(csvText, preferredStartMs = null) {
  const lines = String(csvText || '').trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const headers = lines[0].split(',').map(s => s.trim());
  const idxItem = headers.indexOf('LMP_TYPE');
  let idxMw = headers.indexOf('MW');
  if (idxMw === -1) idxMw = headers.indexOf('VALUE');
  const idxStart = headers.indexOf('INTERVALSTARTTIME_GMT');
  let idxNode = headers.indexOf('NODE');
  if (idxNode === -1) idxNode = headers.indexOf('NODE_ID');
  if (idxItem === -1 || idxMw === -1) return null;

  const byInterval = new Map();
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length <= Math.max(idxItem, idxMw)) continue;
    const lmpType = (cols[idxItem] || '').trim();
    const mw = Number((cols[idxMw] || '').trim());
    if (!Number.isFinite(mw)) continue;
    const startKey = (idxStart !== -1 && cols[idxStart]) ? cols[idxStart].trim() : 'default';
    if (!byInterval.has(startKey)) {
      byInterval.set(startKey, {
        intervalStart: startKey === 'default' ? null : startKey,
        node: (idxNode !== -1 && cols[idxNode]) ? cols[idxNode].trim() : null
      });
    }
    const bucket = byInterval.get(startKey);
    bucket[lmpType] = mw;
    if (!bucket.node && idxNode !== -1 && cols[idxNode]) bucket.node = cols[idxNode].trim();
  }

  const validBuckets = [...byInterval.values()].filter(b => typeof b.LMP === 'number');
  if (!validBuckets.length) return null;
  if (validBuckets.length === 1) return validBuckets[0];

  validBuckets.sort((a, b) => Date.parse(a.intervalStart || '') - Date.parse(b.intervalStart || ''));
  if (Number.isFinite(preferredStartMs)) {
    let best = validBuckets[0];
    let bestDiff = Infinity;
    for (const b of validBuckets) {
      const t = Date.parse(b.intervalStart || '');
      if (Number.isFinite(t)) {
        const diff = Math.abs(t - preferredStartMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = b;
        }
      }
    }
    return best;
  }
  return validBuckets[validBuckets.length - 1];
}

// CAISO answers bursts with an "Acceptable Use Policy Violation, retry after 5 seconds" text body.
// Every attempt shares one deadline: three 9.5s attempts plus two backoffs is ~40s per URL,
// and the hourly path can try two URLs after the daily path, which is how a call reached 60s.
export const CAISO_BUDGET_MS = 15000;
// Read at call time so CAISO_BUDGET_MS set after import still applies.
export function caisoBudgetMs() {
  const n = Number(process.env.CAISO_BUDGET_MS);
  return Number.isFinite(n) && n > 0 ? n : CAISO_BUDGET_MS;
}

export async function fetchOasis(url, { deadline = Date.now() + caisoBudgetMs(), fetchImpl = fetch } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < 1500) return null;
    let resp = null;
    try { resp = await fetchImpl(url, { signal: AbortSignal.timeout(Math.min(9500, remaining)) }); } catch { resp = null; }
    if (resp && resp.ok) {
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf[0] === 0x50 && buf[1] === 0x4b) return { ok: true, arrayBuffer: async () => buf };
      if (!/Acceptable Use/i.test(buf.toString('utf8', 0, 300))) return { ok: true, arrayBuffer: async () => buf };
    }
    const pause = attempt === 0 ? 5200 : 6000;
    if (Date.now() + pause >= deadline) return null;
    await new Promise(r => setTimeout(r, pause));
  }
  return null;
}

function allBuckets(csvText) {
  const lines = String(csvText || '').trim().split(/\r?\n/);
  const h = lines[0].split(',').map(x => x.trim());
  const iT = h.indexOf('LMP_TYPE'); let iV = h.indexOf('MW'); if (iV < 0) iV = h.indexOf('VALUE');
  const iS = h.indexOf('INTERVALSTARTTIME_GMT');
  const out = [];
  for (const line of lines.slice(1)) { const c = line.split(','); if ((c[iT] || '').trim() === 'LMP') { const v = Number(c[iV]); if (Number.isFinite(v)) out.push({ start: c[iS], lmp: v }); } }
  return out.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

export async function getLiveGridPowerPrice({
  node_or_zone = '',
  node = '',
  zone = '',
  interval_start = '',
  hub = '',
  iso = '',
  market = 'DAM',
  query = '',
  question = '',
  text = '',
  prompt = ''
} = {}) {
  const nodeOrZone = String(node_or_zone || node || zone || hub || iso || '').trim();
  const raw = [nodeOrZone, market, query, question, text, prompt, interval_start].filter(Boolean).join(' ');

  const OTHER_MARKET = /ERCOT|PJM|MISO|NYISO|ISO[-\s]?NE|SPP|IESO|AESO|houston|pecos|texas|eskom|south\s+africa|aemo|\bNEM\b|australia|nord\s*pool|epex|omie|elexon|\bN2EX\b|germany|france|spain|united\s+kingdom|\bUK\b|great\s+britain|iex\b|india|jepx|japan|ontario|alberta|brazil|ccee|mexico|cenace|china|korea|kepco/i;
  // Only CAISO is served: answer only when the request names a CAISO hub/node or California.
  if (!/CAISO|NP15|SP15|ZP26|PGAE|PG&E|\bSCE\b|SDGE|SDG&E|DLAP|TH_[A-Z0-9]|\bVEA\b|california/i.test(raw)) {
    const requested = nodeOrZone || (raw.match(OTHER_MARKET)?.[0] || 'Other market').trim();
    const summary = `GRID POWER LIVE FEED UNAVAILABLE: Public keyless JSON endpoint for "${requested}" is not served: this miner reads live and historical prices only from CAISO OASIS (NP15, SP15, ZP26, PG&E, SCE, SDG&E DLAPs). ERCOT public price pages return HTTP 403 to unauthenticated clients, and other operators (Eskom, AEMO, Nord Pool, EPEX, IEX, etc.) are not integrated. No price is reported rather than a CAISO price or a guess.`;
    return {
      ok: false,
      status: 'live_feed_unavailable',
      lmp_usd_per_mwh: null,
      node_or_zone: requested,
      market: String(market || 'DAM').toUpperCase(),
      interval_start: interval_start || null,
      currency: 'USD',
      verdict: 'LIVE_FEED_UNAVAILABLE',
      summary,
      explanation: summary,
      reason: summary,
      answer: summary,
      results: [summary],
      confidence: 0.0,
      intent: 'GRID_POWER_PRICE_GENERAL',
      as_of: new Date().toISOString()
    };
  }

  let hubKey = 'NP15';
  if (/SP15|south.*path\s*15/i.test(raw)) hubKey = 'SP15';
  else if (/ZP26|central\s*valley/i.test(raw)) hubKey = 'ZP26';
  else if (/PGAE|PG&E/i.test(raw)) hubKey = 'PGAE';
  else if (/\bSCE\b/i.test(raw)) hubKey = 'SCE';
  else if (/SDGE|SDG&E/i.test(raw)) hubKey = 'SDGE';
  else if (/\bVEA\b/i.test(raw)) hubKey = 'VEA';

  const mapped = CAISO_NODE_MAP[hubKey];
  const resolvedNode = /^(?:TH_|DLAP_)/i.test(nodeOrZone) ? nodeOrZone.toUpperCase() : mapped.node;
  const marketRun = /\brtm\b|real[-\s]?time/i.test(raw) ? 'RTM' : 'DAM';

  const MONTHS = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11, jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  let dayMode = null;
  if (!interval_start && !/\b20\d{2}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(raw)) {
    const nd = raw.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/i) ;
    const iso = raw.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
    if (nd) dayMode = { y: +nd[3], m: MONTHS[nd[1].toLowerCase()], d: +nd[2] };
    else if (iso) dayMode = { y: +iso[1], m: +iso[2] - 1, d: +iso[3] };
  }
  const explicitIntervalMatch = String(interval_start || raw.match(/\b(20\d{2}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)\b/)?.[1] || '').trim();
  const parsedExplicitMs = explicitIntervalMatch ? Date.parse(explicitIntervalMatch) : NaN;
  const hasExplicitInterval = Number.isFinite(parsedExplicitMs);
  const baseDate = hasExplicitInterval ? new Date(parsedExplicitMs) : new Date(Date.now() - 2 * 3600 * 1000);
  const pad = n => String(n).padStart(2, '0');
  const oasisDeadline = Date.now() + caisoBudgetMs();

  if (dayMode && Number.isInteger(dayMode.m)) {
    // Pacific operating day = 08:00 UTC to 08:00 UTC next day (PST; 07:00 in PDT months).
    const dst = dayMode.m >= 2 && dayMode.m <= 10;
    const startH = dst ? 7 : 8;
    const st = new Date(Date.UTC(dayMode.y, dayMode.m, dayMode.d, startH));
    const en = new Date(st.getTime() + 24 * 3600 * 1000);
    const f = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:00-0000`;
    const qn = marketRun === 'RTM' ? 'PRC_INTVL_LMP' : 'PRC_LMP';
    const ver = marketRun === 'RTM' ? '3' : '12';
    const url = `https://oasis.caiso.com/oasisapi/SingleZip?resultformat=6&queryname=${qn}&version=${ver}&startdatetime=${f(st)}&enddatetime=${f(en)}&market_run_id=${marketRun}&node=${encodeURIComponent(resolvedNode)}`;
    try {
      const resp = await fetchOasis(url, { deadline: oasisDeadline });
      if (resp) {
        const rows = allBuckets(await inflateZipSingleCsv(Buffer.from(await resp.arrayBuffer())));
        if (rows.length) {
          const vals = rows.map(r => r.lmp);
          const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
          const mn = Math.min(...vals); const mx = Math.max(...vals);
          const dateStr = `${dayMode.y}-${pad(dayMode.m + 1)}-${pad(dayMode.d)}`;
          const summary = `GRID POWER PRICE (CAISO OASIS, historical): ${mapped.hub} ${marketRun} LMP on ${dateStr} (Pacific operating day, ${rows.length} ${marketRun === 'RTM' ? '5-minute' : 'hourly'} intervals): average $${avg.toFixed(2)}/MWh ($${(avg / 1000).toFixed(4)}/kWh), min $${mn.toFixed(2)}, max $${mx.toFixed(2)}. Node: ${resolvedNode}. No time of day was given, so the daily average is reported.`;
          return { ok: true, status: 'confirmed', lmp_usd_per_mwh: Math.round(avg * 100) / 100, daily_min_usd_per_mwh: mn, daily_max_usd_per_mwh: mx, intervals: rows.length, node_or_zone: resolvedNode, market: marketRun, trade_date: dateStr, currency: 'USD', hub: mapped.hub, iso: 'CAISO', verdict: 'SETTLEMENT_PRICE_VERIFIED', summary, explanation: summary, reason: summary, answer: summary, results: [summary], confidence: 0.95, intent: 'GRID_POWER_PRICE_GENERAL', provenance: { source_kind: 'iso_rto_market_operator', source_url: url, authority: 'California Independent System Operator (CAISO) OASIS' }, as_of: new Date().toISOString() };
        }
      }
    } catch { /* fall through to the hourly path */ }
  }

  // If explicit interval_start was provided, query strictly that hour; otherwise allow -1h fallback if current operating hour is not yet posted
  const candidateOffsets = hasExplicitInterval ? [0] : [0, -3600 * 1000];
  let lastError = null;

  for (const offsetMs of candidateOffsets) {
    const targetDate = new Date(baseDate.getTime() + offsetMs);
    const ymd = `${targetDate.getUTCFullYear()}${pad(targetDate.getUTCMonth() + 1)}${pad(targetDate.getUTCDate())}`;
    const hr = pad(targetDate.getUTCHours());
    const nextHrDate = new Date(Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), targetDate.getUTCDate(), Number(hr) + 1, 0, 0));
    const ymdEnd = `${nextHrDate.getUTCFullYear()}${pad(nextHrDate.getUTCMonth() + 1)}${pad(nextHrDate.getUTCDate())}`;
    const hrEnd = pad(nextHrDate.getUTCHours());

    const queryName = marketRun === 'RTM' ? 'PRC_INTVL_LMP' : 'PRC_LMP';
    const version = marketRun === 'RTM' ? '3' : '12';
    const oasisUrl = `https://oasis.caiso.com/oasisapi/SingleZip?resultformat=6&queryname=${queryName}&version=${version}&startdatetime=${ymd}T${hr}:00-0000&enddatetime=${ymdEnd}T${hrEnd}:00-0000&market_run_id=${marketRun}&node=${encodeURIComponent(resolvedNode)}`;

    const cacheKey = `${resolvedNode}|${marketRun}|${ymd}${hr}|${hasExplicitInterval ? Math.floor(parsedExplicitMs / 300000) : 'auto'}`;
    const cached = caisoLiveCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 60000) {
      return { ...cached.payload, as_of: new Date().toISOString() };
    }

    try {
      const resp = await fetchOasis(oasisUrl, { deadline: oasisDeadline });
      if (resp && resp.ok) {
        const buf = Buffer.from(await resp.arrayBuffer());
        const csv = await inflateZipSingleCsv(buf);
        const parsed = parseCaisoCsvLmp(csv, hasExplicitInterval ? parsedExplicitMs : null);
        if (parsed && typeof parsed.LMP === 'number') {
          const priceMwh = Math.round(parsed.LMP * 10000) / 10000;
          const energy = parsed.MCE !== undefined ? Math.round(parsed.MCE * 10000) / 10000 : null;
          const cong = parsed.MCC !== undefined ? Math.round(parsed.MCC * 10000) / 10000 : null;
          const loss = parsed.MCL !== undefined ? Math.round(parsed.MCL * 10000) / 10000 : null;
          const intervalOut = parsed.intervalStart || `${targetDate.toISOString().slice(0, 13)}:00:00Z`;
          const summary = `GRID POWER PRICE (LIVE CAISO OASIS): ${mapped.hub} ${marketRun} LMP = $${priceMwh.toFixed(2)}/MWh ($${(priceMwh / 1000).toFixed(4)}/kWh) for interval ${intervalOut}. Node: ${resolvedNode}.${cong !== null ? ` MCC: $${cong.toFixed(2)}.` : ''}`;
          const result = {
            ok: true,
            status: 'confirmed',
            lmp_usd_per_mwh: priceMwh,
            node_or_zone: resolvedNode,
            market: marketRun,
            interval_start: intervalOut,
            currency: 'USD',
            hub: mapped.hub,
            iso: 'CAISO',
            node_id: resolvedNode,
            price_mwh: priceMwh,
            price_kwh: Math.round((priceMwh / 1000) * 1e6) / 1e6,
            energy_component: energy,
            congestion_component: cong,
            loss_component: loss,
            verdict: 'SETTLEMENT_PRICE_VERIFIED',
            summary,
            explanation: summary,
            reason: summary,
            answer: summary,
            results: [summary],
            confidence: 1.0,
            intent: 'GRID_POWER_PRICE_GENERAL',
            provenance: {
              source_kind: 'iso_rto_market_operator',
              source_url: oasisUrl,
              authority: 'California Independent System Operator (CAISO) OASIS Live API'
            },
            as_of: new Date().toISOString()
          };
          caisoLiveCache.set(cacheKey, { ts: Date.now(), payload: result });
          return result;
        }
      }
    } catch (err) {
      lastError = err;
    }
  }

  if (lastError) {
    const summary = `GRID POWER LIVE FEED UNAVAILABLE: CAISO OASIS query failed (${lastError.message}). No synthetic price emitted.`;
    return {
      ok: false,
      status: 'live_feed_unavailable',
      lmp_usd_per_mwh: null,
      node_or_zone: resolvedNode,
      market: marketRun,
      interval_start: interval_start || null,
      currency: 'USD',
      verdict: 'LIVE_FEED_UNAVAILABLE',
      summary,
      explanation: summary,
      reason: summary,
      answer: summary,
      results: [summary],
      confidence: 0.0,
      intent: 'GRID_POWER_PRICE_GENERAL',
      as_of: new Date().toISOString()
    };
  }

  const exhausted = Date.now() >= oasisDeadline;
  const summary = exhausted
    ? `GRID POWER LIVE FEED UNAVAILABLE: CAISO OASIS did not answer within ${Math.round(caisoBudgetMs() / 1000)}s for ${resolvedNode} (${marketRun}), so the attempt was abandoned rather than left hanging. No synthetic price emitted.`
    : `GRID POWER LIVE FEED UNAVAILABLE: CAISO OASIS returned no LMP rows for ${resolvedNode} (${marketRun}).`;
  return {
    ok: false,
    status: 'live_feed_unavailable',
    lmp_usd_per_mwh: null,
    node_or_zone: resolvedNode,
    market: marketRun,
    interval_start: interval_start || null,
    currency: 'USD',
    verdict: 'LIVE_FEED_UNAVAILABLE',
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    results: [summary],
    confidence: 0.0,
    intent: 'GRID_POWER_PRICE_GENERAL',
    as_of: new Date().toISOString()
  };
}

/**
 * Synchronous stub deprecated for live telemetry — retained only so legacy callers fail transparently.
 */
export function getGridPowerPrice(params = {}) {
  const hub = String(params.node_or_zone || params.hub || params.iso || 'NP15').trim();
  const summary = `Synchronous static grid pricing disabled for ${hub}. Call async getLiveGridPowerPrice() for live CAISO OASIS telemetry.`;
  return {
    ok: false,
    status: 'deprecated_sync_stub',
    lmp_usd_per_mwh: null,
    node_or_zone: hub,
    verdict: 'DEPRECATED_SYNC_CALL',
    summary,
    explanation: summary,
    confidence: 0.0,
    intent: 'GRID_POWER_PRICE_GENERAL'
  };
}
