import assert from 'node:assert/strict';
import {
  signVisaTapRequest,
  verifyVisaTapSignature,
  executeVerifiedAutonomousProcurement
} from '../../src/lib/visa-tap.mjs';
import { runTencentContinuousMonitor } from '../../src/intelligence/tencent-hunyuan.mjs';

// 1. Real Ed25519 RFC 9421 TAP signature roundtrip + tamper rejection
const tapSigned = signVisaTapRequest({
  url: 'https://praman-desk.vercel.app/api/mission/visa-procurement',
  method: 'POST',
  body: { vendor: 'Siemens Aktiengesellschaft', poAmount: 100000 }
});
const tapOk = verifyVisaTapSignature({
  url: 'https://praman-desk.vercel.app/api/mission/visa-procurement',
  method: 'POST',
  headers: tapSigned.headers,
  rawBody: { vendor: 'Siemens Aktiengesellschaft', poAmount: 100000 },
  publicKeyPem: tapSigned.meta.publicKeyPem
});
assert.equal(tapOk.present, true);
assert.equal(tapOk.verified, true);

const tapTampered = verifyVisaTapSignature({
  url: 'https://praman-desk.vercel.app/api/mission/visa-procurement',
  method: 'POST',
  headers: tapSigned.headers,
  rawBody: { vendor: 'Siemens Aktiengesellschaft', poAmount: 999999 },
  publicKeyPem: tapSigned.meta.publicKeyPem
});
assert.equal(tapTampered.verified, false);

// 2. Visa #12 Case A: Unsuitable merchant prevented pre-procurement
const blockedCase = await executeVerifiedAutonomousProcurement({
  jobId: 'VISA-PROC-TEST-BLOCK',
  vendor: 'Bank Rossiya',
  domain: 'https://paypal-secure-login-verify.xyz',
  poAmount: 50000,
  grossRevenueUsd: 35,
  intelligenceBudgetUsd: 0.25
});
assert.equal(blockedCase.verdict, 'BLOCKED_PRE_PROCUREMENT');
assert.equal(blockedCase.paymentAuthorized, false);
assert.ok(blockedCase.blockingReasons.length >= 1);
assert.equal(blockedCase.receiptLedger[0].tapVerified, true);

// 3. Visa #10/#11/#12 Case B: Appropriate purchase completed & exact deliverable released
const releasedCase = await executeVerifiedAutonomousProcurement({
  jobId: 'VISA-PROC-TEST-RELEASE',
  vendor: 'Siemens Aktiengesellschaft',
  domain: 'https://siemens.com',
  poAmount: 100000,
  deliveredAmount: 100000,
  grossRevenueUsd: 35,
  intelligenceBudgetUsd: 0.25
});
assert.equal(releasedCase.verdict, 'VERIFIED_DELIVERABLE_RELEASED');
assert.equal(releasedCase.paymentAuthorized, true);
assert.equal(releasedCase.deliverableAssessed, true);
assert.equal(releasedCase.postDelivery.exactMatch, true);
assert.ok(releasedCase.economics.netMarginUsd > 34);

// 4. Visa #12 Case C: Overbilled deliverable caught post-delivery
const clawbackCase = await executeVerifiedAutonomousProcurement({
  jobId: 'VISA-PROC-TEST-CLAWBACK',
  vendor: 'Siemens Aktiengesellschaft',
  domain: 'https://siemens.com',
  poAmount: 100000,
  deliveredAmount: 120000,
  grossRevenueUsd: 35,
  intelligenceBudgetUsd: 0.25
});
assert.equal(clawbackCase.verdict, 'PARTIAL_SHORTFALL_CLAWBACK');
assert.equal(clawbackCase.postDelivery.clawbackUsd, 20000);

// 5. Tencent #02: Continuous Enterprise Intelligence Monitor
const mon = await runTencentContinuousMonitor({
  monitorId: 'TENCENT-MON-TEST-01',
  adpSessionId: 'adp-sess-001',
  entities: [
    { name: 'Siemens Aktiengesellschaft', domain: 'siemens.com', role: 'PRIMARY_SUPPLIER', baselineStatus: 'ISSUED' },
    { name: 'Bank Rossiya', domain: 'abr.ru', role: 'COUNTERPARTY_ALERT_CHECK', baselineStatus: 'UNVERIFIED' }
  ]
});
assert.equal(mon.ok, true);
assert.equal(mon.mission, 'TENCENT_CONTINUOUS_INTELLIGENCE_02');
assert.equal(mon.status, 'DRIFT_ALERT_TRIGGERED');
assert.ok(mon.materialDriftCount >= 1);
assert.ok(mon.recommendations.some(r => r.action === 'HOLD_PAYOUT_AND_FREEZE_CONTRACT'));

console.log('ALL VISA (#10/#11/#12) & TENCENT (#02) TESTS PASSED');
