#!/usr/bin/env node
import assert from 'node:assert/strict';
import { runWarehouseInventory, runSkuInStock } from '../src/intelligence/inventory-ops.mjs';

const NOW = '2026-12-18T10:00:00Z';
let pass = 0;
const ok = (cond, label) => {
  assert.ok(cond, label);
  pass += 1;
  console.log(`PASS  ${label}`);
};

// WAREHOUSE_INVENTORY: no records is unverified, not a guess.
const empty = runWarehouseInventory({ now: NOW });
ok(empty.verified === false && empty.reason === 'no_stock_records', 'warehouse: no records reports unverified');
ok(empty.answer === 'unverified' && empty.required_inputs.includes('records[].weekly_demand'), 'warehouse: names the missing inputs');

// WAREHOUSE_INVENTORY: cover, risk, stale and unknown in one snapshot.
const wh = runWarehouseInventory({
  now: NOW,
  horizon_weeks: 4,
  records: [
    { sku: 'BRG-6205', location: 'RTM-1', on_hand: 1400, weekly_demand: 350, observed_at: '2026-12-18T08:00:00Z' },
    { sku: 'BRG-6206', location: 'RTM-1', on_hand: 60, weekly_demand: 140, observed_at: '2026-12-18T08:00:00Z' },
    { sku: 'BRG-6207', location: 'HAM-2', on_hand: 900, weekly_demand: 100, observed_at: '2026-12-10T08:00:00Z' },
    { sku: 'BRG-6208', location: 'HAM-2', on_hand: 500, observed_at: '2026-12-18T08:00:00Z' },
  ],
});
ok(wh.verified === true, 'warehouse: verified when at least one row computes');
const byCode = Object.fromEntries(wh.rows.map((r) => [r.sku, r]));
ok(byCode['BRG-6205'].days_of_cover === 28 && byCode['BRG-6205'].stockout_within_horizon === false, 'warehouse: healthy SKU computes 28 days of cover, not at risk');
ok(byCode['BRG-6206'].days_of_cover === 3 && byCode['BRG-6206'].stockout_within_horizon === true, 'warehouse: thin SKU computes 3 days of cover, at risk');
ok(byCode['BRG-6207'].status === 'stale' && byCode['BRG-6207'].stockout_within_horizon === null, 'warehouse: stale record is not asserted');
ok(wh.priority.length === 1 && wh.priority[0].sku === 'BRG-6206', 'warehouse: priority list holds only the at-risk SKU');
ok(wh.unknown.length === 1 && wh.unknown[0].missing.includes('weekly_demand'), 'warehouse: row without demand is reported unknown');
ok(wh.answer === 'stockout_risk', 'warehouse: answer reflects the at-risk SKU');

// WAREHOUSE_INVENTORY: horizon widens the risk set without changing cover.
const wide = runWarehouseInventory({
  now: NOW,
  horizon_weeks: 8,
  records: [{ sku: 'X', location: 'A', on_hand: 200, weekly_demand: 50, observed_at: NOW }],
});
ok(wide.rows[0].days_of_cover === 28 && wide.rows[0].stockout_within_horizon === true, 'warehouse: 28 days of cover is at risk under an 8-week horizon');

// SKU_IN_STOCK: explicit flags, zero on hand, stale and missing.
const sku = runSkuInStock({
  now: NOW,
  records: [
    { sku: 'A', location: 'S1', in_stock: true, observed_at: NOW },
    { sku: 'B', location: 'S1', in_stock: false, observed_at: NOW },
    { sku: 'C', location: 'S2', on_hand: 0, observed_at: NOW },
    { sku: 'D', location: 'S2', in_stock: true, observed_at: '2026-12-15T00:00:00Z' },
    { sku: 'E', location: 'S3', observed_at: NOW },
  ],
});
const s = Object.fromEntries(sku.results.map((r) => [r.sku, r]));
ok(s.A.status === 'in_stock' && s.A.in_stock === true, 'sku: explicit true is in stock');
ok(s.B.status === 'out_of_stock', 'sku: explicit false is out of stock');
ok(s.C.status === 'out_of_stock', 'sku: zero on hand is out of stock');
ok(s.D.status === 'stale' && s.D.in_stock === null, 'sku: stale record does not assert a status');
ok(s.E.status === 'unknown' && s.E.missing.includes('in_stock or on_hand'), 'sku: missing data is unknown, not out of stock');
ok(sku.counts.in_stock === 1 && sku.counts.out_of_stock === 2 && sku.counts.unknown === 2, 'sku: counts known and unknown separately');
ok(typeof sku.summary === 'string' && /1 in stock/.test(sku.summary), 'sku: summary is a sentence, not an object');

const skuEmpty = runSkuInStock({ now: NOW });
ok(skuEmpty.verified === false && skuEmpty.answer === 'unverified', 'sku: no records reports unverified');

console.log(`\n${pass}/${pass} inventory assertions passed`);
