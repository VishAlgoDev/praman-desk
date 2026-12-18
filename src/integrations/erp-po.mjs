/**
 * ERP purchase-order ingestion.
 *
 * Maps NetSuite and SAP payloads into one normalized purchase order, then
 * audits the arithmetic. Authentication happens on the raw bytes before any
 * parsing, so a payload that fails the signature never reaches the engine.
 */
import crypto from 'node:crypto';

export const SIGNATURE_HEADER = 'x-praman-signature';
export const TIMESTAMP_HEADER = 'x-praman-timestamp';
export const MAX_BODY_BYTES = 256 * 1024;
const DEFAULT_WINDOW_SEC = 300;
const CENT = 0.01;

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function text(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

/** Reads the request body as raw text, preserving the exact bytes for HMAC. */
export function readRawBody(req, maxBytes = MAX_BODY_BYTES) {
  if (typeof req.body === 'string') return Promise.resolve(req.body);
  if (req.body && typeof req.body === 'object') return Promise.resolve(JSON.stringify(req.body));
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buf.length;
      if (bytes > maxBytes) {
        settled = true;
        req.pause();
        const err = new Error(`Request body too large (max ${maxBytes} bytes)`);
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

/** Every configured webhook secret, so a vendor-specific secret can win. */
export function configuredSecrets(env = process.env) {
  const out = [];
  if (env.ERP_PO_WEBHOOK_SECRET) out.push({ name: 'ERP_PO_WEBHOOK_SECRET', value: env.ERP_PO_WEBHOOK_SECRET });
  for (const [k, v] of Object.entries(env)) {
    if (/^ERP_PO_WEBHOOK_SECRET_/.test(k) && v) out.push({ name: k, value: v });
  }
  return out;
}

function safeEqualHex(a, b) {
  const ba = Buffer.from(String(a), 'hex');
  const bb = Buffer.from(String(b), 'hex');
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * Verifies HMAC-SHA256 over `${timestamp}.${rawBody}`.
 * @returns {{ok: boolean, reason?: string, secretName?: string}}
 */
export function verifyErpSignature({ rawBody, signature, timestamp, secrets, nowMs = Date.now(), windowSec = DEFAULT_WINDOW_SEC }) {
  if (!secrets || secrets.length === 0) return { ok: false, reason: 'webhook_not_configured' };
  const sig = text(signature).replace(/^sha256=/i, '');
  const ts = text(timestamp);
  if (!sig || !ts) return { ok: false, reason: 'missing_signature' };
  if (!/^[0-9a-f]{64}$/i.test(sig)) return { ok: false, reason: 'malformed_signature' };

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum)) return { ok: false, reason: 'malformed_timestamp' };
  const skewSec = Math.abs(Math.floor(nowMs / 1000) - tsNum);
  if (skewSec > windowSec) return { ok: false, reason: 'timestamp_out_of_window' };

  const signed = `${ts}.${rawBody}`;
  for (const { name, value } of secrets) {
    const expected = crypto.createHmac('sha256', value).update(signed).digest('hex');
    if (safeEqualHex(expected, sig)) return { ok: true, secretName: name };
  }
  return { ok: false, reason: 'signature_mismatch' };
}

function netsuiteItems(payload) {
  const rows = Array.isArray(payload.item) ? payload.item : Array.isArray(payload.items) ? payload.items : [];
  return rows.map((r) => ({
    sku: text(r.item ?? r.sku ?? r.name),
    quantity: num(r.quantity ?? r.qty),
    unit_price: num(r.rate ?? r.unitprice ?? r.unit_price),
    line_total: num(r.amount ?? r.line_total ?? r.total),
    received: num(r.quantityreceived ?? r.received ?? r.quantity_received),
  }));
}

function sapItems(payload) {
  const rows = Array.isArray(payload.items) ? payload.items : Array.isArray(payload.item) ? payload.item : [];
  return rows.map((r) => ({
    sku: text(r.MATNR ?? r.sku ?? r.material),
    quantity: num(r.MENGE ?? r.quantity),
    unit_price: num(r.NETPR ?? r.unit_price),
    line_total: num(r.NETWR ?? r.line_total),
    received: num(r.WEMNG ?? r.received ?? r.quantity_received),
  }));
}

/**
 * Maps a payload into the normalized contract.
 * Unknown shapes are rejected rather than partially mapped.
 */
export function normalizePurchaseOrder(payload) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, reason: 'not_an_object', detail: 'The webhook body must be a JSON object.' };
  }
  const isSap = 'EBELN' in payload || 'LIFNR' in payload || 'WAERS' in payload;
  const isNetsuite = 'tranid' in payload || 'entity' in payload || 'item' in payload;

  if (!isSap && !isNetsuite) {
    return {
      ok: false,
      reason: 'unknown_shape',
      detail:
        'The payload matches neither the NetSuite shape (tranid, entity, item[]) nor the SAP shape (EBELN, LIFNR, items[]). Nothing is guessed from an unrecognized document.',
    };
  }

  if (isSap) {
    return {
      ok: true,
      po: {
        source: 'sap',
        po_number: text(payload.EBELN ?? payload.po_number) || null,
        vendor: text(payload.LIFNR_NAME ?? payload.LIFNR ?? payload.vendor) || null,
        currency: (text(payload.WAERS ?? payload.currency) || 'USD').toUpperCase(),
        line_items: sapItems(payload),
        subtotal: num(payload.NETWR ?? payload.subtotal),
        tax: num(payload.MWSBT ?? payload.tax),
        shipping: num(payload.FRKST ?? payload.shipping),
        grand_total: num(payload.grand_total ?? payload.total ?? payload.NETWR),
        approval_cap: num(payload.approval_cap ?? payload.budget_cap),
      },
    };
  }

  const entity = payload.entity && typeof payload.entity === 'object' ? payload.entity : null;
  return {
    ok: true,
    po: {
      source: 'netsuite',
      po_number: text(payload.tranid ?? payload.po_number) || null,
      vendor: text(entity?.name ?? entity ?? payload.vendor) || null,
      currency: (text(payload.currency ?? payload.currencyname) || 'USD').toUpperCase(),
      line_items: netsuiteItems(payload),
      subtotal: num(payload.subtotal),
      tax: num(payload.taxTotal ?? payload.tax),
      shipping: num(payload.shippingCost ?? payload.shipping),
      grand_total: num(payload.total ?? payload.grand_total),
      approval_cap: num(payload.approval_cap ?? payload.budget_cap),
    },
  };
}

/** Arithmetic and delivery audit over the normalized order. */
export function auditPurchaseOrder(po) {
  const discrepancies = [];
  const items = Array.isArray(po.line_items) ? po.line_items : [];

  if (items.length === 0) {
    return {
      verified: false,
      verdict: 'insufficient_evidence',
      reason: 'no_line_items',
      discrepancies: [{ field: 'line_items', detail: 'No line items were supplied, so the order total cannot be checked.' }],
      summary: 'No line items were supplied. The order arithmetic cannot be checked, so no verdict is given.',
    };
  }

  let computedSubtotal = 0;
  for (const item of items) {
    const label = item.sku || '(unnamed line)';
    if (item.quantity === null || item.unit_price === null) {
      discrepancies.push({ field: `line:${label}`, detail: 'Line is missing quantity or unit price, so its total cannot be checked.' });
      continue;
    }
    const expected = Number((item.quantity * item.unit_price).toFixed(2));
    computedSubtotal += expected;
    if (item.line_total !== null && Math.abs(expected - item.line_total) > CENT) {
      discrepancies.push({
        field: `line:${label}`,
        detail: `Line total ${item.line_total} does not equal ${item.quantity} x ${item.unit_price} = ${expected}.`,
        expected,
        found: item.line_total,
      });
    }
    if (item.received !== null && item.received < item.quantity) {
      discrepancies.push({
        field: `received:${label}`,
        detail: `Received ${item.received} of ${item.quantity} ordered (shortfall ${Number((item.quantity - item.received).toFixed(3))}).`,
        expected: item.quantity,
        found: item.received,
        kind: 'under_delivery',
      });
    }
  }

  computedSubtotal = Number(computedSubtotal.toFixed(2));

  if (po.subtotal !== null && Math.abs(computedSubtotal - po.subtotal) > CENT) {
    discrepancies.push({
      field: 'subtotal',
      detail: `Stated subtotal ${po.subtotal} does not equal the sum of line totals ${computedSubtotal}.`,
      expected: computedSubtotal,
      found: po.subtotal,
    });
  }

  const subtotalForTotal = po.subtotal !== null ? po.subtotal : computedSubtotal;
  if (po.grand_total !== null && (po.tax !== null || po.shipping !== null)) {
    const expectedTotal = Number((subtotalForTotal + (po.tax ?? 0) + (po.shipping ?? 0)).toFixed(2));
    if (Math.abs(expectedTotal - po.grand_total) > CENT) {
      discrepancies.push({
        field: 'grand_total',
        detail: `Stated total ${po.grand_total} does not equal subtotal ${subtotalForTotal} + tax ${po.tax ?? 0} + shipping ${po.shipping ?? 0} = ${expectedTotal}.`,
        expected: expectedTotal,
        found: po.grand_total,
      });
    }
  }

  if (po.approval_cap !== null && po.grand_total !== null && po.grand_total > po.approval_cap) {
    discrepancies.push({
      field: 'approval_cap',
      detail: `Order total ${po.grand_total} exceeds the approval cap ${po.approval_cap}.`,
      expected: po.approval_cap,
      found: po.grand_total,
      kind: 'over_cap',
    });
  }

  const underDelivery = discrepancies.filter((d) => d.kind === 'under_delivery');
  const overCap = discrepancies.filter((d) => d.kind === 'over_cap');
  const arithmetic = discrepancies.filter((d) => !d.kind);

  let verdict;
  if (overCap.length > 0) verdict = 'HELD';
  else if (arithmetic.length > 0) verdict = 'DISCREPANCY';
  else if (underDelivery.length > 0) verdict = 'PARTIAL_DELIVERY';
  else verdict = 'VERIFIED';

  const summary =
    verdict === 'VERIFIED'
      ? `Order ${po.po_number || '(unnumbered)'} reconciles: ${items.length} line${items.length === 1 ? '' : 's'}, subtotal ${computedSubtotal} ${po.currency}, total ${po.grand_total ?? 'not stated'} ${po.currency}.`
      : `Order ${po.po_number || '(unnumbered)'} does not reconcile: ${discrepancies.map((d) => d.detail).join(' ')}`;

  return {
    verified: verdict === 'VERIFIED',
    verdict,
    reason: verdict === 'VERIFIED' ? 'arithmetic_and_delivery_reconcile' : verdict.toLowerCase(),
    discrepancies,
    computed_subtotal: computedSubtotal,
    lines_checked: items.length,
    summary,
  };
}
