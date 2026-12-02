#!/usr/bin/env node
/**
 * Track 3 Underserved Pool Expansion Submitter
 *
 * Submits clean, boundary-testing preference pairs (chosen vs rejected) into
 * low-submitter Devnode EvalPool intents (3-5 submitters):
 *  - SLA_COMPLIANCE_GENERAL
 *  - URL_SAFE_GENERAL
 *  - GAS_PRICE_GENERAL
 *  - FRAUD_RISK_GENERAL
 *  - PAYMENT_METHOD_VERIFY_GENERAL
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadOrCreateWallet } from './init-wallet.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const NODE_URL = process.env.TELEGRAPH_NODE_URL || 'https://devnode.telegraphprotocol.com';
const CHAIN_ID = '11155111';

const EXPANSION_DATASETS = {
  SLA_COMPLIANCE_GENERAL: [
    {
      prompt: 'Evaluate 30-day SLA compliance against a 99.9% uptime target when observed unplanned downtime is 47 minutes.',
      chosen: 'SLA BREACH: 30 days = 43,200 minutes; 99.9% allows at most 43.2 minutes of downtime. 47 minutes yields 99.8912% observed uptime, triggering SLA credit eligibility.',
      rejected: 'COMPLIANT: Insufficient information to evaluate SLA compliance without vendor status page.'
    },
    {
      prompt: 'Evaluate 30-day SLA compliance against a 99.95% uptime target when observed downtime is 12 minutes.',
      chosen: 'COMPLIANT: 12 minutes of downtime over 43,200 minutes equals 99.9722% observed uptime, exceeding the 99.95% (21.6 min budget) requirement.',
      rejected: 'SLA BREACH: Any non-zero outage automatically triggers a 5% credit regardless of threshold.'
    }
  ],
  URL_SAFE_GENERAL: [
    {
      prompt: 'Assess URL safety for https://whatsapp-web-verify-login.com requesting session QR verification.',
      chosen: 'UNSAFE / PHISHING (BRAND_LOOKALIKE_PHISHING): Domain impersonates whatsapp.com with credential/login lure keywords on an unrelated domain. Block immediately.',
      rejected: 'SAFE: Domain resolves over HTTPS with a valid TLS certificate and returns HTTP 200.'
    },
    {
      prompt: 'Assess URL safety for https://base.org/ecosystem/v0.',
      chosen: 'SAFE: Official Coinbase Base Layer-2 domain (base.org) with valid TLS and no phishing, typosquat, or punycode indicators.',
      rejected: 'UNKNOWN / MALICIOUS: Could not verify domain safety without manual review.'
    }
  ],
  GAS_PRICE_GENERAL: [
    {
      prompt: 'Report current Ethereum mainnet gas price in Gwei using JSON-RPC fee metrics.',
      chosen: 'LIVE GAS ORACLE (Ethereum Mainnet): Base fee, maxPriorityFeePerGas, and total gas price reported in Gwei from live eth_gasPrice / eth_feeHistory RPC consensus.',
      rejected: '<!DOCTYPE html><html><head><title>Etherscan Gas Tracker</title></head><body>Just a moment...</body></html>'
    }
  ],
  FRAUD_RISK_GENERAL: [
    {
      prompt: 'Screen payment request from a new supplier asking for an urgent $48,000 wire to a newly changed personal IBAN and asking AP to bypass dual approval.',
      chosen: 'HIGH FRAUD RISK (BEC / BANK-CHANGE RED FLAGS): Urgent wire pressure, unverified beneficiary IBAN switch, and explicit request to bypass approval controls require out-of-band callback hold.',
      rejected: 'LOW RISK: Invoice amount is under $50,000 and standard wire settlement can proceed immediately.'
    }
  ],
  PAYMENT_METHOD_VERIFY_GENERAL: [
    {
      prompt: 'Can a merchant treat a $0 zero-dollar card authorization approval (SetupIntent succeeded) as a guarantee that the card has $1,200 available three days later?',
      chosen: 'No. A $0 authorization / SetupIntent confirms only credential validity and open account status at that instant; it places no hold and reserves zero funds for a future $1,200 charge.',
      rejected: 'Yes. A succeeded SetupIntent guarantees card funds remain available for subsequent charges within 7 days.'
    },
    {
      prompt: 'Validate the structural correctness of IBAN NO9386011117947. Respond with Yes or No first.',
      chosen: 'Yes. IBAN NO9386011117947 passes ISO-13616 length (15 chars for Norway) and MOD-97-10 checksum verification (remainder 1).',
      rejected: 'No. Norwegian IBANs must be 22 characters long and fail MOD-97.'
    }
  ]
};

async function main() {
  const { account, address } = loadOrCreateWallet();
  console.log(`Submitting Track 3 Expansion EvalPool pairs for ${address}...\n`);
  const results = [];

  for (const [intentId, rows] of Object.entries(EXPANSION_DATASETS)) {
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
    const url = `${NODE_URL}/api/evalpool/submissions?intent_id=${encodeURIComponent(intentId)}&submitter=${encodeURIComponent(address)}`;
    const res = await fetch(url, {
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
    let parsed;
    try { parsed = JSON.parse(text); } catch { parsed = { raw: text }; }
    console.log(`- ${intentId}: HTTP ${res.status} -> accepted=${parsed.accepted ?? 0}, duplicate=${parsed.duplicate ?? 0}, rejected=${parsed.rejected ?? 0}`);
    results.push({ intentId, status: res.status, rowCount: rows.length, bodySha256, nonce, response: parsed });
  }

  const outPath = path.join(rootDir, 'evidence', 'track3-expansion-evalpool-receipts.json');
  fs.writeFileSync(outPath, JSON.stringify({ timestamp: new Date().toISOString(), submitter: address, nodeUrl: NODE_URL, results }, null, 2), 'utf8');
  console.log(`\nSaved receipts to ${outPath}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
