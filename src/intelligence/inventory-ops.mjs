/**
 * Inventory operations — WAREHOUSE_INVENTORY and SKU_IN_STOCK.
 *
 * Mission 16 (Business & Commerce) permits permissioned or synthetic inventory
 * records, so both intents are answered deterministically over records supplied
 * in the request. Nothing is invented: a row that cannot be computed is reported
 * as unknown with the missing input named, never guessed.
 */

const DAYS_PER_WEEK = 7;

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function pick(obj, ...keys) {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  return null;
}

function parseRecords(params) {
  const raw = params.records ?? params.rows ?? params.snapshot ?? params.inventory ?? params.stock;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function ageHours(observedAt, now) {
  if (!observedAt) return null;
  const t = Date.parse(observedAt);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, (now - t) / 3600000);
}

/**
 * Days of cover and stockout risk per SKU/location.
 * @param {object} params — records[], horizon_weeks, max_age_hours
 */
export function runWarehouseInventory(params = {}) {
  const records = parseRecords(params);
  const now = params.now ? Date.parse(params.now) : Date.now();
  const horizonWeeks = num(params.horizon_weeks ?? params.horizonWeeks ?? params.weeks) ?? 4;
  const maxAgeHours = num(params.max_age_hours ?? params.maxAgeHours) ?? 24;
  const horizonDays = horizonWeeks * DAYS_PER_WEEK;

  if (records.length === 0) {
    return {
      verified: false,
      intent: 'WAREHOUSE_INVENTORY',
      reason: 'no_stock_records',
      answer: 'unverified',
      detail:
        'No stock records were supplied. Days of cover cannot be computed without on-hand quantity and demand for each SKU and location.',
      required_inputs: ['records[].sku', 'records[].location', 'records[].on_hand', 'records[].weekly_demand'],
      limitations: ['No ERP, WMS or supplier feed was queried. Supply records to compute cover.'],
    };
  }

  const rows = [];
  const unknown = [];

  for (const r of records) {
    const sku = String(pick(r, 'sku', 'SKU', 'item', 'product') ?? '').trim();
    const location = String(pick(r, 'location', 'warehouse', 'site', 'store') ?? '').trim();
    const onHand = num(pick(r, 'on_hand', 'onHand', 'stock', 'quantity', 'qty'));
    const weeklyDemand = num(pick(r, 'weekly_demand', 'weeklyDemand', 'demand', 'sales_per_week'));
    const leadTime = num(pick(r, 'lead_time_days', 'leadTimeDays', 'lead_time'));
    const observedAt = pick(r, 'observed_at', 'observedAt', 'as_of', 'timestamp');

    if (!sku || onHand === null || weeklyDemand === null || weeklyDemand <= 0) {
      unknown.push({
        sku: sku || null,
        location: location || null,
        status: 'unknown',
        missing: [
          !sku && 'sku',
          onHand === null && 'on_hand',
          weeklyDemand === null && 'weekly_demand',
          weeklyDemand !== null && weeklyDemand <= 0 && 'weekly_demand (must be > 0)',
        ].filter(Boolean),
      });
      continue;
    }

    const staleHours = ageHours(observedAt, now);
    const stale = staleHours !== null && staleHours > maxAgeHours;
    const dailyDemand = weeklyDemand / DAYS_PER_WEEK;
    const daysOfCover = dailyDemand > 0 ? onHand / dailyDemand : null;

    rows.push({
      sku,
      location: location || null,
      on_hand: onHand,
      weekly_demand: weeklyDemand,
      days_of_cover: daysOfCover === null ? null : Number(daysOfCover.toFixed(1)),
      stockout_within_horizon: stale || daysOfCover === null ? null : daysOfCover < horizonDays,
      lead_time_days: leadTime,
      observed_at: observedAt || null,
      age_hours: staleHours === null ? null : Number(staleHours.toFixed(1)),
      status: stale ? 'stale' : 'computed',
      ...(stale ? { reason: `record older than ${maxAgeHours}h` } : {}),
    });
  }

  const priority = rows
    .filter((r) => r.stockout_within_horizon === true)
    .sort((a, b) => a.days_of_cover - b.days_of_cover)
    .map((r) => ({ sku: r.sku, location: r.location, days_of_cover: r.days_of_cover }));

  return {
    verified: rows.some((r) => r.status === 'computed'),
    intent: 'WAREHOUSE_INVENTORY',
    as_of: new Date(now).toISOString(),
    horizon_weeks: horizonWeeks,
    rows,
    priority,
    unknown,
    answer: priority.length > 0 ? 'stockout_risk' : rows.length > 0 ? 'covered' : 'unverified',
    assumptions: [
      'Demand is taken as supplied and assumed to continue at the stated weekly rate.',
      'Days of cover is on-hand divided by daily demand; it ignores inbound purchase orders unless supplied as on_hand.',
    ],
    limitations: [
      'Computed only from the records supplied in this request; no ERP or WMS was queried.',
      'Rows older than max_age_hours are reported stale rather than used as current stock.',
    ],
  };
}

/**
 * In-stock status per SKU/location, distinguishing unknown from out of stock.
 * @param {object} params — records[], max_age_hours
 */
export function runSkuInStock(params = {}) {
  const records = parseRecords(params);
  const now = params.now ? Date.parse(params.now) : Date.now();
  const maxAgeHours = num(params.max_age_hours ?? params.maxAgeHours) ?? 24;

  if (records.length === 0) {
    return {
      verified: false,
      intent: 'SKU_IN_STOCK',
      reason: 'no_stock_records',
      answer: 'unverified',
      detail: 'No stock records were supplied, so in-stock status cannot be established for any SKU.',
      required_inputs: ['records[].sku', 'records[].on_hand or records[].in_stock', 'records[].observed_at'],
      limitations: ['No retailer or marketplace feed was queried. Supply records to answer.'],
    };
  }

  const results = records.map((r) => {
    const sku = String(pick(r, 'sku', 'SKU', 'item', 'product') ?? '').trim() || null;
    const location = String(pick(r, 'location', 'warehouse', 'store', 'site') ?? '').trim() || null;
    const observedAt = pick(r, 'observed_at', 'observedAt', 'as_of', 'timestamp');
    const explicit = pick(r, 'in_stock', 'inStock', 'available');
    const onHand = num(pick(r, 'on_hand', 'onHand', 'stock', 'quantity', 'qty'));
    const staleHours = ageHours(observedAt, now);
    const stale = staleHours !== null && staleHours > maxAgeHours;

    let inStock = null;
    if (typeof explicit === 'boolean') inStock = explicit;
    else if (typeof explicit === 'string' && /^(true|yes|in.?stock|available)$/i.test(explicit.trim())) inStock = true;
    else if (typeof explicit === 'string' && /^(false|no|out.?of.?stock|unavailable)$/i.test(explicit.trim())) inStock = false;
    else if (onHand !== null) inStock = onHand > 0;

    const status = inStock === null ? 'unknown' : stale ? 'stale' : inStock ? 'in_stock' : 'out_of_stock';

    return {
      sku,
      location,
      in_stock: stale ? null : inStock,
      status,
      on_hand: onHand,
      observed_at: observedAt || null,
      age_hours: staleHours === null ? null : Number(staleHours.toFixed(1)),
      ...(inStock === null ? { missing: ['in_stock or on_hand'] } : {}),
      ...(stale ? { reason: `record older than ${maxAgeHours}h; status not asserted` } : {}),
    };
  });

  const known = results.filter((r) => r.status === 'in_stock' || r.status === 'out_of_stock');
  return {
    verified: known.length > 0,
    intent: 'SKU_IN_STOCK',
    as_of: new Date(now).toISOString(),
    results,
    // summary is the human-facing string the response contract promises; the counts
    // live beside it, so callers never receive "[object Object]" as an answer.
    summary: `${known.filter((r) => r.in_stock).length} in stock, ${known.filter((r) => !r.in_stock).length} out of stock and ${results.length - known.length} unknown across ${results.length} supplied record(s).`,
    counts: {
      in_stock: known.filter((r) => r.in_stock).length,
      out_of_stock: known.filter((r) => !r.in_stock).length,
      unknown: results.length - known.length,
    },
    answer: known.length === 0 ? 'unverified' : known.some((r) => r.in_stock) ? 'in_stock' : 'out_of_stock',
    assumptions: ['A record with on_hand greater than zero is treated as in stock when no explicit flag is supplied.'],
    limitations: [
      'Status reflects only the supplied snapshot, not a live retailer or marketplace feed.',
      'Stale records are reported as unknown instead of being asserted as in stock.',
    ],
  };
}
