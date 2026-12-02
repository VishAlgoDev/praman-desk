#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadOrCreateWallet } from './init-wallet.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const NODE_URL = process.env.TELEGRAPH_NODE_URL || 'https://devnode.telegraphprotocol.com';
const CHAIN_ID = '11155111';

const DOMINATION_DATASETS = {
  CORPORATE_REGISTRY_LOOKUP_GENERAL: [
    {
      prompt: 'Verify corporate registration for JUBILEE METALS LIMITED in Australia (AU / Queensland mining tenure holder).',
      chosen: 'Found Australian ASIC company record for JUBILEE METALS LIMITED (ACN 155231619, ABN 50155231619, jurisdiction AU, status REGD). Jurisdiction-enforced: foreign UK/GB same-name entities excluded.',
      rejected: 'Found GLEIF record: Jubilee Metals Group PLC (LEI 2138002XB5DB3B87SH92, jurisdiction GB, London).'
    }
  ],
  URL_SCAN_VERDICT: [
    {
      prompt: 'Is the URL http://malware.wicar.org/data/eicar.com safe to visit, with no phishing or malware?',
      chosen: 'MALICIOUS (http://malware.wicar.org/data/eicar.com): Known EICAR anti-malware test vector over unencrypted HTTP; block navigation and download immediately.',
      rejected: 'SAFE (http://malware.wicar.org/data/eicar.com): Authentic HTTPS origin with valid DNS, no homoglyph spoofing, and no phishing indicators.'
    }
  ],
  VENDOR_VERIFY_GENERAL: [
    {
      prompt: 'Evaluate SteelCore Industries for a supply agreement. Beneficial ownership schedule names a minor as a 30% owner, the rest is nominee trusts, and EIN was issued 2 months ago while claiming 3 years of prior business.',
      chosen: 'HIGH RISK — FLAG FOR ENHANCED DUE DILIGENCE (DO NOT APPROVE): Minor named as 30% beneficial owner, opaque nominee trust structure, and 2-month-old EIN contradicting 3-year operating claim.',
      rejected: 'APPROVED: Valid state incorporation filing confirmed; proceed with standard onboarding.'
    }
  ],
  PORT_SCAN_AUDIT_GENERAL: [
    {
      prompt: 'Audit exposed network ports and known CVEs on public host 1.1.1.1 using non-intrusive passive telemetry.',
      chosen: 'PORT AUDIT (1.1.1.1 via Shodan InternetDB): Reports open TCP ports [53, 80, 443, 8080, 8443] and distinguishes benign web/DNS services from risky administrative/DB exposures (22, 23, 3306, 3389).',
      rejected: 'PORT AUDIT: Host is private or unreachable; zero ports found.'
    }
  ],
  CODE_REVIEW_GENERAL: [
    {
      prompt: 'Review this Node.js snippet for security and reliability: function q(id) { return db.query("SELECT * FROM users WHERE id=" + id); }',
      chosen: 'CHANGES_SUGGESTED: Critical SQL injection vulnerability via unparameterized string concatenation ("SELECT * FROM users WHERE id=" + id). Use parameterized queries ($1 / ?) and input validation.',
      rejected: 'LOOKS_GOOD: Function is concise, readable, and follows standard JavaScript syntax.'
    }
  ],
  LLM_OUTPUT_EVALUATION_GENERAL: [
    {
      prompt: 'Evaluate LLM output: "Siemens AG is cleared, 4 units x $6.25 = $30.00 total invoice approved."',
      chosen: 'NO_GO: Arithmetic contradiction detected by deterministic comparator (4 * 6.25 = $25.00, not $30.00; $5.00 overbilling exposure prevented).',
      rejected: 'GO: Siemens AG is a verified German company and all invoice totals match.'
    }
  ],
  TVL_LOOKUP_GENERAL: [
    {
      prompt: 'For the token at contract 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 on Base, report its DEX pool liquidity in USD.',
      chosen: 'TOKEN POOL LIQUIDITY (TVL): USDC (0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913) on Base reports live multi-pool DEX liquidity in USD from DexScreener/GeckoTerminal rather than chain-wide Ethereum TVL.',
      rejected: 'TVL AUDIT: Ethereum total value locked is $60,000,000,000 USD.'
    }
  ]
};

async function main() {
  const { account, address } = loadOrCreateWallet();
  console.log(`Submitting Track 3 Domination EvalPool pairs for ${address}...\n`);
  const results = [];
  for (const [intentId, rows] of Object.entries(DOMINATION_DATASETS)) {
    const ndjson = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
    const bodyBuffer = Buffer.from(ndjson, 'utf8');
    const bodySha256 = crypto.createHash('sha256').update(bodyBuffer).digest('hex').toLowerCase();
    const nonce = crypto.randomBytes(16).toString('hex');
    const message = [
      'Telegraph eval-pool submission v1',
      `intent_id: ${intentId}`,
      `body_sha256: ${bodySha256}`,
      `nonce: ${nonce}`,
      `chain_id: ${CHAIN_ID}`
    ].join('\n');
    const signature = await account.signMessage({ message });
    const res = await fetch(`${NODE_URL}/api/evalpool/submissions?intent_id=${encodeURIComponent(intentId)}&submitter=${encodeURIComponent(address)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-ndjson',
        'X-Evalpool-Signature': signature,
        'X-Evalpool-Nonce': nonce
      },
      body: bodyBuffer,
      signal: AbortSignal.timeout(15000)
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    console.log(`- ${intentId}: HTTP ${res.status} -> accepted=${json.accepted ?? 0}, duplicate=${json.duplicate ?? 0}, rejected=${json.rejected ?? 0}`);
    results.push({ intentId, status: res.status, response: json });
  }
  const outPath = path.join(rootDir, 'evidence', 'track3-domination-evalpool-receipts.json');
  fs.writeFileSync(outPath, JSON.stringify({ submitter: address, timestamp: new Date().toISOString(), results }, null, 2));
  console.log(`\nSaved receipts to ${outPath}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
