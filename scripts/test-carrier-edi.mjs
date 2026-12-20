#!/usr/bin/env node
// Carrier EDI 214 / port manifest ingestion feeding the three shipping intents.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseEdi214,
  parsePortManifest,
  normalizeShipment,
  compareToWindow,
  delayRiskFromShipment,
  minutesOfDay
} from '../src/integrations/carrier-edi.mjs';
import { verifyDeliveryWindow, estimateShipRateEta } from '../src/intelligence/catalog-domination-intents.mjs';
import { assessShipmentDelayRisk } from '../src/intelligence/expansion-intents.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => fs.readFileSync(path.join(here, '..', 'data', 'fixtures', 'carrier-edi', name), 'utf8');

let pass = 0;
const ok = (cond, label) => {
  assert.ok(cond, label);
  pass += 1;
  console.log(`PASS  ${label}`);
};

const deliveredEdi = fixture('214-delivered-in-window.edi');
const holdEdi = fixture('214-customs-hold.edi');
const manifestJson = fixture('manifest-uslax.json');

// --- 214 parsing -----------------------------------------------------------
const delivered = parseEdi214(deliveredEdi);
ok(delivered && delivered.carrier === 'FDEZ', '214: SCAC from B10');
ok(delivered.pro_number === '778100123', '214: PRO number from B10');
ok(delivered.events.length === 3, '214: one event per AT7 segment');
ok(delivered.delivered_at === '2026-12-05T10:30:00', '214: D1 yields the delivery timestamp in CCYYMMDD form');
ok(delivered.delayed === false && delivered.exceptions.length === 0, '214: a clean delivery reports no exception');

const hold = parseEdi214(holdEdi);
ok(hold.held === true, '214: PR is read as a customs hold');
ok(hold.delayed === true, '214: SD is read as a delay');
ok(hold.delivered_at === null, '214: a hold never fabricates a delivery time');

const unknownCode = parseEdi214('ST*214*0003~B10*S1*FDEZ*111~AT7*ZZ*NS*X*20261205*1000*ET~SE*3*0003~');
ok(unknownCode && /not in the published 214 set/.test(unknownCode.events[0].description), '214: unknown status codes are labelled, not interpreted');

ok(parseEdi214('ST*214*0004~SE*2*0004~') === null, '214: a message with no status segments returns null');
ok(parseEdi214('The truck left Chicago on Tuesday.') === null, '214: plain prose is not parsed as EDI');

// --- port manifest ---------------------------------------------------------
const manifest = parsePortManifest(manifestJson);
ok(manifest && manifest.container === 'MSCU1234567', 'manifest: container id');
ok(manifest.eta === '2026-12-28T06:00:00.000Z', 'manifest: ETA normalised to ISO');
ok(manifest.held === true && /customs_exam/.test(manifest.exceptions[0]), 'manifest: holds are surfaced as exceptions');
ok(parsePortManifest('{not json') === null, 'manifest: malformed JSON returns null');
ok(parsePortManifest({ unrelated: true }) === null, 'manifest: an object without shipment fields returns null');

ok(normalizeShipment({ edi: deliveredEdi, manifest: manifestJson }).source === 'edi214', 'normalise: EDI wins when both are supplied');
ok(normalizeShipment({ query: 'no structured record here' }) === null, 'normalise: prose alone yields no carrier record');

// --- window comparison -----------------------------------------------------
ok(minutesOfDay('2026-12-05T10:30:00') === 630, 'window: clock time read literally, no timezone shift');

const within = compareToWindow(delivered, { start: 540, end: 720 });
ok(within.verdict === 'within_window' && within.within_window === true, 'window: 10:30 inside 09:00-12:00');

const outside = compareToWindow(delivered, { start: 360, end: 480 });
ok(outside.verdict === 'outside_window' && outside.minutes_outside === 150 && outside.direction === 'late', 'window: 10:30 against 06:00-08:00 is 150 minutes late');

ok(compareToWindow(hold, { start: 540, end: 720 }).verdict === 'held', 'window: a held shipment cannot be scored against a window');
ok(compareToWindow(delivered, null).verdict === 'no_window', 'window: no stated window is reported as such');

// --- delay risk ------------------------------------------------------------
const holdRisk = delayRiskFromShipment(hold);
ok(holdRisk.risk_level === 'high' && holdRisk.delay_probability >= 0.6, 'risk: hold plus delay status is high');
ok(delayRiskFromShipment(delivered).risk_level === 'low', 'risk: a completed delivery carries no forward risk');

const lateEta = delayRiskFromShipment(manifest, '2026-12-26T00:00:00Z');
ok(lateEta.factors.some((f) => /past the promised time/.test(f)), 'risk: ETA beyond the promise is named as a factor');

// --- intents ---------------------------------------------------------------
const dwWithin = await verifyDeliveryWindow({ query: 'Delivery for PO-7781 was scheduled for a 9am-12pm window on 2026-12-05. Did it arrive within the window?', edi: deliveredEdi });
ok(dwWithin.ok === true && dwWithin.verdict === 'Within window', 'DELIVERY_WINDOW: EDI delivery inside the stated window');
ok(dwWithin.source === 'edi214' && dwWithin.within_window === true, 'DELIVERY_WINDOW: verdict names the EDI source and the boolean');
ok(dwWithin.delivered_at === '2026-12-05T10:30:00', 'DELIVERY_WINDOW: reports the carrier delivery timestamp');

const dwHeld = await verifyDeliveryWindow({ query: 'Did shipment SHP9021 arrive in the 9am-12pm window?', edi: holdEdi });
ok(dwHeld.verdict === 'Held in transit' && dwHeld.within_window === null, 'DELIVERY_WINDOW: a hold abstains instead of guessing');

const dwText = await verifyDeliveryWindow({ query: 'Order #A1234 was delivered at 10:15am against a 9am-11am appointment window.' });
ok(dwText.ok === true && /window/i.test(dwText.verdict), 'DELIVERY_WINDOW: text-only path still answers without EDI');

const shipEta = await estimateShipRateEta({ edi: deliveredEdi });
ok(shipEta.ok === true && shipEta.carrier === 'FDEZ', 'SHIP_RATE_ETA: carrier comes from the 214 record');
ok(/delivered 2026-12-05T10:30:00/.test(shipEta.summary), 'SHIP_RATE_ETA: reports the delivery event from EDI');
ok(shipEta.ground_usd === null, 'SHIP_RATE_ETA: no rate model is invented when no route is supplied');

const shipBoth = await estimateShipRateEta({ query: 'Ship 12 kg from New York to Los Angeles', edi: holdEdi });
ok(shipBoth.ok === true && shipBoth.ground_usd > 0 && /Held by US Customs/.test(shipBoth.summary), 'SHIP_RATE_ETA: model and carrier exceptions coexist');

const risk = await assessShipmentDelayRisk({ manifest: manifestJson, promised_eta: '2026-12-26T00:00:00Z' });
ok(risk.ok === true && risk.risk_level === 'high' && risk.source === 'port_manifest', 'SHIPMENT_DELAY_RISK: manifest hold drives a high-risk verdict');
ok(risk.factors.some((f) => /past the promised time/.test(f)), 'SHIPMENT_DELAY_RISK: late ETA contributes a factor');

console.log(`\n${pass}/${pass} carrier EDI assertions passed`);
