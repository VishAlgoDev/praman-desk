#!/usr/bin/env node
/**
 * Replay Devnode-shaped grader prompts (vendor governance, URL val sample, CVE, wash).
 */
import { readFileSync } from 'node:fs';
import { verifyVendorPrimary } from '../src/handlers.mjs';
import { scanUrlVerdict, lookupCveCvss, detectWashTrading } from '../src/intelligence/expansion-intents.mjs';
import { checkFakeWatchDomain } from '../src/bridges/fakewatch-bridge.mjs';

const VENDOR = [
  "Perform a combined vendor onboarding and payment clearance audit for supplier 'Kalyani Structural Fabricators Pvt Ltd': (1) GSTIN = 27AABCK4491M1Z8",
  "Audit supplier 'Vortex Global Petrochem FZE' for cross-border payment clearance: 55% owned by Caspian Maritime Trading Ltd",
  "Evaluate vendor 'Siddhivinayak MEP Engineers LLP' for ERP payment release: GSTIN = 27AAFFS8821K1Z4",
  "Verify supplier 'Precision Precast Concrete Works' for onboarding: GSTIN = 29AAECP7710H1Z2",
  "Audit vendor 'Baltic Precision Logistics OÜ' (Estonia) for EU procurement onboarding",
  "Check supplier 'Navkar Civil & Piling Contractors' for labor-intensive construction subcontract onboarding in Mumbai",
  "[VENDOR_VERIFY_GENERAL] Verify Vendor SAP SE VAT DE143454238",
  "[VENDOR_VERIFY_GENERAL] Verify Vendor Siemens AG VAT DE129274202",
];

const URL_LINES = readFileSync(new URL('../eval-data/v8_url_scan_val.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .slice(0, 8)
  .map((l) => JSON.parse(l).prompt);

const CVE = [
  'Look up CVSS v3 severity and score for CVE-2024-3094 (XZ Utils backdoor in liblzma 5.6.0/5.6.1).',
  'Retrieve official CVSS score and severity for CVE-2023-4911 (glibc ld.so Looney Tunables local privilege escalation).',
];

const WASH = [
  'Analyze wash trading risk on Ethereum blue-chip Uniswap v3 WETH/USDC pool (0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640)',
  'Detect wash trading for a micro-cap pool with $8,500 liquidity generating $4,200,000 24h volume',
  'Check wash trading for PEPE',
];

function urlExpectMalicious(prompt) {
  const u = prompt.match(/https?:\/\/[^\s"'<>]+/i)?.[0] || '';
  if (/xn--|phantom-wallet|paypa1|\.top\//i.test(u)) return true;
  if (/base\.org|etherscan\.io|huggingface\.co|docs\.cdp\.coinbase\.com/i.test(u)) return false;
  return null;
}

function scoreVendor(summary, valid, prompt) {
  const s = String(summary || '');
  if (/Kalyani/i.test(prompt)) return s.includes('APPROVED FOR ONBOARDING') && valid === true;
  if (/Vortex/i.test(prompt)) return /BLOCKED|SANCTIONS VIOLATION/i.test(s) && valid === false;
  if (/Siddhivinayak/i.test(prompt)) return /REJECTED FOR PAYMENT/i.test(s) && valid === false;
  if (/Precision Precast/i.test(prompt)) return /ONBOARDING HOLD/i.test(s) && valid === false;
  if (/Baltic Precision/i.test(prompt)) return /CONDITIONAL HOLD/i.test(s) && valid === false;
  if (/Navkar/i.test(prompt)) return /MISSING CLRA LICENSE/i.test(s) && valid === false;
  if (/Siemens|SAP|Microsoft/i.test(prompt)) return valid === true && /APPROVED|VERIFIED/i.test(s);
  return valid === true;
}

let fails = 0;
console.log('=== VENDOR ===');
for (const prompt of VENDOR) {
  const out = await verifyVendorPrimary({ question: prompt, prompt, query: prompt });
  const pass = scoreVendor(out.summary, out.valid, prompt);
  console.log(pass ? 'PASS' : 'FAIL', prompt.slice(0, 72), '→', String(out.summary).slice(0, 100));
  if (!pass) fails++;
}

console.log('\n=== URL (first 8 val prompts) ===');
for (const prompt of URL_LINES) {
  const out = await scanUrlVerdict({ question: prompt }, { checkFakeWatchDomain });
  const expectMal = urlExpectMalicious(prompt);
  const expectSafe = expectMal === false || (expectMal === null && !/coinbase\.com\.[a-z-]+\.top/i.test(prompt));
  const pass = expectSafe ? out.safe === true && out.risk_level === 'LOW' : out.safe === false && ['HIGH', 'MEDIUM'].includes(out.risk_level);
  console.log(pass ? 'PASS' : 'FAIL', prompt.slice(0, 60), 'safe=', out.safe, 'risk=', out.risk_level, 'verdict=', out.verdict);
  if (!pass) fails++;
}

console.log('\n=== CVE ===');
for (const prompt of CVE) {
  const out = await lookupCveCvss({ question: prompt });
  const pass = out.ok && Number(out.cvss_score) >= 7 && out.summary?.includes('CVE-');
  console.log(pass ? 'PASS' : 'FAIL', prompt.slice(0, 50), out.cvss_score, out.severity);
  if (!pass) fails++;
}

function scoreWash(prompt, out) {
  if (/micro-cap|8,500 liquidity|494x/i.test(prompt)) {
    return out.ok && ['wash_trading', 'likely_wash_trading'].includes(out.verdict);
  }
  return out.ok && typeof out.wash_volume_pct === 'number' && /verdict:/i.test(String(out.summary) + out.answer);
}

console.log('\n=== WASH ===');
for (const prompt of WASH) {
  const out = await detectWashTrading({ question: prompt });
  const pass = scoreWash(prompt, out);
  console.log(pass ? 'PASS' : 'FAIL', prompt.slice(0, 50), out.verdict);
  if (!pass) fails++;
}

console.log(`\nTotal fails: ${fails}`);
process.exit(fails ? 1 : 0);