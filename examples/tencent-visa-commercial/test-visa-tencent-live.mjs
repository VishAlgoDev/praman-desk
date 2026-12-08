import assert from 'node:assert/strict';
import {
  signVisaTapRequest,
  verifyVisaTapSignature,
  executeVerifiedAutonomousProcurement
} from '../../src/lib/visa-tap.mjs';
import { runTencentContinuousMonitor } from '../../src/intelligence/tencent-hunyuan.mjs';
import { runByteDanceAutonomousCampaign, runByteDanceContinuousCreativeMonitor } from '../../src/intelligence/bytedance-creative.mjs';
import { lookupCveCvss } from '../../src/intelligence/expansion-intents.mjs';

// 1. Real Ed25519 RFC 9421 TAP signature roundtrip + tamper rejection
const tapSigned = signVisaTapRequest({
  url: 'https://praman-desk-live.vercel.app/api/mission/visa-procurement',
  method: 'POST',
  body: { vendor: 'Siemens Aktiengesellschaft', poAmount: 100000 }
});
const tapOk = verifyVisaTapSignature({
  url: 'https://praman-desk-live.vercel.app/api/mission/visa-procurement',
  method: 'POST',
  headers: tapSigned.headers,
  rawBody: { vendor: 'Siemens Aktiengesellschaft', poAmount: 100000 },
  publicKeyPem: tapSigned.meta.publicKeyPem
});
assert.equal(tapOk.present, true);
assert.equal(tapOk.verified, true);

const tapTampered = verifyVisaTapSignature({
  url: 'https://praman-desk-live.vercel.app/api/mission/visa-procurement',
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

// 6. ByteDance #04: Autonomous Advertising Campaign + #05 Independent QA
const bd04 = await runByteDanceAutonomousCampaign({
  campaignId: 'BD-TEST-04',
  advertiserName: 'Siemens Aktiengesellschaft',
  product: 'Industrial Edge Telemetry Suite',
  landingUrl: 'https://siemens.com',
  impressions: 100000,
  cpmUsd: 12.5
});
assert.equal(bd04.ok, true);
assert.equal(bd04.mission, 'BYTEDANCE_AUTONOMOUS_CAMPAIGN_04');
assert.equal(bd04.independentQa.approved, true);

// 7. ByteDance #06: Continuous Creative Intelligence Monitor (drift triggers refresh)
const bd06 = await runByteDanceContinuousCreativeMonitor({
  monitorId: 'BD-MON-TEST-06',
  campaignId: 'CAMP-ACTIVE-01',
  baselinePriceUsd: 100,
  currentQuotedPriceUsd: 120,
  campaignAgeDays: 35
});
assert.equal(bd06.ok, true);
assert.equal(bd06.status, 'CAMPAIGN_STALE_DRIFT_REFRESHED');
assert.equal(bd06.stale, true);
assert.ok(bd06.regeneratedCampaign?.independentQa?.approved);

// 8. CVE_LOOKUP_CVSS camelCase cveId support
const cveBad = await lookupCveCvss({ cveId: 'NOT-A-CVE' });
assert.equal(cveBad.ok, false);

console.log('ALL VISA (#10/#11/#12), TENCENT (#02), BYTEDANCE (#04/#06) & CVE TESTS PASSED');
