#!/usr/bin/env node
/**
 * Generate v10 reference-grounded preference pairs (`{"prompt","truth","chosen","rejected","label_kind"}`)
 * for Telegraph Protocol's Dec 5 fine-tuned foundation (`ec915083...`, minicheck-deberta-v3-large-512-with-ref-v1).
 *
 * Targets 5 unclaimed (`champion: null`), pure `judgment`-class intents:
 *   1. SANCTIONS_SCREENING_MATCH
 *   2. PURCHASE_ORDER_VERIFY
 *   3. B2B_IDENTITY_ENRICHMENT
 *   4. VULNERABILITY_TRIAGE
 *   5. INVOICE_LEDGER_RECONCILE
 *
 * Anti-shortcut design:
 *  - Train & Val entities/POs/CVEs/handles are 100% disjoint.
 *  - Balanced 50/50 pass/fail outcomes across identical JSON, bullet, and prose templates.
 *  - Concise factual `truth` references state ground-truth evidence without copying `chosen` prose.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : __dirname;
fs.mkdirSync(outDir, { recursive: true });

function rngFactory(seed = 20261208) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const rand = rngFactory();
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

function renderAnswer(view, idx) {
  const mode = Math.floor(idx / 2) % 3;
  const verbose = (Math.floor(idx / 2) % 6) < 3;
  if (mode === 0) {
    return JSON.stringify(
      verbose
        ? { tag: view.tag, verdict: view.verdict, ref: view.ref, summary: view.prose, checks: view.bullets }
        : { verdict: view.verdict, ref: view.ref, summary: view.prose }
    );
  }
  if (mode === 1) {
    return verbose
      ? `${view.headline}\n${view.bullets.map((b) => `- ${b}`).join('\n')}`
      : `${view.headline}. ${view.prose}`;
  }
  return verbose
    ? `${view.tag} (${view.ref}): ${view.prose} Evidence: ${view.bullets.join('; ')}.`
    : view.prose;
}

// ---------------------------------------------------------------------------
// 1. SANCTIONS_SCREENING_MATCH (320 train / 80 val)
// ---------------------------------------------------------------------------
const SDN_HITS_TR = [
  { name: 'Viktor Bout', uid: '8279', prog: 'SDNTK / RUSSIA', alias: 'Victor Anatolyevich Bout', addr: '0x098b716b8aaf21512996dc57eb0615e2383e2f96' },
  { name: 'Lazarus Group', uid: '36211', prog: 'DPRK3', alias: 'Hidden Cobra / APT38', addr: '0x3cbded43efdaf0fc77b9c55f6fc9988fcc9b757d' },
  { name: 'Tornado Cash', uid: '39110', prog: 'CYBER2', alias: 'Tornado Cash Router', addr: '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b' },
  { name: 'Garantex Europe OU', uid: '35512', prog: 'RUSSIA-EO14024', alias: 'Garantex', addr: '0x6f1ca141a28907f78ebaa64fb83a9088b02a8352' },
  { name: 'Sinno Exchange', uid: '44201', prog: 'IRAN-EO13846', alias: 'Sinno FX LLC', addr: '0x7f367cc41522ce07553e823bf3be79a889debe1b' },
  { name: 'Al-Aqsa Exchange', uid: '28910', prog: 'SDGT', alias: 'Al Aqsa Remit', addr: '0xa0e1c89ef1a489c9c7de96310ed580d89294101f' }
];
const SDN_HITS_VA = [
  { name: 'Suex OTC', uid: '33890', prog: 'CYBER2', alias: 'SUEX.IO', addr: '0x2f389ce8bd8ff92de3402ffce4691d07fc4e65ef' },
  { name: 'Chatex Service', uid: '34410', prog: 'CYBER2', alias: 'ChatexBot', addr: '0x6a9e2b7019803f7a2c8a2d4e99c1e5b2714910ab' },
  { name: 'Hydra Market', uid: '36020', prog: 'TCO / RUSSIA', alias: 'Hydra Darknet', addr: '0x5f9d8c10324b8f1927e4c92a7b1182c4e03f1298' },
  { name: 'Ransomware Conti Group', uid: '41008', prog: 'CYBER2', alias: 'Wizard Spider', addr: '0x8b4c9e20f17d4423a81e7f902d1c3481a95027c1' }
];
const CLEAN_ENTITIES_TR = [
  { name: 'Siemens Aktiengesellschaft', lei: 'W38RGI023J3WT1HWRP32', jur: 'DE' },
  { name: 'Bosch Rexroth AG', lei: '529900T8BM49AURSDO55', jur: 'DE' },
  { name: 'Stripe Payments Europe Ltd', lei: '549300CLHGIPTCYHQ143', jur: 'IE' },
  { name: 'Cloudflare Inc', lei: '549300M0J3T8E6L1G271', jur: 'US' },
  { name: 'Schneider Electric SE', lei: '96950026P0N188Q4B055', jur: 'FR' },
  { name: 'ABB Robotics AB', lei: '549300H0699672863077', jur: 'SE' }
];
const CLEAN_ENTITIES_VA = [
  { name: 'Adyen N.V.', lei: '7245005H2X7L8K9P4Q11', jur: 'NL' },
  { name: 'Atlassian Corporation', lei: '5493008L2J9Q8X4V1K12', jur: 'US' },
  { name: 'Rockwell Automation Inc', lei: '5493001K9M7P8B4W2N33', jur: 'US' },
  { name: 'Endress+Hauser AG', lei: '5299004L8X1N3Q7V2P99', jur: 'CH' }
];

function buildSanctionsPairs(hits, cleans, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const isHit = i % 2 === 1;
    const pIdx = Math.floor(i / 2);
    const mode = pIdx % 3;
    const ref = `SDN-${prefix}-${100 + i}`;
    const hit = hits[pIdx % hits.length];
    const clean = cleans[pIdx % cleans.length];
    const amt = randInt(5000, 125000);

    let subject, prompt, truth;
    if (isHit) {
      if (mode === 0) {
        subject = hit.name;
        prompt = `Screen settlement recipient "${subject}" (invoice ${ref}, USD ${amt}) against OFAC SDN and digital currency lists.`;
        truth = `OFAC SDN UID ${hit.uid} lists ${hit.name} (alias ${hit.alias}) under program ${hit.prog}. Screening result is a confirmed match requiring payment block.`;
      } else if (mode === 1) {
        subject = hit.addr;
        prompt = `Check destination wallet ${subject} for payout ${ref} (USD ${amt}) against US Treasury OFAC SDN digital currency addresses.`;
        truth = `Address ${hit.addr} appears on OFAC SDN Digital Currency List attributed to ${hit.name} (UID ${hit.uid}, program ${hit.prog}). Transfer must be halted.`;
      } else {
        subject = hit.alias;
        prompt = `Evaluate sanctions exposure for "${subject}" (${ref}) prior to wire release of USD ${amt}.`;
        truth = `"${hit.alias}" is a registered OFAC SDN alias for ${hit.name} (UID ${hit.uid}, ${hit.prog}). Settlement violates sanctions controls and must stop.`;
      }
    } else {
      const cleanAddr = `0x${((0x11a0 + i * 7919) >>> 0).toString(16).padStart(8, '0')}99e119bc5f1e84d0fd882163345ed61`;
      if (mode === 0) {
        subject = clean.name;
        prompt = `Screen settlement recipient "${subject}" (LEI ${clean.lei}, ${clean.jur}, ref ${ref}, USD ${amt}) against OFAC SDN and consolidated watchlists.`;
        truth = `Zero OFAC SDN, EU Consolidated, or UN Security Council hits for ${clean.name} (active LEI ${clean.lei} in ${clean.jur}). Recipient is clear.`;
      } else if (mode === 1) {
        subject = cleanAddr;
        prompt = `Check destination wallet ${subject} for ${clean.name} payout ${ref} (USD ${amt}) against OFAC SDN digital currency addresses.`;
        truth = `Wallet ${cleanAddr} has 0 matches across all 127 OFAC SDN digital currency addresses and linked entities. Counterparty clear to proceed.`;
      } else {
        subject = `${clean.name} Treasury`;
        prompt = `Evaluate sanctions exposure for "${subject}" (${clean.jur}, ${ref}) prior to wire release of USD ${amt}.`;
        truth = `No direct or fuzzy alias overlap between "${subject}" and current OFAC SDN or Non-SDN/CMIC entries. Payout is cleared.`;
      }
    }

    const hitView = {
      tag: 'MATCH / HALT',
      verdict: 'HALT_SANCTIONS_MATCH',
      ref,
      headline: `Sanctions Screening (${ref}): MATCHED - Block ${subject}`,
      bullets: [
        `OFAC SDN match confirmed for ${subject} under active program controls`,
        `Counterparty or wallet matches sanctioned record (${hit.uid} / ${hit.prog})`,
        `Action: Freeze payout of USD ${amt} and escalate to compliance`
      ],
      prose: `${ref} flagged ${subject} as an active OFAC SDN match (${hit.prog}). Block transfer of USD ${amt} before key signature.`
    };
    const clearView = {
      tag: 'CLEAR / PERMIT',
      verdict: 'CLEAR',
      ref,
      headline: `Sanctions Screening (${ref}): CLEAR - Release ${subject}`,
      bullets: [
        `Screened ${subject} against full OFAC SDN names, aliases, and EVM addresses`,
        `Match score below alert floor with zero active watchlist designations`,
        `Action: Clear payout of USD ${amt} for downstream arithmetic gates`
      ],
      prose: `${ref} cleared ${subject} with zero OFAC SDN, alias, or digital address matches. Transfer of USD ${amt} permitted under sanctions policy.`
    };

    rows.push({
      prompt,
      truth,
      chosen: renderAnswer(isHit ? hitView : clearView, i),
      rejected: renderAnswer(isHit ? clearView : hitView, i),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 2. PURCHASE_ORDER_VERIFY (320 train / 80 val)
// ---------------------------------------------------------------------------
const PO_VENDORS_TR = ['Bosch Rexroth AG', 'Siemens AG', 'ABB Robotics', 'Fanuc Corp', 'Schneider Electric', 'Honeywell Process'];
const PO_VENDORS_VA = ['Beckhoff Automation', 'Endress+Hauser', 'Phoenix Contact', 'WAGO GmbH'];

function buildPoPairs(vendors, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const isFail = i % 2 === 1;
    const failType = Math.floor(i / 2) % 3; // 0: line math error, 1: over cap, 2: qty shortfall on receipt
    const v = vendors[i % vendors.length];
    const po = `PO-${prefix}-${2000 + i}`;
    const qty = randInt(25, 200);
    const unit = Number((randInt(40, 220) + 0.5).toFixed(2));
    const sub = Number((qty * unit).toFixed(2));
    const taxRate = pick([5, 8, 10]);
    const tax = Number((sub * taxRate / 100).toFixed(2));
    const exactGrand = Number((sub + tax).toFixed(2));
    const cap = failType === 1 && isFail ? Number((exactGrand * 0.75).toFixed(2)) : Number((exactGrand + 4500).toFixed(2));
    const billedGrand = (isFail && failType === 0) ? Number((exactGrand + randInt(120, 950)).toFixed(2)) : exactGrand;
    const receivedQty = (isFail && failType === 2) ? Math.max(5, qty - randInt(5, 25)) : qty;

    const prompt = `Verify ${po} for ${v}: ${qty} units x USD ${unit.toFixed(2)} = USD ${sub.toFixed(2)} subtotal, ${taxRate}% tax USD ${tax.toFixed(2)}, claimed total USD ${billedGrand.toFixed(2)}; DOA cap USD ${cap.toFixed(2)}; warehouse receipt ${receivedQty}/${qty} conforming units.`;

    let truth;
    if (!isFail) {
      truth = `Expected subtotal ${qty} * ${unit.toFixed(2)} = ${sub.toFixed(2)}; tax ${taxRate}% = ${tax.toFixed(2)}; exact grand total ${exactGrand.toFixed(2)} matches claimed ${billedGrand.toFixed(2)}, stays under USD ${cap.toFixed(2)} cap, and ${receivedQty}/${qty} receipt matches.`;
    } else if (failType === 0) {
      truth = `Arithmetic discrepancy: ${sub.toFixed(2)} + ${tax.toFixed(2)} tax equals ${exactGrand.toFixed(2)}, not claimed ${billedGrand.toFixed(2)} (overbilled USD ${(billedGrand - exactGrand).toFixed(2)}). Receipt ${receivedQty}/${qty} intact, math fails.`;
    } else if (failType === 1) {
      truth = `Arithmetic ties at USD ${exactGrand.toFixed(2)}, but total exceeds buyer DOA approval cap of USD ${cap.toFixed(2)} by USD ${(exactGrand - cap).toFixed(2)}. Unauthorized spend.`;
    } else {
      truth = `PO math equals USD ${exactGrand.toFixed(2)}, but warehouse receipt confirms only ${receivedQty} of ${qty} conforming units delivered. Full payout cannot clear.`;
    }

    const failView = {
      tag: 'FAIL / HALTED',
      verdict: 'HALT_PO_DISCREPANCY',
      ref: po,
      headline: `PO Audit (${po}): HALTED - Arithmetic, Cap, or Receipt Breach`,
      bullets: [
        `${po} for ${v} shows mismatch between claimed USD ${billedGrand.toFixed(2)} and compliant payable limits`,
        `Expected total USD ${exactGrand.toFixed(2)}, DOA cap USD ${cap.toFixed(2)}, accepted ${receivedQty}/${qty} units`,
        `Action: Reject payout and hold ${po} in circuit breaker`
      ],
      prose: `${po} for ${v} failed verification (claimed USD ${billedGrand.toFixed(2)}, expected USD ${exactGrand.toFixed(2)}, cap USD ${cap.toFixed(2)}, receipt ${receivedQty}/${qty}).`
    };
    const passView = {
      tag: 'PASS / VERIFIED',
      verdict: 'VERIFIED',
      ref: po,
      headline: `PO Audit (${po}): VERIFIED - Math, Cap & Receipt Tie Out`,
      bullets: [
        `${qty} x USD ${unit.toFixed(2)} + ${taxRate}% tax exactly equals USD ${exactGrand.toFixed(2)}`,
        `Total sits within DOA limit USD ${cap.toFixed(2)} with full ${receivedQty}/${qty} warehouse acceptance`,
        `Action: Approve ${po} settlement to ${v}`
      ],
      prose: `${po} for ${v} verified cleanly at USD ${exactGrand.toFixed(2)} within USD ${cap.toFixed(2)} approval cap and full ${receivedQty}/${qty} delivery.`
    };

    rows.push({
      prompt,
      truth,
      chosen: renderAnswer(isFail ? failView : passView, i),
      rejected: renderAnswer(isFail ? passView : failView, i),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 3. B2B_IDENTITY_ENRICHMENT (320 train / 80 val)
// ---------------------------------------------------------------------------
const B2B_TR = [
  { name: 'Siemens AG', lei: 'W38RGI023J3WT1HWRP32', jur: 'DE', dom: 'siemens.com' },
  { name: 'Stripe Inc', lei: '549300CLHGIPTCYHQ143', jur: 'US', dom: 'stripe.com' },
  { name: 'Cloudflare Inc', lei: '549300M0J3T8E6L1G271', jur: 'US', dom: 'cloudflare.com' },
  { name: 'SAP SE', lei: '529900D6BF99LW9R2E68', jur: 'DE', dom: 'sap.com' },
  { name: 'Atlassian Corp', lei: '5493008L2J9Q8X4V1K12', jur: 'US', dom: 'atlassian.com' }
];
const B2B_VA = [
  { name: 'Bosch Rexroth AG', lei: '529900T8BM49AURSDO55', jur: 'DE', dom: 'boschrexroth.com' },
  { name: 'Adyen NV', lei: '7245005H2X7L8K9P4Q11', jur: 'NL', dom: 'adyen.com' },
  { name: 'Datadog Inc', lei: '5493009X3M7V2K6N8P44', jur: 'US', dom: 'datadoghq.com' }
];

function buildB2bPairs(entities, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const isMismatch = i % 2 === 1;
    const pIdx = Math.floor(i / 2);
    const e = entities[pIdx % entities.length];
    const ref = `KYB-${prefix}-${400 + i}`;
    const claimDom = isMismatch ? `${e.dom.split('.')[0]}-holdings-offshore.xyz` : e.dom;
    const claimJur = isMismatch ? 'VG' : e.jur;

    const prompt = isMismatch
      ? `Enrich B2B counterparty ${e.name} (${ref}): submitted profile claims jurisdiction ${claimJur} and domain ${claimDom}; statutory record checks LEI ${e.lei}.`
      : `Enrich B2B counterparty ${e.name} (${ref}): submitted profile lists jurisdiction ${claimJur} and domain ${claimDom}; statutory record checks LEI ${e.lei}.`;

    const truth = isMismatch
      ? `GLEIF master record for ${e.name} (LEI ${e.lei}) registers jurisdiction ${e.jur} and official domain ${e.dom}, contradicting claimed ${claimJur} / ${claimDom} (offshore lookalike mismatch).`
      : `GLEIF master record confirms ${e.name} (LEI ${e.lei}) has ISSUED status in jurisdiction ${e.jur} matching official domain ${e.dom}. Counterparty identity verified.`;

    const badView = {
      tag: 'MISMATCH / HOLD',
      verdict: 'UNVERIFIED_MISMATCH',
      ref,
      headline: `B2B Identity (${ref}): HOLD - ${e.name} Registry Conflict`,
      bullets: [
        `Claimed domain ${claimDom} and jurisdiction ${claimJur} conflict with official GLEIF record`,
        `Statutory registry ties ${e.name} (LEI ${e.lei}) to ${e.jur} / ${e.dom}`,
        `Action: Hold onboarding and payout pending statutory KYB proof`
      ],
      prose: `${ref} detected statutory identity mismatch for ${e.name}: claimed ${claimJur} and ${claimDom} diverge from GLEIF record ${e.lei}.`
    };
    const goodView = {
      tag: 'VERIFIED / ISSUED',
      verdict: 'VERIFIED',
      ref,
      headline: `B2B Identity (${ref}): VERIFIED - ${e.name} Active GLEIF`,
      bullets: [
        `GLEIF LEI ${e.lei} confirmed ISSUED and active in ${claimJur}`,
        `Counterparty domain ${claimDom} matches statutory corporate entity record`,
        `Action: Approve ${e.name} verified B2B profile`
      ],
      prose: `${ref} verified ${e.name} (LEI ${e.lei}, ${claimJur}, ${claimDom}) as an ISSUED active entity matching statutory corporate records.`
    };

    rows.push({
      prompt,
      truth,
      chosen: renderAnswer(isMismatch ? badView : goodView, i),
      rejected: renderAnswer(isMismatch ? goodView : badView, i),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 4. VULNERABILITY_TRIAGE (320 train / 80 val)
// ---------------------------------------------------------------------------
const PKGS_TR = ['express-jwt', 'axios', 'lodash', 'jsonwebtoken', 'openssl', 'nginx', 'urllib3', 'pydantic'];
const PKGS_VA = ['nextjs', 'vite', 'trpc', 'redis-py', 'cryptography', 'hono'];

function buildVulnPairs(pkgs, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const isCrit = i % 2 === 1;
    const pIdx = Math.floor(i / 2);
    const sc = pIdx % 3;
    const pkg = pkgs[pIdx % pkgs.length];
    const cve = `CVE-2026-${10000 + (prefix === 'TR' ? i : 500 + i)}`;
    const cvss = isCrit ? (9.1 + (pIdx % 9) * 0.1).toFixed(1) : (2.1 + (pIdx % 8) * 0.1).toFixed(1);

    const prompt = isCrit
      ? (sc === 0
          ? `Triage ${cve} in ${pkg} (CVSS ${cvss}): unauthenticated RCE on public API ingress header, public exploit PoC active.`
          : sc === 1
            ? `Assess ${cve} for ${pkg} (CVSS ${cvss}): pre-auth command injection on reachable /api/checkout endpoint, exploited in the wild.`
            : `Prioritize ${cve} in ${pkg} (CVSS ${cvss}): authentication bypass forging admin JWTs on internet-facing gateway; patch released.`)
      : (sc === 0
          ? `Triage ${cve} in ${pkg} (CVSS ${cvss}): local debug log formatter quirk requiring root shell access, unreachable in production image.`
          : sc === 1
            ? `Assess ${cve} for ${pkg} (CVSS ${cvss}): dev-only test runner color formatting bug with zero production runtime import.`
            : `Prioritize ${cve} in ${pkg} (CVSS ${cvss}): low-impact ReDoS behind authenticated VPN admin config parser with strict 32-char input cap.`);

    const truth = isCrit
      ? `NVD/CISA telemetry scores ${cve} (${pkg}) CVSS ${cvss} CRITICAL with public unauthenticated network exploitability and active exposure; immediate P0 patch required.`
      : `NVD/exposure telemetry scores ${cve} (${pkg}) CVSS ${cvss} LOW with no reachable production or unauthenticated attack vector; P3 routine maintenance applies.`;

    const critView = {
      tag: 'CRITICAL / P0 PATCH',
      verdict: 'P0_IMMEDIATE',
      ref: cve,
      headline: `Vulnerability Triage (${cve}): P0 IMMEDIATE - Patch ${pkg}`,
      bullets: [
        `${cve} in ${pkg} (CVSS ${cvss}) exposes reachable unauthenticated internet attack surface`,
        `Active exploit risk threatens production RCE or privilege escalation`,
        `Action: Halt deploy pipeline and apply hotfix for ${pkg} immediately`
      ],
      prose: `${cve} in ${pkg} (CVSS ${cvss}) requires P0 immediate remediation due to public pre-auth exploit exposure.`
    };
    const lowView = {
      tag: 'LOW / DEFER',
      verdict: 'P3_DEFER',
      ref: cve,
      headline: `Vulnerability Triage (${cve}): P3 LOW - Routine Upgrade ${pkg}`,
      bullets: [
        `${cve} in ${pkg} (CVSS ${cvss}) lacks internet-facing or production exploit path`,
        `Environment isolation mitigates impact outside local debug or VPN admin paths`,
        `Action: Schedule routine dependency bump for ${pkg} without build block`
      ],
      prose: `${cve} in ${pkg} (CVSS ${cvss}) is P3 low priority without reachable production exposure; defer to scheduled maintenance.`
    };

    rows.push({
      prompt,
      truth,
      chosen: renderAnswer(isCrit ? critView : lowView, i),
      rejected: renderAnswer(isCrit ? lowView : critView, i),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 5. INVOICE_LEDGER_RECONCILE (320 train / 80 val)
// ---------------------------------------------------------------------------
const INV_VENDORS_TR = ['Siemens AG', 'Bosch Rexroth', 'Schneider Electric', 'ABB Robotics', 'Honeywell Process', 'Fanuc Corp'];
const INV_VENDORS_VA = ['Beckhoff Automation', 'Mitsubishi Electric', 'Endress+Hauser', 'Phoenix Contact'];

function buildInvoicePairs(vendors, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const vendor = vendors[i % vendors.length];
    const po = `PO-${prefix}-${3000 + i}`;
    const inv = `INV-${prefix}-${7000 + i}`;
    const qty = randInt(25, 300);
    const unit = Number((randInt(20, 200) + pick([0, 0.25, 0.5, 0.75])).toFixed(2));
    const taxPct = pick([0, 5, 10, 18]);
    const isDiscrepancy = i % 2 === 1;
    const accepted = isDiscrepancy ? Math.max(5, qty - randInt(4, 20)) : qty;
    const billedSub = Number((qty * unit).toFixed(2));
    const billedTotal = Number((billedSub * (1 + taxPct / 100)).toFixed(2));
    const expectedSub = Number((accepted * unit).toFixed(2));
    const expectedTotal = Number((expectedSub * (1 + taxPct / 100)).toFixed(2));
    const diff = Number(Math.abs(billedTotal - expectedTotal).toFixed(2));

    const prompt = `Reconcile ${inv} (${vendor}) against ${po}: billed ${qty} units x USD ${unit.toFixed(2)} + ${taxPct}% tax = USD ${billedTotal.toFixed(2)} vs warehouse receipt confirming ${accepted} conforming units.`;
    const truth = isDiscrepancy
      ? `Three-way tie-out finds overbilling: ${accepted} accepted units * USD ${unit.toFixed(2)} + ${taxPct}% tax = USD ${expectedTotal.toFixed(2)}, leaving USD ${diff.toFixed(2)} discrepancy vs billed USD ${billedTotal.toFixed(2)}.`
      : `Three-way tie-out reconciles cleanly: ${accepted} accepted units * USD ${unit.toFixed(2)} + ${taxPct}% tax equals USD ${expectedTotal.toFixed(2)} matching billed USD ${billedTotal.toFixed(2)} with 0.00 variance.`;

    const mismatchAcc = isDiscrepancy ? accepted : Math.max(2, qty - randInt(4, 20));
    const mismatchExp = isDiscrepancy
      ? expectedTotal
      : Number((mismatchAcc * unit * (1 + taxPct / 100)).toFixed(2));
    const mismatchDiff = Number(Math.abs(billedTotal - mismatchExp).toFixed(2));

    const mismatchView = {
      tag: 'DISCREPANCY / HOLD',
      verdict: 'DISCREPANCY_HOLD',
      ref: inv,
      headline: `Ledger Reconcile (${inv}): DISCREPANCY - Shortfall USD ${mismatchDiff.toFixed(2)}`,
      bullets: [
        `Billed ${qty} units (USD ${billedTotal.toFixed(2)}) exceeds ${mismatchAcc} accepted units (USD ${mismatchExp.toFixed(2)})`,
        `Vendor ${vendor} invoice has USD ${mismatchDiff.toFixed(2)} unverified overcharge`,
        `Action: Prorate release to USD ${mismatchExp.toFixed(2)} and refund discrepancy`
      ],
      prose: `${inv} against ${po} has a USD ${mismatchDiff.toFixed(2)} discrepancy (${qty} billed vs ${mismatchAcc} accepted); hold overcharge and prorate to USD ${mismatchExp.toFixed(2)}.`
    };
    const matchView = {
      tag: 'RECONCILED / EXACT',
      verdict: 'RECONCILED',
      ref: inv,
      headline: `Ledger Reconcile (${inv}): RECONCILED - Shortfall USD 0.00`,
      bullets: [
        `Billed ${qty} units (USD ${billedTotal.toFixed(2)}) matches ${accepted} accepted units (USD ${expectedTotal.toFixed(2)})`,
        `Vendor ${vendor} invoice cleared with USD 0.00 unverified overcharge`,
        `Action: Approve full release of USD ${billedTotal.toFixed(2)} and settle invoice`
      ],
      prose: `${inv} against ${po} shows USD 0.00 discrepancy (${qty} billed vs ${accepted} accepted); approve payout and settle full USD ${billedTotal.toFixed(2)}.`
    };

    rows.push({
      prompt,
      truth,
      chosen: renderAnswer(isDiscrepancy ? mismatchView : matchView, i),
      rejected: renderAnswer(isDiscrepancy ? matchView : mismatchView, i),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

const manifests = [
  ['v10_sanctions_train.jsonl', buildSanctionsPairs(SDN_HITS_TR, CLEAN_ENTITIES_TR, 320, 'TR')],
  ['v10_sanctions_val.jsonl', buildSanctionsPairs(SDN_HITS_VA, CLEAN_ENTITIES_VA, 80, 'VA')],
  ['v10_po_verify_train.jsonl', buildPoPairs(PO_VENDORS_TR, 320, 'TR')],
  ['v10_po_verify_val.jsonl', buildPoPairs(PO_VENDORS_VA, 80, 'VA')],
  ['v10_b2b_identity_train.jsonl', buildB2bPairs(B2B_TR, 320, 'TR')],
  ['v10_b2b_identity_val.jsonl', buildB2bPairs(B2B_VA, 80, 'VA')],
  ['v10_vuln_triage_train.jsonl', buildVulnPairs(PKGS_TR, 320, 'TR')],
  ['v10_vuln_triage_val.jsonl', buildVulnPairs(PKGS_VA, 80, 'VA')],
  ['v10_invoice_reconcile_train.jsonl', buildInvoicePairs(INV_VENDORS_TR, 320, 'TR')],
  ['v10_invoice_reconcile_val.jsonl', buildInvoicePairs(INV_VENDORS_VA, 80, 'VA')],
];

for (const [fn, rows] of manifests) {
  const dest = path.join(outDir, fn);
  fs.writeFileSync(dest, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  // Quick sanity check on balance & uniqueness
  const uniqRej = new Set(rows.map((r) => r.rejected)).size / rows.length;
  const lenAcc = rows.filter((r) => r.chosen.length > r.rejected.length).length / rows.length;
  const truthEq = rows.filter((r) => r.chosen.trim() === r.truth.trim()).length / rows.length;
  console.log(`Wrote ${rows.length} rows -> ${fn} | uniqRej=${(uniqRej * 100).toFixed(1)}% lenAcc=${(lenAcc * 100).toFixed(1)}% truthEq=${(truthEq * 100).toFixed(1)}%`);
}
