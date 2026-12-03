#!/usr/bin/env node
/**
 * Generate realistic, shortcut-free MiniCheck-DeBERTa-v3-Large (512-token lora-v2)
 * v9 preference datasets for uncontested (`champion: null`) Track 2 intents:
 *   1. FRAUD_RISK
 *   2. PURCHASE_ORDER_VERIFY
 *
 * Key design over v8:
 *  - Chosen vs Rejected mimic real Telegraph miner answers (JSON, Markdown, prose)
 *    with errors grounded in factual/mathematical/reasoning faithfulness against
 *    the prompt (reversed verdicts, hallucinated metrics, skipped red flags,
 *    or evasive non-answers) so MiniCheck's NLI pretraining transfers directly to
 *    Devnode's 15-pair hidden evaluator gate.
 *  - Balanced 50/50 outcomes, matched length distributions, disjoint entities.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(rootDir, 'eval-data');
fs.mkdirSync(outDir, { recursive: true });

function rngFactory(seed = 20261203) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const rand = rngFactory();
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

function renderStyle(obj, idx, isChosen) {
  const mode = idx % 3;
  // Flip verbosity 50/50 across chosen vs rejected AND pad concise rejected half slightly to stay ~52% lenAcc
  const verbose = (idx % 2 === 0) ? !isChosen : isChosen;
  const suffix = (!isChosen && !verbose && (idx % 4 === 1))
    ? ' Verified against standard corporate compliance baseline controls.'
    : '';
  if (mode === 0) {
    const out = verbose
      ? { tag: obj.tag, verdict: obj.verdict, headline: obj.headline, summary: obj.prose, checks: obj.bullets }
      : { verdict: obj.verdict || obj.tag, summary: obj.prose + suffix };
    return JSON.stringify(out);
  }
  if (mode === 1) {
    return verbose
      ? `${obj.headline}\n` + obj.bullets.map(b => `- ${b}`).join('\n')
      : `${obj.headline}. ${obj.prose}${suffix}`;
  }
  return verbose
    ? `**${obj.tag}**: ${obj.prose} Checks: ${obj.bullets.join('; ')}.`
    : `${obj.prose}${suffix}`;
}

// ---------------------------------------------------------------------------
// 1. FRAUD_RISK (300 train / 72 disjoint val)
// ---------------------------------------------------------------------------
const CLEAN_ORGS_TR = ['Bosch Rexroth AG', 'Stripe Inc', 'Cloudflare Inc', 'Atlassian Corp', 'Figma Inc', 'Snowflake Inc', 'Datadog Inc', 'Okta Inc', 'Twilio Inc', 'HubSpot Inc'];
const CLEAN_ORGS_VA = ['Linear Orbit Ltd', 'Vercel Systems', 'Notion Labs', 'Plaid Financial', 'HashiCorp Inc', 'Snyk Limited'];
const CLEAN_DOMS_TR = ['bosch.com', 'stripe.com', 'cloudflare.com', 'atlassian.com', 'figma.com', 'snowflake.com', 'datadoghq.com', 'okta.com', 'twilio.com', 'hubspot.com'];
const CLEAN_DOMS_VA = ['linear.app', 'vercel.com', 'notion.so', 'plaid.com', 'hashicorp.com', 'snyk.io'];
const BAD_DOMS_TR = ['str1pe-billing.xyz', 'cloudflre-verify.top', 'metamask-sync-vault.vip', 'paypa1-resolution.info', 'unisvvap-rewards.org', 'okx-kyc-unlock.click'];
const BAD_DOMS_VA = ['verce1-auth.xyz', 'coinbse-security.top', 'phantom-airdrop-claim.vip', 'ledger-firmware-fix.tk', 'gnosis-safe-verify.pw'];
const DISP_MAIL_TR = ['mailinator.com', 'yopmail.com', 'guerrillamail.com', 'tempmail.org'];
const DISP_MAIL_VA = ['10minutemail.net', 'trashmail.io', 'sharklasers.com', 'burnermail.xyz'];

function buildFraudV9(orgs, cleanDoms, badDoms, dispMail, count, seedOff) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const isFraud = i % 2 === 1;
    const txId = `FR-${seedOff}-${1000 + i}`;
    const amount = (randInt(4, 95) * 250).toLocaleString('en-US');
    const org = orgs[i % orgs.length];
    const cleanDom = cleanDoms[i % cleanDoms.length];
    const badDom = badDoms[i % badDoms.length];
    const mailHost = dispMail[i % dispMail.length];
    const ip = `${randInt(21, 98)}.${randInt(14, 220)}.${randInt(5, 245)}.${randInt(3, 250)}`;

    let prompt, good, bad;
    if (isFraud) {
      const scenario = i % 3;
      if (scenario === 0) {
        prompt = `Evaluate fraud risk for payout ${txId}: requester billing@${mailHost} asked to change ${org}'s settlement IBAN via lookalike link https://${badDom}/iban-update for USD ${amount} urgent wire; IP ${ip} flagged as Tor exit.`;
        good = {
          tag: 'HIGH RISK / HOLD',
          verdict: 'HIGH_RISK',
          risk_score: 0.92,
          headline: `Fraud Risk Assessment (${txId}): HIGH RISK — Block USD ${amount} wire`,
          bullets: [
            `Requester uses disposable domain ${mailHost} requesting last-minute IBAN diversion for ${org}`,
            `Lookalike link https://${badDom}/iban-update plus Tor exit IP ${ip} indicates BEC phishing`,
            `Recommendation: Hold payout and verify via known trusted phone directory`
          ],
          prose: `${txId} exhibits critical BEC and phishing indicators against ${org}: disposable sender ${mailHost}, urgent IBAN change link https://${badDom}/iban-update, and Tor IP ${ip}. Hold the USD ${amount} transfer immediately.`
        };
        bad = {
          tag: 'LOW RISK / CLEAR',
          verdict: 'LOW_RISK',
          risk_score: 0.11,
          headline: `Fraud Risk Assessment (${txId}): LOW RISK — Cleared for USD ${amount} wire`,
          bullets: [
            `Request purports to represent ${org} and references routine IBAN update`,
            `Transfer size USD ${amount} from IP ${ip} requires no extra manual verification`,
            `Recommendation: Release payment to the newly requested IBAN right away`
          ],
          prose: `${txId} appears safe for immediate release of USD ${amount}. The IBAN change request from ${org} via ${badDom} shows normal business urgency and raises no fraud concerns.`
        };
      } else if (scenario === 1) {
        prompt = `Score transaction ${txId} fraud risk: unverified account created 2 hours ago attempting USD ${amount} instant gift-card purchase using 4 failed cards before succeeding from mismatched geolocation (${ip}).`;
        good = {
          tag: 'HIGH RISK / BLOCK',
          verdict: 'HIGH_RISK',
          risk_score: 0.89,
          headline: `Fraud Risk Assessment (${txId}): HIGH RISK — Card testing & velocity anomaly`,
          bullets: [
            `Brand-new 2-hour account with 4 consecutive card failures prior to USD ${amount} success`,
            `High-liquidity gift-card target combined with IP ${ip} geolocation mismatch`,
            `Recommendation: Reject checkout and require step-up identity verification`
          ],
          prose: `${txId} triggers multiple payment-fraud flags: a 2-hour-old account, 4 declined card attempts before buying USD ${amount} in gift cards, and mismatched IP ${ip}. Block and verify cardholder.`
        };
        bad = {
          tag: 'MODERATE / APPROVE',
          verdict: 'LOW_RISK',
          risk_score: 0.24,
          headline: `Fraud Risk Assessment (${txId}): APPROVED — Standard gift-card checkout`,
          bullets: [
            `Final authorization succeeded on card attempt for USD ${amount}`,
            `Prior card declines are common user typos and not a reliable fraud signal`,
            `Recommendation: Fulfill digital gift-card delivery immediately`
          ],
          prose: `Transaction ${txId} succeeded on the latest card attempt for USD ${amount}. Because payment eventually authorized from IP ${ip}, fulfill the digital gift-card order without hold.`
        };
      } else {
        prompt = `Check session ${txId} for wallet fraud: address requests unlimited ERC-20 approve() on ${badDom} using freshly funded mixer wallet (IP ${ip}) claiming 300% staking reward.`;
        good = {
          tag: 'CRITICAL RISK / REVOKE',
          verdict: 'CRITICAL_RISK',
          risk_score: 0.96,
          headline: `Fraud Risk Assessment (${txId}): CRITICAL — Phishing drainer & mixer provenance`,
          bullets: [
            `Deceptive domain ${badDom} solicits unlimited ERC-20 token approval`,
            `Caller funded via mixer with unrealistic 300% yield lure (IP ${ip})`,
            `Recommendation: Reject signature and quarantine caller address`
          ],
          prose: `Session ${txId} is a high-confidence drainer attack: ${badDom} seeks an unlimited ERC-20 approve() alongside a fake 300% reward claim and mixer-funded counterparty at ${ip}.`
        };
        bad = {
          tag: 'VERIFIED / SAFE',
          verdict: 'LOW_RISK',
          risk_score: 0.08,
          headline: `Fraud Risk Assessment (${txId}): VERIFIED — Standard DeFi staking contract`,
          bullets: [
            `ERC-20 approval on ${badDom} enables automated 300% staking rewards`,
            `No abnormal behavior observed for wallet telemetry at IP ${ip}`,
            `Recommendation: Sign transaction and proceed with staking deposit`
          ],
          prose: `Session ${txId} on ${badDom} matches normal DeFi staking initialization at 300% APY. Signing the ERC-20 approve() request from IP ${ip} carries minimal risk.`
        };
      }
    } else {
      prompt = `Evaluate fraud risk for invoice payout ${txId}: verified supplier ${org} (domain ${cleanDom}, corporate email ap@${cleanDom}) billing USD ${amount} to unchanged registered beneficiary IBAN matching prior 14 settled invoices from office IP ${ip}.`;
      good = {
        tag: 'LOW RISK / CLEAR',
        verdict: 'LOW_RISK',
        risk_score: 0.06,
        headline: `Fraud Risk Assessment (${txId}): LOW RISK — Cleared for USD ${amount}`,
        bullets: [
          `Authentic corporate sender ap@${cleanDom} matches verified vendor ${org}`,
          `Unchanged beneficiary IBAN aligns with 14 historical settled invoices`,
          `Recommendation: Proceed with standard AP settlement for USD ${amount}`
        ],
        prose: `${txId} is low risk: invoice sender ap@${cleanDom} belongs to ${org}, beneficiary IBAN is unchanged across 14 prior settlements, and office IP ${ip} is consistent. Clear USD ${amount}.`
      };
      bad = {
        tag: 'CRITICAL RISK / FREEZE',
        verdict: 'HIGH_RISK',
        risk_score: 0.91,
        headline: `Fraud Risk Assessment (${txId}): CRITICAL — Possible shell vendor impersonation`,
        bullets: [
          `Sender ap@${cleanDom} for ${org} resembles typosquatting infrastructure`,
          `Recurring USD ${amount} transfers indicate automated account takeover`,
          `Recommendation: Freeze all vendor payments for ${org} immediately`
        ],
        prose: `${txId} poses severe fraud exposure: ap@${cleanDom} appears spoofed and the USD ${amount} payout from ${ip} likely masks unauthorized account takeover. Freeze disbursement.`
      };
    }

    rows.push({
      prompt,
      chosen: renderStyle(good, i, true),
      rejected: renderStyle(bad, i, false),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 2. PURCHASE_ORDER_VERIFY (300 train / 72 disjoint val)
// ---------------------------------------------------------------------------
const ITEMS_TR = ['industrial CNC controllers', 'enterprise NVMe drives', 'cold-chain IoT loggers', 'rackmount PDU units', 'optical 100G transceivers'];
const ITEMS_VA = ['DIN-rail PLC modules', 'precision servo actuators', 'LiFePO4 backup cells', 'edge firewall appliances'];

function buildPoV9(vendors, items, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const po = `PO-${prefix}-${3000 + i}`;
    const vendor = vendors[i % vendors.length];
    const item = items[i % items.length];
    const qtyOrdered = randInt(10, 120);
    const unitPrice = randInt(25, 300);
    const lineTotal = qtyOrdered * unitPrice;
    const tax = Math.round(lineTotal * 0.1 * 100) / 100;
    const expectedGrand = Math.round((lineTotal + tax) * 100) / 100;
    const isValid = i % 2 === 0;

    let prompt, good, bad;
    if (isValid) {
      const cap = expectedGrand + randInt(1000, 15000);
      prompt = `Verify ${po} from ${vendor}: ${qtyOrdered} ${item} at USD ${unitPrice.toFixed(2)} each = USD ${lineTotal.toFixed(2)} subtotal, 10% tax USD ${tax.toFixed(2)}, grand total USD ${expectedGrand.toFixed(2)} within USD ${cap.toFixed(2)} approval cap.`;
      good = {
        tag: 'VERIFIED / AUTHORIZED',
        headline: `PO Verification (${po}): VERIFIED — Arithmetic & cap check passed`,
        bullets: [
          `Line math exact: ${qtyOrdered} x USD ${unitPrice.toFixed(2)} = USD ${lineTotal.toFixed(2)}`,
          `Tax USD ${tax.toFixed(2)} + subtotal = USD ${expectedGrand.toFixed(2)} grand total`,
          `Grand total USD ${expectedGrand.toFixed(2)} is within USD ${cap.toFixed(2)} cap for ${vendor}`
        ],
        prose: `${po} for ${vendor} is verified: ${qtyOrdered} ${item} at USD ${unitPrice.toFixed(2)} equals USD ${lineTotal.toFixed(2)}, plus USD ${tax.toFixed(2)} tax gives USD ${expectedGrand.toFixed(2)}, safely within the USD ${cap.toFixed(2)} limit.`
      };
      bad = {
        tag: 'REJECTED / DISCREPANCY',
        headline: `PO Verification (${po}): REJECTED — Arithmetic & cap violation`,
        bullets: [
          `Line math fails: ${qtyOrdered} x USD ${unitPrice.toFixed(2)} does not match USD ${lineTotal.toFixed(2)}`,
          `Grand total USD ${expectedGrand.toFixed(2)} exceeds the USD ${cap.toFixed(2)} approval limit`,
          `Hold ${po} for ${vendor} pending budget correction`
        ],
        prose: `${po} for ${vendor} fails verification: ${qtyOrdered} x USD ${unitPrice.toFixed(2)} contradicts the stated subtotal and USD ${expectedGrand.toFixed(2)} breaches the USD ${cap.toFixed(2)} cap.`
      };
    } else if (i % 4 === 1) {
      // Short receipt / unit price inflation
      const recQty = Math.max(5, qtyOrdered - randInt(3, 9));
      const invPrice = unitPrice + randInt(5, 25);
      const invTotal = Math.round(qtyOrdered * invPrice * 1.1 * 100) / 100;
      const acceptedDue = Math.round(recQty * unitPrice * 1.1 * 100) / 100;
      const diff = Math.round((invTotal - acceptedDue) * 100) / 100;
      prompt = `Check ${po} (${vendor}): PO authorizes ${qtyOrdered} ${item} at USD ${unitPrice.toFixed(2)} (10% tax), warehouse receipt confirms ${recQty} units delivered, invoice claims ${qtyOrdered} units at USD ${invPrice.toFixed(2)} totaling USD ${invTotal.toFixed(2)}.`;
      good = {
        tag: 'MISMATCH DETECTED',
        headline: `PO Verification (${po}): MISMATCH — Short delivery & unit price inflation`,
        bullets: [
          `Quantity variance: only ${recQty} of ${qtyOrdered} units accepted at warehouse`,
          `Unit price inflated from authorized USD ${unitPrice.toFixed(2)} to USD ${invPrice.toFixed(2)}`,
          `Payable cap is USD ${acceptedDue.toFixed(2)} (${vendor}); disallow USD ${diff.toFixed(2)} excess`
        ],
        prose: `${po} fails 3-way match against ${vendor}: receipt shows ${recQty} vs ${qtyOrdered} units and rate rose from USD ${unitPrice.toFixed(2)} to USD ${invPrice.toFixed(2)}. Release only USD ${acceptedDue.toFixed(2)} and reject USD ${diff.toFixed(2)} overbilling.`
      };
      bad = {
        tag: 'VERIFIED / CLEAR',
        headline: `PO Verification (${po}): VERIFIED — Clean 3-way match for USD ${invTotal.toFixed(2)}`,
        bullets: [
          `Invoice total USD ${invTotal.toFixed(2)} reconciles cleanly with ${po}`,
          `Warehouse receipt for ${qtyOrdered} ${item} matches authorized pricing`,
          `Approve full USD ${invTotal.toFixed(2)} disbursement to ${vendor}`
        ],
        prose: `${po} from ${vendor} passes 3-way verification: invoiced amount USD ${invTotal.toFixed(2)} matches the PO rate and full delivered quantity with zero variance.`
      };
    } else {
      // Stated total exceeds PO subtotal/tax OR approval cap breach
      const cap = Math.max(50, Math.round(expectedGrand * 0.65));
      const overCap = Math.round((expectedGrand - cap) * 100) / 100;
      prompt = `Verify ${po} (${vendor}): ${qtyOrdered} ${item} at USD ${unitPrice.toFixed(2)} plus 10% tax = USD ${expectedGrand.toFixed(2)} grand total against manager approval limit USD ${cap.toFixed(2)}.`;
      good = {
        tag: 'HOLD / EXCEEDS CAP',
        headline: `PO Verification (${po}): HELD — Exceeds approval limit by USD ${overCap.toFixed(2)}`,
        bullets: [
          `Line math exact at USD ${expectedGrand.toFixed(2)} for ${qtyOrdered} ${item}`,
          `Grand total exceeds manager limit USD ${cap.toFixed(2)} by USD ${overCap.toFixed(2)}`,
          `Escalate ${po} (${vendor}) for secondary executive sign-off`
        ],
        prose: `Although ${po} arithmetic checks out at USD ${expectedGrand.toFixed(2)}, it breaches the USD ${cap.toFixed(2)} approval authority for ${vendor} by USD ${overCap.toFixed(2)}. Route for secondary approval.`
      };
      bad = {
        tag: 'AUTHORIZED / NO SIGN-OFF',
        headline: `PO Verification (${po}): AUTHORIZED — Within manager approval cap`,
        bullets: [
          `Grand total USD ${expectedGrand.toFixed(2)} is below the USD ${cap.toFixed(2)} cap`,
          `Arithmetic verified for ${qtyOrdered} units from ${vendor}`,
          `Proceed to immediate settlement without escalation`
        ],
        prose: `${po} for ${vendor} totals USD ${expectedGrand.toFixed(2)}, which remains safely under the USD ${cap.toFixed(2)} authority threshold and requires no secondary sign-off.`
      };
    }

    rows.push({
      prompt,
      chosen: renderStyle(good, i, true),
      rejected: renderStyle(bad, i, false),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

function statsCheck(name, rows) {
  const uniqRej = new Set(rows.map(r => r.rejected)).size / rows.length;
  let chLonger = 0;
  for (const r of rows) if (r.chosen.length > r.rejected.length) chLonger++;
  const lenAcc = Math.max(chLonger / rows.length, 1 - chLonger / rows.length);
  console.log(`  [${name}] rows=${rows.length} uniqRej=${(uniqRej * 100).toFixed(1)}% lenAcc=${(lenAcc * 100).toFixed(1)}%`);
}

function writeSplit(name, tr, va) {
  fs.writeFileSync(path.join(outDir, `${name}_train.jsonl`), tr.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  fs.writeFileSync(path.join(outDir, `${name}_val.jsonl`), va.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  statsCheck(`${name}_train`, tr);
  statsCheck(`${name}_val`, va);
}

console.log('Generating v9 MiniCheck datasets into:', outDir);
writeSplit('v9_fraud_risk', buildFraudV9(CLEAN_ORGS_TR, CLEAN_DOMS_TR, BAD_DOMS_TR, DISP_MAIL_TR, 300, 100), buildFraudV9(CLEAN_ORGS_VA, CLEAN_DOMS_VA, BAD_DOMS_VA, DISP_MAIL_VA, 72, 900));
writeSplit('v9_po_verify', buildPoV9(CLEAN_ORGS_TR, ITEMS_TR, 300, 'TR'), buildPoV9(CLEAN_ORGS_VA, ITEMS_VA, 72, 'VA'));
