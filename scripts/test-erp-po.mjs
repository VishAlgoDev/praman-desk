#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  normalizePurchaseOrder,
  auditPurchaseOrder,
  verifyErpSignature,
} from '../src/integrations/erp-po.mjs';

const fixture = (name) => JSON.parse(fs.readFileSync(`data/fixtures/erp-po/${name}`, 'utf8'));
let pass = 0;
const ok = (cond, label) => {
  assert.ok(cond, label);
  pass += 1;
  console.log(`PASS  ${label}`);
};

// NetSuite: normalizes and reconciles.
const ns = normalizePurchaseOrder(fixture('netsuite-po.json'));
ok(ns.ok && ns.po.source === 'netsuite', 'netsuite: shape recognized');
ok(ns.po.po_number === 'NS-PO-10482' && ns.po.vendor === 'Schaeffler AG' && ns.po.currency === 'EUR', 'netsuite: header mapped');
ok(ns.po.line_items.length === 2 && ns.po.line_items[0].line_total === 1205, 'netsuite: line items mapped');
const nsAudit = auditPurchaseOrder(ns.po);
ok(nsAudit.verdict === 'VERIFIED' && nsAudit.verified === true, 'netsuite: arithmetic reconciles');

// SAP: normalizes and reconciles.
const sap = normalizePurchaseOrder(fixture('sap-po.json'));
ok(sap.ok && sap.po.source === 'sap', 'sap: shape recognized');
ok(sap.po.po_number === '4500012345' && sap.po.grand_total === 3025, 'sap: header mapped');
const sapAudit = auditPurchaseOrder(sap.po);
ok(sapAudit.verdict === 'VERIFIED' && sapAudit.computed_subtotal === 2750, 'sap: arithmetic reconciles');

// Under-delivery splits from clean reconciliation.
const under = normalizePurchaseOrder(fixture('under-delivery.json'));
const underAudit = auditPurchaseOrder(under.po);
ok(underAudit.verdict === 'PARTIAL_DELIVERY', 'under-delivery: verdict is PARTIAL_DELIVERY');
ok(underAudit.discrepancies.some((d) => /shortfall 40/.test(d.detail)), 'under-delivery: shortfall is quantified');

// Unknown shape never partially maps.
const unknown = normalizePurchaseOrder(fixture('unknown-shape.json'));
ok(unknown.ok === false && unknown.reason === 'unknown_shape', 'unknown shape: rejected, not partially mapped');

// Arithmetic error is caught.
const broken = normalizePurchaseOrder(fixture('netsuite-po.json'));
broken.po.line_items[0].line_total = 1200;
ok(auditPurchaseOrder(broken.po).verdict === 'DISCREPANCY', 'line arithmetic error: DISCREPANCY');

// Over-cap holds the order.
const capped = normalizePurchaseOrder(fixture('netsuite-po.json'));
capped.po.approval_cap = 1000;
ok(auditPurchaseOrder(capped.po).verdict === 'HELD', 'over approval cap: HELD');

// Missing line items abstains.
const empty = auditPurchaseOrder({ po_number: 'X', currency: 'EUR', line_items: [] });
ok(empty.verdict === 'insufficient_evidence', 'no line items: insufficient_evidence');

// Signature: correct, tampered, stale, malformed, unconfigured.
const secret = 'test-secret-value';
const body = JSON.stringify(fixture('netsuite-po.json'));
const ts = Math.floor(Date.now() / 1000);
const sign = (b, t, s = secret) => crypto.createHmac('sha256', s).update(`${t}.${b}`).digest('hex');
const secrets = [{ name: 'ERP_PO_WEBHOOK_SECRET', value: secret }];

ok(verifyErpSignature({ rawBody: body, signature: sign(body, ts), timestamp: ts, secrets }).ok === true, 'signature: valid signature accepted');
ok(verifyErpSignature({ rawBody: body + ' ', signature: sign(body, ts), timestamp: ts, secrets }).reason === 'signature_mismatch', 'signature: one altered byte rejected');
ok(verifyErpSignature({ rawBody: body, signature: sign(body, ts), timestamp: ts - 4000, secrets }).reason === 'timestamp_out_of_window', 'signature: stale timestamp rejected');
ok(verifyErpSignature({ rawBody: body, signature: 'deadbeef', timestamp: ts, secrets }).reason === 'malformed_signature', 'signature: malformed hex rejected');
ok(verifyErpSignature({ rawBody: body, signature: sign(body, ts), timestamp: ts, secrets: [] }).reason === 'webhook_not_configured', 'signature: unconfigured secret fails closed');
ok(verifyErpSignature({ rawBody: body, signature: sign(body, ts, 'other'), timestamp: ts, secrets }).reason === 'signature_mismatch', 'signature: wrong secret rejected');

console.log(`\n${pass}/${pass} ERP purchase-order assertions passed`);
