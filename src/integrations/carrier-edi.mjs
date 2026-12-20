// Carrier EDI (ANSI X12 214 shipment status) and port manifest ingestion.
//
// Deterministic parsing only: no network calls, no keys, no inference beyond
// what the message states. An unrecognised status code is reported as an
// unrecognised code rather than mapped to a meaning the carrier did not send.

const AT7_STATUS = {
  AF: 'Departed pickup location',
  AH: 'Attempted delivery',
  AI: 'Shipment reconsigned',
  AJ: 'Tendered for delivery',
  AP: 'Delivery not completed',
  AR: 'Arrived at destination intermodal ramp',
  AV: 'Available for delivery',
  CD: 'Departed delivery location',
  CP: 'Completed loading at pickup location',
  D1: 'Completed unloading at delivery location',
  I1: 'In-gate at terminal',
  K1: 'Arrived at delivery location',
  OA: 'Out-gate from terminal',
  PR: 'Held by US Customs',
  SD: 'Shipment delayed',
  X1: 'Arrived at delivery location',
  X3: 'Arrived at pickup location',
  X4: 'Arrived at terminal location',
  X5: 'Arrived at delivery location',
  X6: 'En route to delivery location',
  X7: 'En route to pickup location',
  X8: 'En route to terminal location'
};

// D1 is the only code that states unloading finished at the delivery location.
// Arrival codes (K1/X1/X5) are not delivery and must not be read as such.
const DELIVERED_CODES = new Set(['D1']);
const DELAY_CODES = new Set(['SD', 'AP', 'AH']);
const HOLD_CODES = new Set(['PR']);

const TIME_BASIS = 'carrier-reported local times, compared without timezone conversion';

function clean(v) {
  return String(v == null ? '' : v).trim();
}

function x12Timestamp(date, time) {
  const d = clean(date);
  if (!/^\d{6}(\d{2})?$/.test(d)) return null;
  let year;
  let month;
  let day;
  if (d.length === 8) {
    year = Number(d.slice(0, 4));
    month = d.slice(4, 6);
    day = d.slice(6, 8);
  } else {
    const yy = Number(d.slice(0, 2));
    year = yy >= 50 ? 1900 + yy : 2000 + yy;
    month = d.slice(2, 4);
    day = d.slice(4, 6);
  }
  const t = clean(time);
  const hh = /^\d{4}/.test(t) ? t.slice(0, 2) : '00';
  const mm = /^\d{4}/.test(t) ? t.slice(2, 4) : '00';
  const ss = /^\d{6}/.test(t) ? t.slice(4, 6) : '00';
  const iso = `${year}-${month}-${day}T${hh}:${mm}:${ss}`;
  return Number.isNaN(new Date(iso).getTime()) ? null : iso;
}

function isoOrNull(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function looksLikeEdi214(text) {
  return /\bST\s*\*214\b/i.test(String(text || '')) || /\bAT7\s*\*/i.test(String(text || ''));
}

export function parseEdi214(text) {
  const raw = clean(text);
  if (!raw || !looksLikeEdi214(raw)) return null;
  const segments = raw
    .replace(/\r?\n/g, '')
    .split(/[~']/)
    .map((s) => s.trim())
    .filter(Boolean);

  let carrier = null;
  let proNumber = null;
  let shipmentId = null;
  let location = null;
  const events = [];
  const exceptions = [];

  for (const segment of segments) {
    const fields = segment.split('*');
    const id = clean(fields[0]).toUpperCase();
    if (id === 'B10') {
      shipmentId = clean(fields[1]) || shipmentId;
      carrier = clean(fields[2]) || carrier;
      proNumber = clean(fields[3]) || proNumber;
    } else if (id === 'L11') {
      const value = clean(fields[1]);
      if (!proNumber && value) proNumber = value;
    } else if (id === 'N4' || id === 'MS1') {
      const parts = [clean(fields[1]), clean(fields[2])].filter(Boolean);
      if (parts.length) location = parts.join(', ');
    } else if (id === 'AT7') {
      const code = clean(fields[1]).toUpperCase();
      if (!code) continue;
      const at = x12Timestamp(fields[4], fields[5]);
      events.push({
        code,
        description: AT7_STATUS[code] || `Carrier status code ${code} (not in the published 214 set)`,
        at,
        location
      });
      if (HOLD_CODES.has(code)) exceptions.push(`${AT7_STATUS[code]}${location ? ` at ${location}` : ''}`);
      if (DELAY_CODES.has(code)) exceptions.push(`${AT7_STATUS[code]}${location ? ` at ${location}` : ''}`);
    }
  }

  if (!events.length) return null;

  const delivered = [...events].reverse().find((e) => DELIVERED_CODES.has(e.code) && e.at);
  const estimated = [...events].reverse().find((e) => e.code === 'X6' || e.code === 'AF');
  const holds = events.filter((e) => HOLD_CODES.has(e.code));
  const delays = events.filter((e) => DELAY_CODES.has(e.code));

  return {
    source: 'edi214',
    carrier: carrier || null,
    shipment_id: shipmentId || null,
    pro_number: proNumber || null,
    events,
    last_event: events[events.length - 1] || null,
    delivered_at: delivered ? delivered.at : null,
    last_movement_at: estimated && estimated.at ? estimated.at : null,
    exceptions,
    held: holds.length > 0,
    delayed: delays.length > 0,
    time_basis: TIME_BASIS
  };
}

export function parsePortManifest(input) {
  let manifest = input;
  if (typeof input === 'string') {
    try {
      manifest = JSON.parse(input);
    } catch {
      return null;
    }
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return null;

  const container = clean(manifest.container || manifest.container_id || manifest.containerId) || null;
  const vessel = clean(manifest.vessel || manifest.vessel_name) || null;
  const voyage = clean(manifest.voyage || manifest.voyage_no) || null;
  const port = clean(manifest.port || manifest.port_code || manifest.terminal) || null;
  const eta = isoOrNull(manifest.eta || manifest.estimated_arrival || manifest.estimated_arrival_at);
  const dischargedAt = isoOrNull(manifest.discharged_at || manifest.discharge_date);
  const dischargeStatus = clean(manifest.discharge_status || manifest.status).toLowerCase() || null;
  const lastFreeDay = isoOrNull(manifest.last_free_day || manifest.last_free_date);
  const holds = Array.isArray(manifest.holds)
    ? manifest.holds.map((h) => clean(typeof h === 'string' ? h : h && (h.code || h.type))).filter(Boolean)
    : [];

  if (!container && !vessel && !eta && !dischargedAt) return null;

  const events = [];
  if (eta) events.push({ code: 'ETA', description: 'Carrier estimated arrival', at: eta, location: port });
  if (dischargedAt) events.push({ code: 'DISCHARGED', description: 'Container discharged from vessel', at: dischargedAt, location: port });
  if (lastFreeDay) events.push({ code: 'LAST_FREE_DAY', description: 'Last free day before demurrage', at: lastFreeDay, location: port });

  return {
    source: 'port_manifest',
    carrier: clean(manifest.carrier) || vessel || null,
    container,
    vessel,
    voyage,
    port,
    events,
    last_event: events[events.length - 1] || null,
    delivered_at: dischargeStatus === 'delivered' ? dischargedAt : null,
    eta,
    discharged_at: dischargedAt,
    discharge_status: dischargeStatus,
    last_free_day: lastFreeDay,
    exceptions: holds.map((h) => `Port hold: ${h}`),
    held: holds.length > 0,
    delayed: dischargeStatus === 'delayed' || dischargeStatus === 'rolled',
    time_basis: TIME_BASIS
  };
}

export function normalizeShipment(params = {}) {
  const edi = params.edi || params.edi214 || params.edi_214 || params.carrier_edi;
  if (edi) {
    const parsed = parseEdi214(edi);
    if (parsed) return parsed;
  }
  const manifest = params.manifest || params.port_manifest || params.portManifest;
  if (manifest) {
    const parsed = parsePortManifest(manifest);
    if (parsed) return parsed;
  }
  const text = params.query || params.question || params.prompt || params.q || params.text || params.shipment;
  if (text && looksLikeEdi214(text)) return parseEdi214(text);
  return null;
}

export function minutesOfDay(iso) {
  // Read the reported clock time literally: carrier times carry no zone, and
  // converting them through Date would shift them by the host's offset.
  const m = /T(\d{2}):(\d{2})/.exec(String(iso || ''));
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function compareToWindow(shipment, window) {
  const deliveredAt = shipment && shipment.delivered_at;
  if (!window || window.start == null || window.end == null) return { verdict: 'no_window', within_window: null, delivered_at: deliveredAt || null };
  if (!deliveredAt) return { verdict: shipment && shipment.held ? 'held' : 'not_delivered', within_window: null, delivered_at: null };
  const minute = minutesOfDay(deliveredAt);
  if (minute == null) return { verdict: 'unreadable_timestamp', within_window: null, delivered_at: deliveredAt };
  const inside = minute >= window.start && minute <= window.end;
  const delta = minute < window.start ? window.start - minute : minute > window.end ? minute - window.end : 0;
  return {
    verdict: inside ? 'within_window' : 'outside_window',
    within_window: inside,
    delivered_at: deliveredAt,
    minutes_outside: inside ? 0 : delta,
    direction: inside ? 'on_time' : minute < window.start ? 'early' : 'late'
  };
}

export function delayRiskFromShipment(shipment, promisedEta = null) {
  if (!shipment) return null;
  const factors = [];
  let probability = 0.08;

  if (shipment.held) {
    probability += 0.34;
    factors.push(...shipment.exceptions.filter((e) => /hold|customs/i.test(e)));
  }
  if (shipment.delayed) {
    probability += 0.28;
    factors.push('Carrier reported a delay status');
  }
  if (shipment.exceptions && shipment.exceptions.length && !shipment.held && !shipment.delayed) {
    probability += 0.1;
    factors.push(...shipment.exceptions);
  }

  const eta = shipment.eta || null;
  if (eta && promisedEta) {
    const etaMs = new Date(eta).getTime();
    const promiseMs = new Date(promisedEta).getTime();
    if (Number.isFinite(etaMs) && Number.isFinite(promiseMs)) {
      const hoursLate = (etaMs - promiseMs) / 3600000;
      if (hoursLate > 0) {
        probability += Math.min(0.4, hoursLate / 240);
        factors.push(`Carrier ETA is ${hoursLate.toFixed(1)}h past the promised time`);
      }
    }
  }
  if (shipment.delivered_at) {
    probability = Math.min(probability, 0.02);
    factors.push('Delivered: delay risk is historical, not forward-looking');
  }

  probability = Math.max(0, Math.min(0.95, Number(probability.toFixed(2))));
  const risk = probability >= 0.6 ? 'high' : probability >= 0.3 ? 'medium' : 'low';
  return { risk_level: risk, delay_probability: probability, factors };
}
