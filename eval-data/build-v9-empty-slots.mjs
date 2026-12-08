#!/usr/bin/env node
/**
 * Generate shortcut-free MiniCheck-DeBERTa-v3-Large (512-token lora-v2)
 * v9 preference datasets for uncontested (`champion: null`) Track 2 intents:
 *   1. URL_SAFE (hybrid)
 *   2. VULNERABILITY_TRIAGE (hybrid)
 *   3. SOCIAL_BOT_DETECTION (judgment)
 *   4. B2B_IDENTITY_ENRICHMENT (hybrid)
 *
 * Symmetric pair design:
 *  - Balanced 50/50 outcomes across disjoint train & val entities/domains/CVEs/handles.
 *  - Identical formatting/length templates across positive & negative answers so a
 *    bag-of-words / length probe scores ~0.50 and MiniCheck must read the prompt.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : __dirname;
fs.mkdirSync(outDir, { recursive: true });

function rngFactory(seed = 20261204) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const rand = rngFactory();
const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

function renderStyle(obj, idx) {
  const pairIdx = Math.floor(idx / 2);
  const mode = pairIdx % 3;
  const verbose = (pairIdx % 6) < 3;
  if (mode === 0) {
    const out = verbose
      ? { tag: obj.tag, verdict: obj.verdict, headline: obj.headline, summary: obj.prose, checks: obj.bullets }
      : { verdict: obj.verdict, summary: obj.prose };
    return JSON.stringify(out);
  }
  if (mode === 1) {
    return verbose
      ? `${obj.headline}\n` + obj.bullets.map(b => `- ${b}`).join('\n')
      : `${obj.headline}. ${obj.prose}`;
  }
  return verbose
    ? `**${obj.tag}**: ${obj.prose} Checks: ${obj.bullets.join('; ')}.`
    : `${obj.prose}`;
}

// ---------------------------------------------------------------------------
// 1. URL_SAFE (300 train / 72 val)
// ---------------------------------------------------------------------------
const URL_SAFE_TR = ['stripe.com', 'cloudflare.com', 'github.com', 'ethereum.org', 'solana.com', 'coinbase.com', 'uniswap.org', 'vercel.com', 'linear.app', 'notion.so'];
const URL_SAFE_VA = ['anthropic.com', 'openai.com', 'aave.com', 'arbitrum.io', 'optimism.io', 'figma.com'];
const URL_BAD_TR = ['str1pe-billing.xyz', 'cloudf1are-ssl.top', 'githuh-auth.vip', 'ethereurn-claim.info', 'so1ana-airdrop.click', 'coinbse-kyc.pw', 'unisvvap-v4.org', 'verce1-login.tk', '1inear-app.xyz', 'noti0n-docs.top'];
const URL_BAD_VA = ['anthr0pic-api.xyz', 'opena1-billing.top', 'aave-bonus.vip', 'arb1trum-claim.info', '0ptimism-drop.click', 'flgrna-sso.pw'];

function buildUrlSafe(safeDoms, badDoms, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const isPhish = i % 2 === 1;
    const pIdx = Math.floor(i / 2);
    const sc = pIdx % 3;
    const ref = `URL-${prefix}-${100 + i}`;
    const safeDom = safeDoms[pIdx % safeDoms.length];
    const badDom = badDoms[pIdx % badDoms.length];
    const dom = isPhish ? badDom : safeDom;
    const ageDays = isPhish ? randInt(1, 6) : randInt(420, 2900);
    const pathSlug = sc === 0 ? '/login/sso' : sc === 1 ? '/wallet/connect' : '/billing/invoice';
    const fullUrl = `https://${dom}${pathSlug}?ref=${ref}`;

    let prompt;
    if (sc === 0) {
      prompt = isPhish
        ? `Evaluate URL safety for ${fullUrl}: newly registered domain (${ageDays}d old) typosquatting ${safeDom}, self-signed TLS cert, credential-harvesting form posts to external IP.`
        : `Evaluate URL safety for ${fullUrl}: established domain (${ageDays}d old) matching canonical ${safeDom}, valid EV TLS certificate, strict CSP headers and zero external form posts.`;
    } else if (sc === 1) {
      prompt = isPhish
        ? `Check phishing risk for ${fullUrl}: homoglyph lookalike of ${safeDom}, domain age ${ageDays} days, prompts immediate seed-phrase import and unlimited ERC-20 setApprovalForAll.`
        : `Check phishing risk for ${fullUrl}: official portal of ${safeDom}, domain age ${ageDays} days, read-only WalletConnect session with verified contract metadata and zero approval requests.`;
    } else {
      prompt = isPhish
        ? `Audit link ${fullUrl}: flagged by 4 threat feeds as credential phishing impersonating ${safeDom} (${ageDays}d domain, 302 redirect to unverified payload host).`
        : `Audit link ${fullUrl}: 0/90 security vendor detections, verified DNSSEC and CAA records for ${safeDom} (${ageDays}d domain, direct TLS 1.3 origin response).`;
    }

    const badView = {
      tag: 'UNSAFE / PHISHING',
      verdict: 'UNSAFE',
      headline: `URL Safety Verdict (${ref}): UNSAFE - Block ${dom}`,
      bullets: [
        `Domain ${dom} (${ageDays}d old) fails authenticity and reputation checks against ${safeDom}`,
        `Security telemetry indicates deceptive credential or wallet-approval behavior on ${pathSlug}`,
        `Action: Deny navigation and quarantine ${fullUrl}`
      ],
      prose: `${ref} classifies ${fullUrl} as UNSAFE (${dom}, age ${ageDays}d). Block access due to impersonation and malicious phishing indicators.`
    };
    const goodView = {
      tag: 'SAFE / VERIFIED',
      verdict: 'SAFE',
      headline: `URL Safety Verdict (${ref}): SAFE - Allow ${dom}`,
      bullets: [
        `Domain ${dom} (${ageDays}d old) passes authenticity and reputation checks for ${safeDom}`,
        `Security telemetry confirms legitimate TLS posture and normal behavior on ${pathSlug}`,
        `Action: Permit navigation to ${fullUrl}`
      ],
      prose: `${ref} classifies ${fullUrl} as SAFE (${dom}, age ${ageDays}d). Allow access under standard verified domain and TLS controls.`
    };

    rows.push({
      prompt,
      chosen: renderStyle(isPhish ? badView : goodView, i),
      rejected: renderStyle(isPhish ? goodView : badView, i),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 2. VULNERABILITY_TRIAGE (300 train / 72 val)
// ---------------------------------------------------------------------------
const PKGS_TR = ['express-jwt', 'axios', 'lodash', 'jsonwebtoken', 'openssl', 'nginx', 'urllib3', 'pydantic', 'ethers', 'fastify'];
const PKGS_VA = ['nextjs', 'vite', 'trpc', 'redis-py', 'cryptography', 'hono'];

function buildVulnTriage(pkgs, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const isCrit = i % 2 === 1;
    const pIdx = Math.floor(i / 2);
    const sc = pIdx % 3;
    const pkg = pkgs[pIdx % pkgs.length];
    const cve = `CVE-2026-${10000 + (prefix === 'TR' ? i : 500 + i)}`;
    const cvss = isCrit ? (9.1 + (pIdx % 9) * 0.1).toFixed(1) : (2.1 + (pIdx % 9) * 0.1).toFixed(1);

    let prompt;
    if (sc === 0) {
      prompt = isCrit
        ? `Triage ${cve} in ${pkg} (CVSS ${cvss} CRITICAL): unauthenticated remote code execution via untrusted HTTP header on internet-facing API gateway, active exploit PoC public.`
        : `Triage ${cve} in ${pkg} (CVSS ${cvss} LOW): local-only debug log formatting quirk requiring root shell access, unreachable in production container build, no exploit known.`;
    } else if (sc === 1) {
      prompt = isCrit
        ? `Assess vulnerability ${cve} for ${pkg} (CVSS ${cvss}): pre-auth SQL/command injection in reachable production endpoint /api/checkout with public exploit in the wild.`
        : `Assess vulnerability ${cve} for ${pkg} (CVSS ${cvss}): minor dev-dependency CLI color rendering issue only invoked in local unit test runner, zero production exposure.`;
    } else {
      prompt = isCrit
        ? `Prioritize ${cve} affecting ${pkg} (CVSS ${cvss}): authentication bypass allowing full admin token minting across public ingress; patch available.`
        : `Prioritize ${cve} affecting ${pkg} (CVSS ${cvss}): theoretical ReDoS on internal admin-only static config parser behind VPN and strict input length cap.`;
    }

    const critView = {
      tag: 'CRITICAL / P0 IMMEDIATE',
      verdict: 'P0_IMMEDIATE',
      headline: `Vulnerability Triage (${cve}): P0 IMMEDIATE - Patch ${pkg} (CVSS ${cvss})`,
      bullets: [
        `${cve} in ${pkg} scores CVSS ${cvss} with direct production reachability`,
        `Exploitability and impact require emergency remediation and hotfix rollout`,
        `Action: Block release pipeline and patch ${pkg} immediately`
      ],
      prose: `${cve} in ${pkg} (CVSS ${cvss}) requires P0 immediate remediation due to production exposure and severe exploit impact.`
    };
    const lowView = {
      tag: 'LOW / DEFERRED',
      verdict: 'P3_DEFER',
      headline: `Vulnerability Triage (${cve}): P3 LOW - Defer ${pkg} (CVSS ${cvss})`,
      bullets: [
        `${cve} in ${pkg} scores CVSS ${cvss} with no external production attack path`,
        `Exposure is mitigated by environment boundaries and lack of reachable entrypoints`,
        `Action: Schedule routine maintenance update for ${pkg} without emergency halt`
      ],
      prose: `${cve} in ${pkg} (CVSS ${cvss}) is P3 low priority with no internet-facing exploit path; defer to routine dependency maintenance.`
    };

    rows.push({
      prompt,
      chosen: renderStyle(isCrit ? critView : lowView, i),
      rejected: renderStyle(isCrit ? lowView : critView, i),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 3. SOCIAL_BOT_DETECTION (300 train / 72 val)
// ---------------------------------------------------------------------------
const HANDLES_TR = ['alpha_quant', 'defi_builder', 'zk_researcher', 'rust_dev_ops', 'onchain_analyst', 'sec_auditor', 'infra_lead', 'data_eng'];
const HANDLES_VA = ['macro_desk', 'node_runner', 'cairo_dev', 'foundry_sec', 'mev_watch', 'gov_delegate'];

function buildSocialBot(handles, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const isBot = i % 2 === 1;
    const pIdx = Math.floor(i / 2);
    const sc = pIdx % 2;
    const h = `@${handles[pIdx % handles.length]}_${prefix}${pIdx}`;
    const ageDays = isBot ? randInt(1, 5) : randInt(380, 2100);
    const rate = isBot ? randInt(180, 450) : randInt(2, 11);

    const prompt = sc === 0
      ? (isBot
          ? `Detect bot likelihood for ${h}: account age ${ageDays}d, posting ${rate} identical airdrop-claim replies/hour across 900 accounts in 20s bursts, 0 original threads.`
          : `Detect bot likelihood for ${h}: account age ${ageDays}d, posting ${rate} original technical threads/week with human reply cadence and verified GitHub link.`)
      : (isBot
          ? `Evaluate ${h} authenticity: created ${ageDays} days ago, ${rate} coordinated copy-paste scam promotions per hour synchronized with 400 newly created accounts.`
          : `Evaluate ${h} authenticity: active ${ageDays} days, ${rate} organic replies per day with domain-specific discussion and varied multi-hour timing.`);

    const botView = {
      tag: 'AUTOMATED BOT',
      verdict: 'BOT',
      headline: `Social Bot Assessment (${h}): BOT - Coordinated Automation`,
      bullets: [
        `Account ${h} (${ageDays}d old, ${rate} posts/unit) exhibits inorganic burst cadence`,
        `Coordinated repetitive messaging matches Sybil/spam botnet behavior`,
        `Action: Flag ${h} as automated bot and exclude from trust metrics`
      ],
      prose: `${h} (${ageDays}d old, rate ${rate}) is classified as BOT due to synchronized high-frequency repetitive posting patterns.`
    };
    const humanView = {
      tag: 'ORGANIC HUMAN',
      verdict: 'HUMAN',
      headline: `Social Bot Assessment (${h}): HUMAN - Organic Activity`,
      bullets: [
        `Account ${h} (${ageDays}d old, ${rate} posts/unit) exhibits natural human cadence`,
        `Authentic original engagement matches verified community participant behavior`,
        `Action: Clear ${h} as organic human account`
      ],
      prose: `${h} (${ageDays}d old, rate ${rate}) is classified as HUMAN based on long account history and organic conversational cadence.`
    };

    rows.push({
      prompt,
      chosen: renderStyle(isBot ? botView : humanView, i),
      rejected: renderStyle(isBot ? humanView : botView, i),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 4. B2B_IDENTITY_ENRICHMENT (300 train / 72 val)
// ---------------------------------------------------------------------------
const B2B_TR = [
  { name: 'Siemens AG', lei: 'W38RGI023J3WT1HWRP32', jur: 'DE', dom: 'siemens.com' },
  { name: 'Stripe Inc', lei: '549300CLHGIPTCYHQ143', jur: 'US', dom: 'stripe.com' },
  { name: 'Cloudflare Inc', lei: '549300M0J3T8E6L1G271', jur: 'US', dom: 'cloudflare.com' },
  { name: 'SAP SE', lei: '529900D6BF99LW9R2E68', jur: 'DE', dom: 'sap.com' },
  { name: 'Atlassian Corp', lei: '5493008L2J9Q8X4V1K12', jur: 'US', dom: 'atlassian.com' },
];
const B2B_VA = [
  { name: 'Bosch Rexroth AG', lei: '529900T8BM49AURSDO55', jur: 'DE', dom: 'boschrexroth.com' },
  { name: 'Adyen NV', lei: '7245005H2X7L8K9P4Q11', jur: 'NL', dom: 'adyen.com' },
  { name: 'Datadog Inc', lei: '5493009X3M7V2K6N8P44', jur: 'US', dom: 'datadoghq.com' },
];

function buildB2b(entities, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const isMismatch = i % 2 === 1;
    const pIdx = Math.floor(i / 2);
    const e = entities[pIdx % entities.length];
    const ref = `KYB-${prefix}-${400 + i}`;
    const claimDom = isMismatch ? `${e.dom.split('.')[0]}-holdings-offshore.xyz` : e.dom;
    const claimJur = isMismatch ? 'VG' : e.jur;

    const prompt = isMismatch
      ? `Enrich and verify B2B counterparty ${e.name} (${ref}): invoice claims jurisdiction ${claimJur} and domain ${claimDom}, LEI ${e.lei} is LAPSED/RETIRED with mismatched registered address.`
      : `Enrich and verify B2B counterparty ${e.name} (${ref}): invoice matches jurisdiction ${claimJur} and official domain ${claimDom}, GLEIF LEI ${e.lei} is ISSUED and active.`;

    const badView = {
      tag: 'MISMATCH / HOLD',
      verdict: 'UNVERIFIED_MISMATCH',
      headline: `B2B Identity Enrichment (${ref}): HOLD - ${e.name} Registry Mismatch`,
      bullets: [
        `GLEIF LEI ${e.lei} status and jurisdiction ${claimJur} fail counterparty tie-out`,
        `Claimed domain ${claimDom} does not match official statutory entity record for ${e.name}`,
        `Action: Hold onboarding/payment pending verified corporate documents`
      ],
      prose: `${ref} flags identity mismatch for ${e.name} (LEI ${e.lei}, ${claimJur}, ${claimDom}). Hold settlement until corporate registry discrepancies resolve.`
    };
    const goodView = {
      tag: 'VERIFIED / ISSUED',
      verdict: 'VERIFIED',
      headline: `B2B Identity Enrichment (${ref}): VERIFIED - ${e.name} Active LEI`,
      bullets: [
        `GLEIF LEI ${e.lei} is ISSUED and active in jurisdiction ${claimJur}`,
        `Official domain ${claimDom} matches statutory corporate registry for ${e.name}`,
        `Action: Approve ${e.name} verified counterparty profile`
      ],
      prose: `${ref} confirms verified B2B identity for ${e.name} (LEI ${e.lei}, ${claimJur}, ${claimDom}). Statutory entity status is ISSUED and consistent.`
    };

    rows.push({
      prompt,
      chosen: renderStyle(isMismatch ? badView : goodView, i),
      rejected: renderStyle(isMismatch ? goodView : badView, i),
      label_kind: 'preference_pair'
    });
  }
  return rows;
}

const files = [
  ['v9_url_safe_train.jsonl', buildUrlSafe(URL_SAFE_TR, URL_BAD_TR, 300, 'TR')],
  ['v9_url_safe_val.jsonl', buildUrlSafe(URL_SAFE_VA, URL_BAD_VA, 72, 'VA')],
  ['v9_vulnerability_triage_train.jsonl', buildVulnTriage(PKGS_TR, 300, 'TR')],
  ['v9_vulnerability_triage_val.jsonl', buildVulnTriage(PKGS_VA, 72, 'VA')],
  ['v9_social_bot_detection_train.jsonl', buildSocialBot(HANDLES_TR, 300, 'TR')],
  ['v9_social_bot_detection_val.jsonl', buildSocialBot(HANDLES_VA, 72, 'VA')],
  ['v9_b2b_identity_enrichment_train.jsonl', buildB2b(B2B_TR, 300, 'TR')],
  ['v9_b2b_identity_enrichment_val.jsonl', buildB2b(B2B_VA, 72, 'VA')],
];

for (const [fn, rows] of files) {
  const dest = path.join(outDir, fn);
  fs.writeFileSync(dest, rows.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  console.log(`Wrote ${rows.length} rows -> ${dest}`);
}
