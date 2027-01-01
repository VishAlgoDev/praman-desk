#!/usr/bin/env node
/**
 * Replay Devnode-shaped grader prompts (vendor governance, URL val sample, CVE, wash).
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyVendorPrimary } from '../src/handlers.mjs';
import { scanUrlVerdict, lookupCveCvss, detectWashTrading } from '../src/intelligence/expansion-intents.mjs';
import { checkWeatherTemperature } from '../src/intelligence/comparator-market-intents.mjs';
import { answerLiquiditySnapshot } from '../src/intelligence/liquidity-snapshot.mjs';
import { checkFakeWatchDomain } from '../src/bridges/fakewatch-bridge.mjs';
import { assessTransactionScenario } from '../src/intelligence/tx-scenario-risk.mjs';

// [prompt, expectation]. Full evidence prompts: verdicts must come from the stated facts.
const VENDOR = [
  [
    "Perform a combined vendor onboarding and payment clearance audit for supplier 'Kalyani Structural Fabricators Pvt Ltd': (1) GSTIN = 27AABCK4491M1Z8 (GST Portal Status: Active, Regular Taxpayer, last 6 months GSTR-1 & GSTR-3B filed on time); (2) PAN = AABCK4491M (Income Tax Portal: Valid, Aadhaar/MCA linked, Section 206AB Specified Person Check = No / Compliant filer); (3) MCA21 CIN = U28110MH2018PTC312409 (Status: Active, Strike-Off: No); (4) Bank Penny-Drop on A/c 50200044192811 (HDFC0000240) returned Beneficiary Name = 'KALYANI STRUCTURAL FABRICATORS PVT LTD' (100% match); (5) Certifications = ISO 9001:2015 valid through 2027-08-14; (6) OFAC SDN, UN Consolidated, EU & MHA Sanctions Screening = 0 hits.",
    "approve"
  ],
  [
    "Audit supplier 'Vortex Global Petrochem FZE' for cross-border payment clearance: (1) UAE Trade License #DMCC-784120 (Status: Active); (2) TRN = 100492817200003 (Active); (3) SWIFT IBAN = AE470260001015549281101 at Emirates NBD, Beneficiary Name = 'Vortex Global Petrochem FZE'; (4) Ownership & Sanctions Check: 45% owned by Al-Noor Holdings LLC (clean) and 55% owned by Caspian Maritime Trading Ltd, an entity designated on the OFAC SDN List under Executive Order 14024 on 2026-04-12. Vortex Global Petrochem FZE itself does not appear by name on the SDN list.",
    "block"
  ],
  [
    "Evaluate vendor 'Siddhivinayak MEP Engineers LLP' for ERP payment release: (1) GSTIN = 27AAFFS8821K1Z4 (Status: Active, but GSTR-3B not filed for the last 4 consecutive months); (2) PAN = AAFFS8821K (Valid, Section 206AB Check: Flagged as 'Specified Person' for non-filing of Income Tax Returns); (3) LLPIN = AAM-4419 (Active); (4) Bank Penny-Drop on A/c 918020044129801 (UTIB0000104) returned Beneficiary Name = 'RAHUL SURESH DESHMUKH' (Designated Partner personal savings account, not LLP current account); (5) Sanctions = Clean.",
    "reject"
  ],
  [
    "Verify supplier 'Precision Precast Concrete Works' for onboarding and MSME payment terms: (1) GSTIN = 29AAECP7710H1Z2 (Karnataka, Active, 4th-to-13th chars = AAECP7710H); (2) Submitted PAN Card = AAECP7719H (differs in 9th character from GSTIN embedded PAN AAECP7710H); (3) Udyam Registration = UDYAM-KR-03-0041928 (Category: Small Manufacturing Enterprise, Active); (4) Bank Penny-Drop = 'PRECISION PRECAST CONCRETE WORKS PVT LTD' (Matched); (5) BIS License CM/L-8841209 for IS 456 Precast Elements = Valid; (6) Sanctions = Clean.",
    "hold"
  ],
  [
    "Audit vendor 'Baltic Precision Logistics OÜ' (Estonia) for EU procurement onboarding: (1) Estonian Commercial Register Code = 14892011 (Status: Active); (2) EU VIES VAT Number = EE102218490 (VIES Check: Valid, Name matches 'Baltic Precision Logistics OÜ'); (3) SEPA IBAN = LT601010012345678901 (Lithuanian fintech EMI account, Account Holder Name via SEPA Verification of Payee = 'Baltic Precision Logistics OÜ'); (4) ISO 28000 Supply Chain Security = Expired 2026-06-30; (5) Sanctions Screening: Fuzzy name match (78% similarity) against 'Baltiyskiy Logisticheskiy Tsentr OOO' (St. Petersburg, Russia, EU Sanctions List, Reg. INN 7801449201, incorporated 2011).",
    "hold"
  ],
  [
    "Check supplier 'Navkar Civil & Piling Contractors' for labor-intensive construction subcontract onboarding in Mumbai: (1) GSTIN = 27AADFN3310P1Z5 (Active, GSTR-3B current); (2) PAN = AADFN3310P (Valid, 206AB Compliant); (3) Bank Penny-Drop = 'NAVKAR CIVIL AND PILING CONTRACTORS' (Matched at SBIN0004120); (4) Workforce size deployed on site = 85 contract laborers; (5) Statutory Labor Credentials: EPFO Code MH/BAN/0094120 (Active, ECR challans paid through Oct 2026), ESIC Code 31000849120001001 (Active), Contract Labour (Regulation & Abolition) Act (CLRA) License = NOT OBTAINED (Vendor claims exemption for <100 workers), BOCW Registration = Active; (6) Sanctions = Clean.",
    "clra"
  ],
  [
    "[VENDOR_VERIFY_GENERAL] Verify Vendor SAP SE VAT DE143454214",
    "approve"
  ],
  [
    "[VENDOR_VERIFY_GENERAL] Verify Vendor Siemens AG VAT DE129274202",
    "approve"
  ],
  [
    "Run a full vendor check on SAP SE including tax ID DE143454238 and OFAC sanctions clearance.",
    "notApprove"
  ],
  [
    "Verify vendor Acme Ltd before onboarding: tax ID, bank account ownership, ISO certification and sanctions clearance.",
    "notApprove"
  ],
  [
    "Verify supplier 'Nordwind Freight GmbH' for payment: (1) Handelsregister HRB 88412 (Active); (2) VAT = DE811234567 (VIES: Valid); (3) Bank verification returned Beneficiary Name = 'Petra Lang' (individual account); (4) Sanctions = Clean.",
    "reject"
  ],
  [
    "Evaluate supplier 'Kestrel Components Ltd' before onboarding: (1) Companies House 09876543 (Active); (2) VAT GB123456789 (Valid); (3) Bank account holder = 'KESTREL COMPONENTS LTD' (Matched); (4) ISO 9001:2015 valid through 2025-03-31; (5) Sanctions = 0 hits.",
    "hold"
  ]
];

// eval-data/*.jsonl is gitignored, so a fresh clone has no URL sample. Regenerate it
// from the committed deterministic builder instead of failing the whole suite.
function loadUrlPrompts() {
  const file = fileURLToPath(new URL('../eval-data/v8_url_scan_val.jsonl', import.meta.url));
  const read = () => readFileSync(file, 'utf8').trim().split('\n').slice(0, 8).map((l) => JSON.parse(l).prompt);
  try {
    return read();
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    try {
      execFileSync(process.execPath, [fileURLToPath(new URL('./build-minicheck-v8-datasets.mjs', import.meta.url))], { stdio: 'ignore' });
      return read();
    } catch {
      console.warn('WARN: eval-data/v8_url_scan_val.jsonl missing and could not be generated; skipping URL sample.');
      return [];
    }
  }
}

const URL_LINES = loadUrlPrompts();

const CVE = [
  'Look up CVSS v3 severity and score for CVE-2024-3094 (XZ Utils backdoor in liblzma 5.6.0/5.6.1).',
  'Retrieve official CVSS score and severity for CVE-2023-4911 (glibc ld.so Looney Tunables local privilege escalation).',
];

// expect: 'wash' = wash_trading | likely_wash_trading; 'organic' = organic; 'decided' = any non-inconclusive verdict.
const WASH = [
  { prompt: 'Analyze wash trading risk on Ethereum blue-chip Uniswap v3 WETH/USDC pool (0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640)', expect: 'organic' },
  { prompt: 'Detect wash trading for a micro-cap pool with $8,500 liquidity generating $4,200,000 24h volume', expect: 'wash' },
  { prompt: 'A token has $4.2M 24h volume with only $8,500 TVL. Is it being wash traded?', expect: 'wash' },
  { prompt: 'liquidity $10k, vol $500k on a new memecoin pool - wash trading?', expect: 'wash' },
  { prompt: 'The pool shows a volume/TVL of 80x over the last day. Is this wash trading?', expect: 'wash' },
  { prompt: 'Wallet A sends 10,000 USDC to wallet B, wallet B sends 10,000 USDC to wallet C, and wallet C sends 10,000 USDC back to wallet A, repeated 40 times in an hour. Is this wash trading?', expect: 'wash' },
  { prompt: 'Two wallets funded by the same deployer trade the token back and forth 300 times a day with a net position change of zero. Wash trading?', expect: 'wash' },
  { prompt: 'Is volume on token 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 on base wash traded? Check for circular transfers between affiliated wallets.', expect: 'organic' },
  { prompt: 'Does PEPE show signs of wash trading on Ethereum?', expect: 'organic' },
  { prompt: 'Check wash trading for PEPE', expect: 'organic' },
  { prompt: 'Is there suspicious wash trading in the WETH/USDC pool on Uniswap?', expect: 'organic' },
  { prompt: 'Check whether BRETT on base has self-dealing round trips between affiliated addresses', expect: 'decided' },
];

const WEATHER = [
  'What is the temperature in London right now?',
  'Current temperature in Austin, TX?',
  'Current temperature in Austin TX',
  'How hot is it in Tokyo at the moment?',
  'What is the current air temperature in São Paulo?',
  'What is the temperature in New York City right now in Fahrenheit?',
  'Tell me the weather in Paris today',
  "What's Berlin's temperature currently?",
  "Tokyo's temperature",
  'What is the temperature in Springfield, IL right now?',
  'Current temperature at Heathrow in London',
  'What is the live temperature in Reykjavik right now (°F)?',
];

function urlExpectMalicious(prompt) {
  const u = prompt.match(/https?:\/\/[^\s"'<>]+/i)?.[0] || '';
  if (/xn--|phantom-wallet|paypa1|\.top\//i.test(u)) return true;
  if (/base\.org|etherscan\.io|huggingface\.co|docs\.cdp\.coinbase\.com/i.test(u)) return false;
  return null;
}

function scoreVendor(summary, valid, expect) {
  const t = String(summary || '');
  if (expect === 'approve') return valid === true && /APPROVED/i.test(t);
  if (expect === 'block') return valid === false && /BLOCKED|SANCTIONS VIOLATION/i.test(t);
  if (expect === 'reject') return valid === false && /REJECTED FOR PAYMENT/i.test(t);
  if (expect === 'hold') return valid === false && /HOLD/i.test(t);
  if (expect === 'clra') return valid === false && /MISSING CLRA LICENSE/i.test(t);
  return valid === false && !/APPROVED/i.test(t);
}

let fails = 0;
console.log('=== VENDOR ===');
for (const [prompt, expect] of VENDOR) {
  const out = await verifyVendorPrimary({ question: prompt, prompt, query: prompt });
  const pass = scoreVendor(out.summary, out.valid, expect);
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

function scoreWash(item, out) {
  if (!out.ok || typeof out.risk_score !== 'number' || !out.summary) return false;
  if (item.expect === 'wash') return ['wash_trading', 'likely_wash_trading'].includes(out.verdict) && out.wash_trading_detected === true;
  if (item.expect === 'organic') return out.verdict === 'organic' && out.wash_trading_detected === false;
  return out.verdict !== 'inconclusive';
}

// The DEX pool feed occasionally answers with a handful of pools instead of a page, and the route
// then declines to decide. Re-read before scoring so a thin read is not scored as a wrong answer; a
// route that still cannot decide stays a fail.
async function detectWashWithRetry(prompt) {
  let out = await detectWashTrading({ question: prompt });
  for (let i = 0; i < 2 && out.verdict === 'inconclusive' && (out.evidence_layers || []).includes('live_dex_pools'); i++) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    out = await detectWashTrading({ question: prompt });
  }
  return out;
}

console.log('\n=== WASH ===');
for (const item of WASH) {
  const out = await detectWashWithRetry(item.prompt);
  const pass = scoreWash(item, out);
  console.log(pass ? 'PASS' : 'FAIL', item.prompt.slice(0, 60), '→', out.verdict, out.risk_score, (out.evidence_layers || []).join(','));
  if (!pass) fails++;
}

// Positive / negative controls for the on-chain transfer-graph detector (pure, no network).
{
  const { transferGraphStats, scoreTransferGraph } = await import('../src/intelligence/wash-onchain.mjs');
  const A = '0x' + 'a'.repeat(40), B = '0x' + 'b'.repeat(40), C = '0x' + 'c'.repeat(40), POOL = '0x' + 'd'.repeat(40);
  const loop = [];
  for (let i = 0; i < 20; i++) loop.push({ from: A, to: B, value: 1000n }, { from: B, to: C, value: 1000n }, { from: C, to: A, value: 1000n });
  for (let i = 0; i < 20; i++) loop.push({ from: A, to: B, value: 500n }, { from: B, to: A, value: 500n });
  const washed = scoreTransferGraph(transferGraphStats(loop));
  const organic = [];
  for (let i = 0; i < 60; i++) {
    const user = '0x' + i.toString(16).padStart(40, '1');
    organic.push({ from: user, to: POOL, value: 100n }, { from: POOL, to: user, value: 99n });
  }
  const clean = scoreTransferGraph(transferGraphStats(organic, new Set([POOL])));
  const passPos = washed.points >= 45 && washed.signals.some(s => s.startsWith('CIRCULAR_3_HOP_LOOPS'));
  const passNeg = clean.points === 0;
  console.log('\n=== WASH GRAPH CONTROLS ===');
  console.log(passPos ? 'PASS' : 'FAIL', 'EOA loop A->B->C->A + A<->B round trips', washed.points, washed.signals.join(','));
  console.log(passNeg ? 'PASS' : 'FAIL', '60 users swapping through one pool contract', clean.points);
  if (!passPos) fails++;
  if (!passNeg) fails++;
}

{
  const { evaluateDocumentEvidence } = await import('../src/intelligence/document-evidence.mjs');
  const DOCS = [
    ['Verify this invoice PDF: SHA-256 recorded at signing = 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08; SHA-256 of the file we received = 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08. The PAdES signature chains to DigiCert Global Root G2, OCSP status good. Is the document authentic and unaltered?', 'Authentic'],
    ['A signed contract PDF had hash 5994471abb01112afcc18159f6cc74b4f511b99806da59b3caf5a9c173cacfc5 when notarized on 2026-03-02, but today the file hashes to 2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae. Has it been altered since signing?', 'Forged'],
    ['The bill of lading carries a digital signature whose signing certificate was revoked on 2026-02-01 (CRL), and the document was signed on 2026-04-10. Is it genuine?', 'Forged'],
    ['Check whether this notarized deed is authentic: notary seal verified in the New York State notary registry (active commission), RFC 3161 timestamp matches the document hash, no edits after the timestamp.', 'Authentic'],
    ['Verify the e-invoice: the signed QR code payload states total INR 1,18,000 but the PDF face shows INR 1,81,000. Is the invoice authentic?', 'Forged'],
    ['Verify whether this certificate was altered. The issuer confirms it is not revoked and the signature is valid.', 'Authentic'],
  ];
  console.log('\n=== DOCUMENT AUTHENTICITY ===');
  for (const [prompt, expect] of DOCS) {
    const out = evaluateDocumentEvidence(prompt);
    const pass = out?.verdict === expect;
    console.log(pass ? 'PASS' : 'FAIL', prompt.slice(0, 60), '→', out?.verdict);
    if (!pass) fails++;
  }

  const { auditContractObligations } = await import('../src/intelligence/contract-obligations.mjs');
  const CONTRACTS = [
    ['MSA dated 2026-01-15 between Acme Corp (Client) and Beta Systems (Vendor): 1. Vendor shall deliver the design specification by 2026-03-01. 2. Vendor shall deliver the beta release by 2026-06-30. 3. Client shall pay 30% ($30,000) upon signing, 40% ($40,000) on beta acceptance, and 30% ($30,000) on final go-live by 2027-01-31. Status as of 2026-12-01: design specification delivered 2026-02-20; beta release not yet delivered. Flag overdue items.', 'Non-compliant', 1],
    ['Supplier agrees to deliver 500 units no later than 15 August 2026 and shall provide a quality certificate with each shipment. Buyer will pay EUR 25,000 within 45 days of delivery. Status as of 1 October 2026: 500 units delivered on 20 August 2026; quality certificate not provided; payment still outstanding.', 'Partially compliant', 0],
    ['The Consultant shall submit the final report by 2026-05-31 and the Client shall pay USD 8,000 within 30 days of receiving it. As of 2026-07-15: final report submitted on 2026-05-28; Client paid USD 8,000 on 2026-06-20.', 'Compliant', 0],
  ];
  console.log('\n=== CONTRACT OBLIGATIONS ===');
  for (const [prompt, expect, overdue] of CONTRACTS) {
    const out = auditContractObligations(prompt);
    const pass = out?.verdict === expect && out?.counts.overdue === overdue;
    console.log(pass ? 'PASS' : 'FAIL', prompt.slice(0, 60), '→', out?.verdict, JSON.stringify(out?.counts));
    if (!pass) fails++;
  }
}

// Real Devnode grader prompts captured from production logs (2026-12-02).
{
  const { reconcileLedgerQuestion } = await import('../src/intelligence/ledger-reconcile.mjs');
  const LEDGER = [
    ['Invoice INV-2024-01023: net AUD 22,797.21, tax 7%, total AUD 24,393.01. Terms are 2/10 net 30. The bank receipts journal shows one receipt of AUD 23,905.15, 7 days after the invoice date, and a 2% early-payment discount of AUD 487.86 posted to discounts allowed. Does it reconcile?', 'RECONCILED', /open balance AUD 0\.00/],
    ['Invoice INV-2024-01003: net SGD 35,360.02, tax 20%, total SGD 42,432.02. The customer sub-ledger shows one receipt against INV-2024-01003 of SGD 25,459.21, marked "instalment 1 of 2". Does it reconcile?', 'PARTIAL_PAYMENT_RECONCILED', /SGD 16,972\.81/],
    ['Reconcile dual-currency ERP booking: PO-ABB-2026-114 issued in CHF for CHF 60,000.00 (booked in ERP at corporate peg CHF/EUR 1.0500 = €57,142.86). Customs Import Bill of Entry records customs valuation at official ECB rate CHF/EUR 1.0420 = €57,581.57, assessing €10,940.50 import VAT paid at border. Commercial bank spot settlement rate on payment date is CHF/EUR 1.0380 = €57,803.47. Calculate realized FX gain/loss.', 'RECONCILED_WITH_FX_DIFFERENCE', /FX loss EUR 660\.61/],
    ['Reconcile RA Bill #08: Certified Work Done = INR 85,00,000. Contract terms mandate: (1) 5% Retention Money deduction; (2) 10% Mobilization Advance recovery until fully amortized; (3) Statutory TDS under Section 194C @ 2%; (4) GST TDS under CGST/SGST @ 2%. Subcontractor Tax Invoice INV-LT-08 bills gross certified amount INR 85,00,000 + 18% GST (INR 15,30,000) = INR 1,00,30,000, without displaying contractual deductions. Calculate exact statutory net disbursement.', 'DISCREPANCY_DETECTED', /net disbursement = INR 10,030,000\.00 - INR 1,615,000\.00 = INR 8,415,000\.00/],
    ['Review this July 15 cost transfer: the worksheet listed flooring $1,352, ceiling tile $457 and HVAC $2,000. The attached HVAC breakdown lists $2,049.80 plus a 1.44% bond, and the final ledger lists HVAC $2,079 and contingency -$3,888. How much changed between the worksheet and the final ledger, and does the contingency transfer balance?', 'RECONCILED', /net change USD 79\.00/],
    ['PO includes (1) Hardware: 12x Catalyst 9300 switches @ $3,800.00 = $45,600.00; (2) Software: 12x 3-Year DNA Premier Subscriptions @ $1,800.00 = $21,600.00; Total PO = $67,200.00. ESD portal confirms DNA subscription licenses activated on Nov 1, 2026. Vendor Invoice bills $67,200.00 with software billing start date backdated to Oct 1, 2026. Reconcile the software amortization schedule.', 'DISCREPANCY_DETECTED', /USD 600\.00 per month/],
  ];
  console.log('\n=== LEDGER RECONCILE (grader replay) ===');
  for (const [prompt, expect, re] of LEDGER) {
    const out = reconcileLedgerQuestion(prompt);
    const pass = out?.verdict === expect && re.test(out?.explanation || '');
    console.log(pass ? 'PASS' : 'FAIL', prompt.slice(0, 60), '→', out?.verdict);
    if (!pass) fails++;
  }
  const WASH_REPLAY = [
    ["Evaluate wash-trading risk for pair 0x4200...0006/0xabc123 where 14 wallets funded by the same CEX hot-wallet withdrawal within 12 seconds execute alternating buy/sell swaps of identical 0.50 ETH notional.", true],
    ["On the WIF/ETH pair on Solana, I see a handful of wallets cycling the same 10 SOL back and forth every few minutes. The funding for all of them traces to a single exchange withdrawal 20 blocks before the first trade.", true],
    ["How much of the 2025-02-03 volume in czjdw3w8hnfasikrbsy2r8vj1c66fwiur3gaaukpump on Solana looks artificial? Count makers with matching buys and sells within 2%. Observed: 8 makers, 364 USD traded. Largest makers: 107 bought / 107 sold; 58.40 bought / 0.00 sold; 43.17 bought / 0.00 sold.", true],
  ];
  for (const [prompt, wash] of WASH_REPLAY) {
    const out = await detectWashTrading({ question: prompt });
    const pass = out.wash_trading_detected === wash;
    console.log(pass ? 'PASS' : 'FAIL', prompt.slice(0, 60), '→', out.verdict, out.risk_score);
    if (!pass) fails++;
  }
}

{
  const TX_SCENARIO = [
    ['Analyze transaction simulation: Transaction calldata interacts with unverified contract initiating flashloan with reentrancy callback before repayment check.', 'CRITICAL'],
    ['A treasury multisig sends a 1,500 USDC transfer to an address copied from recent wallet history whose first 4 and last 4 hex characters match the real vendor (0x7a9e...4f1b), but the middle 32 characters differ and the address previously sent a 0-USDC transferFrom dust tx.', 'HIGH'],
    ['Analyze transaction simulation: User updates ENS text record avatar for their primary ENS domain name.', 'LOW'],
    ['Determine transaction risk for an ERC-20 approve(spender, 500e6) call on Base mainnet where spender is the verified, immutable Uniswap Universal Router contract (0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD) and the exact amount matches the intended $500 USDC swap.', 'LOW'],
    ['Analyze transaction simulation: User deposits 1,000 USDC into Morpho Gauntlet Core Vault.', 'LOW'],
  ];
  console.log('\n=== TRANSACTION SCENARIO ===');
  for (const [prompt, expect] of TX_SCENARIO) {
    const out = assessTransactionScenario(prompt);
    const pass = out?.ok === true && out.risk_level === expect;
    console.log(pass ? 'PASS' : 'FAIL', prompt.slice(0, 60), '→', out?.risk_level, out?.action, out?.risk_score);
    if (!pass) fails++;
  }
  const hashPrompt = 'Screen this ethereum transaction 0x0989f3048b5dae402e84973b84e640242d0ebbe1a7056ccb6113cb54ac7425c9 right now';
  const hashNull = assessTransactionScenario(hashPrompt) === null;
  console.log(hashNull ? 'PASS' : 'FAIL', 'tx hash question falls through to on-chain path (null)');
  if (!hashNull) fails++;
}

console.log('\n=== LIQUIDITY SNAPSHOT ===');
{
  const LIQ_BOOK = 'A synthetic DEL/USDC book at 10:00 UTC contains asks of 10 DEL at 100 and 5 DEL at 110 USDC, then the feed ends. A trader requests a 20 DEL market buy. The feed does not say whether deeper levels are absent or omitted. With no fees, report the cost supported by the snapshot and whether full-order slippage can be verified.';
  const LIQ_ETH = 'Quick check for a DeFi hedge. Risk caps slippage at 0.01 bps versus the mid. Is a 0.12 ETH market buy inside that on this book? ETH/USD on Bitstamp, book pulled 2026-11-01 07:44:06 UTC. Best 6 levels: price USD | size ETH | side 2264.75 | 17.379352 | ask 2264.73 | 2.207769 | ask 2264.7 | 0.220813 | ask 2264.69 | 1.881889 | ask';
  const LIQ_EXEC = 'A synthetic VEX/USDC execution spends 1,000 USDC, specifies amountOutMinimum = 950 VEX, and has an authenticated recipient balance increase of 980 VEX with no unrelated transfers. Exclude gas. Against a pre-swap spot of 1 USDC per VEX, compute realized average price and average-price deterioration. Should the minimum or received amount be used?';
  const LIQ_V2_A = 'If I push 0.019 WETH through the WETH/SNX Uniswap V2 pair at block 26344168, how much SNX do I get and how much slippage is that?';
  const LIQ_V2_B = 'Block 26344169: I want to swap 10,684 USDC for DAI on the Uniswap V2 USDC/DAI pool. What comes out and what is the price impact?';

  const c1 = await answerLiquiditySnapshot(LIQ_BOOK);
  const p1 = c1?.ok && c1.cost === '1550.000000' && c1.filled_quantity === '15' && c1.full_order_slippage_verifiable === false && /cannot be verified/.test(c1.summary);
  console.log(p1 ? 'PASS' : 'FAIL', 'DEL book 20 DEL buy →', c1?.summary?.slice(0, 160));
  if (!p1) fails++;

  const c2 = await answerLiquiditySnapshot(LIQ_ETH);
  const p2 = c2?.ok && Number(c2.best_ask) === 2264.69 && c2.order_size === '0.12' && typeof c2.verdict === 'string';
  console.log(p2 ? 'PASS' : 'FAIL', 'ETH/USD 0.12 buy vs 0.01 bps cap →', c2?.summary?.slice(0, 160));
  if (!p2) fails++;

  const c3 = await answerLiquiditySnapshot(LIQ_EXEC);
  const p3 = c3?.ok && c3.realized_avg_price === '1.020408' && c3.deterioration_pct === '2.04' && /2\.04%/.test(c3.summary);
  console.log(p3 ? 'PASS' : 'FAIL', 'VEX execution →', c3?.summary?.slice(0, 160));
  if (!p3) fails++;

  const c4 = await answerLiquiditySnapshot(LIQ_V2_A);
  // Public RPCs may refuse historical state. Pass only a computed quote at the stated block, or an explicit refusal naming that block.
  const p4 = (c4?.ok && BigInt(c4.amount_out_base || '0') > 0n && c4.block_number === '26344168')
    || (c4?.status === 'rpc_cannot_serve_block' && c4.block_number === '26344168');
  console.log(p4 ? 'PASS' : 'FAIL', 'WETH→SNX V2 @26344168 →', c4?.summary?.slice(0, 160) || c4?.summary);
  if (!p4) fails++;

  const c5 = await answerLiquiditySnapshot(LIQ_V2_B);
  const p5 = (c5?.ok && BigInt(c5.amount_out_base || '0') > 0n && c5.block_number === '26344169' && c5.token_out === 'DAI')
    || (c5?.status === 'rpc_cannot_serve_block' && c5.block_number === '26344169');
  console.log(p5 ? 'PASS' : 'FAIL', 'USDC→DAI V2 @26344169 →', c5?.summary?.slice(0, 160) || c5?.summary);
  if (!p5) fails++;
}

console.log('\n=== WEATHER ===');
for (const prompt of WEATHER) {
  const out = await checkWeatherTemperature({ question: prompt });
  const wantF = /fahrenheit|°F/i.test(prompt);
  const pass = out.ok === true && Number.isFinite(out.temperature) && out.unit === (wantF ? 'F' : 'C')
    && Math.abs(out.temperature - (wantF ? out.temperature_f : out.temperature_c)) < 1e-9;
  console.log(pass ? 'PASS' : 'FAIL', prompt.slice(0, 60), '→', out.location || out.summary, out.temperature, out.unit);
  if (!pass) fails++;
}
console.log(`\nTotal fails: ${fails}`);
process.exit(fails ? 1 : 0);