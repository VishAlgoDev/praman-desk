import assert from 'node:assert/strict';
import {
  signVisaTapRequest,
  verifyVisaTapSignature,
  executeVerifiedAutonomousProcurement
} from '../../src/lib/visa-tap.mjs';
import { runTencentContinuousMonitor } from '../../src/intelligence/tencent-hunyuan.mjs';

console.log('--- Testing Visa TAP RFC 9421 + #10/#11/#12 Procurement + Tencent #02 Monitor ---');

// 1. Visa TAP RFC 9421 Ed25519 sign & verify + tamper detection
const tapPayload = { vendor: 'Siemens Aktiengesellschaft', amount: 10000 };
const signed = signVisaTapRequest({
  url: 'https://praman-desk-live.vercel.app/api/mission/visa-procurement',
  method: 'POST',
  body: tapPayload
});
const okCheck = verifyVisaTapSignature({
  url: 'https://praman-desk-live.vercel.app/api/mission/visa-procurement',
  method: 'POST',
  headers: signed.headers,
  rawBody: tapPayload,
  publicKeyPem: signed.meta.publicKeyPem
});
assert.equal(okCheck.verified, true, 'RFC 9421 TAP signature should verify cleanly');

const tamperCheck = verifyVisaTapSignature({
  url: 'https://praman-desk-live.vercel.app/api/mission/visa-procurement',
  method: 'POST',
  headers: signed.headers,
  rawBody: { vendor: 'Siemens Aktiengesellschaft', amount: 999999 },
  publicKeyPem: signed.meta.publicKeyPem
});
assert.equal(tamperCheck.verified, false, 'Tampered body must fail RFC 9421 Content-Digest');
console.log('[PASS] 1. Visa TAP RFC 9421 Ed25519 signature + tamper detection');

// 2. Visa #12 Case A: Unsuitable merchant blocked before payment
const blocked = await executeVerifiedAutonomousProcurement({
  jobId: 'VISA-PROC-BLOCK-TEST',
  vendor: 'Bank Rossiya',
  domain: 'https://paypal-secure-login-verify.xyz',
  poAmount: 50000,
  grossRevenueUsd: 35,
  intelligenceBudgetUsd: 0.25
});
assert.equal(blocked.verdict, 'BLOCKED_PRE_PROCUREMENT');
assert.equal(blocked.paymentAuthorized, false);
assert.equal(blocked.deliverableAssessed, false);
assert.ok(blocked.blockingReasons.length >= 1);
assert.equal(blocked.economics.lossAvertedUsd, 50000);
console.log('[PASS] 2. Visa #12 Case A (Unsuitable purchase blocked pre-payment):', blocked.blockingReasons[0]);

// 3. Visa #12 Case B: Clean merchant approved + post-delivery 651-byte WASM verified
const released = await executeVerifiedAutonomousProcurement({
  jobId: 'VISA-PROC-OK-TEST',
  vendor: 'Siemens Aktiengesellschaft',
  domain: 'https://siemens.com',
  poAmount: 10000,
  deliveredAmount: 10000,
  grossRevenueUsd: 35,
  intelligenceBudgetUsd: 0.25
});
assert.equal(released.verdict, 'VERIFIED_DELIVERABLE_RELEASED');
assert.equal(released.paymentAuthorized, true);
assert.equal(released.deliverableAssessed, true);
assert.equal(released.postDelivery.wasmScoreBps, 10000);
assert.ok(released.economics.netMarginUsd > 34);
console.log('[PASS] 3. Visa #10/#11/#12 Case B (Verified deliverable released, margin=$' + released.economics.netMarginUsd + ')');

// 4. Visa #12 Case C: Post-delivery shortfall clawback
const clawback = await executeVerifiedAutonomousProcurement({
  jobId: 'VISA-PROC-CLAWBACK-TEST',
  vendor: 'Siemens Aktiengesellschaft',
  domain: 'https://siemens.com',
  poAmount: 10000,
  deliveredAmount: 12500,
  grossRevenueUsd: 35,
  intelligenceBudgetUsd: 0.25
});
assert.equal(clawback.verdict, 'PARTIAL_SHORTFALL_CLAWBACK');
assert.equal(clawback.postDelivery.clawbackUsd, 2500);
console.log('[PASS] 4. Visa #12 Case C (Post-delivery shortfall clawback=$' + clawback.postDelivery.clawbackUsd + ')');

// 5. Tencent #02 Continuous Enterprise Intelligence Monitor
const mon = await runTencentContinuousMonitor({
  monitorId: 'TENCENT-MON-TEST',
  entities: [
    { name: 'Siemens Aktiengesellschaft', domain: 'siemens.com', role: 'PRIMARY_SUPPLIER', baselineStatus: 'ISSUED' },
    { name: 'Bank Rossiya', role: 'SANCTIONS_WATCH_TEST', baselineStatus: 'ISSUED' }
  ]
});
assert.equal(mon.status, 'DRIFT_ALERT_TRIGGERED');
assert.ok(mon.materialDriftCount >= 1);
assert.equal(mon.recommendations[0].action, 'HOLD_PAYOUT_AND_FREEZE_CONTRACT');
console.log('[PASS] 5. Tencent #02 Continuous Enterprise Intelligence Monitor:', mon.status, 'drifts=' + mon.materialDriftCount);
