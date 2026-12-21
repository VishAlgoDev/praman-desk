#!/usr/bin/env node
// Real-world probe: every intent a manifest claims is asked a realistic prose
// question and must come back with the expected substance, not just HTTP 200.
//   node scripts/probe-manifests.mjs            -> probes the deployed base_url
//   node scripts/probe-manifests.mjs --local    -> probes this working tree
import http from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseYaml } from './lib/yaml-subset.mjs';

const LOCAL = process.argv.includes('--local');
const PORT = 3499;

// The query is what a grader would actually send: prose with the figures inline.
const CASES = {
  PURCHASE_ORDER_VERIFY_GENERAL: {
    q: 'PO-4471 from Schaeffler AG lists 200 units at 12.50 each, subtotal 2500.00, tax 200.00, shipping 50.00, grand total 2750.00. Is the purchase order arithmetic correct?',
    expect: [/verified/i, /2,?750|2500/]
  },
  INVOICE_LEDGER_RECONCILE_GENERAL: {
    q: 'Invoice INV-8821 from Siemens AG bills 2400.00 EUR against PO-4471 for 200 units at 12.00; the ledger shows 2400.00 paid on 2026-12-01. Does the invoice reconcile with the PO and ledger?',
    expect: [/reconcil|discrepan/i]
  },
  CONTRACT_OBLIGATION_AUDIT_GENERAL: {
    q: 'The MSA with Nordwind Logistics requires delivery within 30 days and 99.5% uptime, but the supplier reported 12 days late delivery in November. Is the contract obligation met?',
    expect: [/obligation/i, /unclear|breach|met|not met/i],
    allowAbstain: true // the clause and the reported performance do not settle the verdict on their own
  },
  DOCUMENT_AUTHENTICITY_GENERAL: {
    q: 'Verify whether this commercial invoice document with PO reference PO-4471 and vendor Schaeffler AG is authentic.',
    expect: [/authentic|inconclusive/i],
    allowAbstain: true // no digest or signature is supplied, so abstaining is correct
  },
  SLA_COMPLIANCE_GENERAL: {
    q: 'SLA promises 4 business hours response; we responded after 6 business hours. Are we compliant?',
    expect: [/BREACH/i, /360|6\.00h|variance/i]
  },
  DELIVERY_WINDOW_VERIFY_GENERAL: {
    q: 'Order 123 shipped via FedEx scheduled for 2026-12-22 between 9am and 12pm; delivered 2026-12-22 10:30am. Did it arrive inside the window?',
    expect: [/inside the window|within (?:the )?window/i, /9:00\s*AM|10:30\s*AM/i]
  },
  SHIP_RATE_ETA_GENERAL: {
    q: 'Ship a 12 kg parcel from Rotterdam to Singapore by air freight. What is the rate and ETA?',
    expect: [/€|\$|USD|EUR/, /day|eta|transit|delivery/i]
  },
  RETURN_POLICY_VERIFY_GENERAL: {
    q: 'Bought a laptop on 2026-12-01 from Purism with a 30 day return policy; I want to return it on 2026-12-20. Am I eligible?',
    expect: [/within .*30-day return window|eligible/i, /19 days/i]
  },
  SANCTIONS_SCREENING_MATCH_GENERAL: {
    q: 'Screen Schaeffler AG against the OFAC SDN, EU consolidated and UN Security Council sanctions lists.',
    expect: [/no match|match/i]
  },
  VENDOR_VERIFY_GENERAL: {
    q: 'Verify the vendor Siemens AG is a legitimate registered supplier in Germany with an active LEI.',
    expect: [/approved|verified|reject/i]
  },
  CORPORATE_REGISTRY_LOOKUP_GENERAL: {
    q: 'Is Siemens AG an active company in Germany?',
    expect: [/active/i, /Siemens/i]
  },
  B2B_IDENTITY_ENRICHMENT_GENERAL: {
    q: 'Enrich the B2B identity of Schaeffler AG: legal name, LEI, jurisdiction, and status.',
    expect: [/LEI/i, /Schaeffler/i]
  },
  WAREHOUSE_INVENTORY: {
    q: 'Rotterdam holds 480 pallets of SKU-9912 against weekly demand of 60. How many weeks of cover remain?',
    params: { records: JSON.stringify([{ sku: 'SKU-9912', location: 'Rotterdam', on_hand: 480, weekly_demand: 60 }]), horizon_weeks: '4' },
    expect: [/week|cover/i]
  },
  SKU_IN_STOCK: {
    q: 'Is SKU-9912 in stock at the Rotterdam warehouse?',
    params: { records: JSON.stringify([{ sku: 'SKU-9912', location: 'Rotterdam', on_hand: 480 }]) },
    expect: [/in stock/i]
  },
  REGULATORY_FILING_MONITOR_GENERAL: {
    q: 'Monitor recent Federal Register documents mentioning Siemens AG in the last 30 days.',
    expect: [/federal register|filing/i]
  },
  CVE_LOOKUP_CVSS: {
    q: 'What is the CVSS severity of CVE-2024-3094?',
    expect: [/critical/i, /10\.0/]
  },
  URL_SCAN_VERDICT: {
    q: 'Is https://suspicious-payment-portal.example.com safe to visit?',
    expect: [/safe|malicious|phish/i]
  },
  SSL_VERIFICATION_CERT: {
    q: 'Verify the TLS certificate for github.com is valid and not expiring soon.',
    expect: [/valid/i, /github\.com/i]
  },
  THREAT_INTELLIGENCE_INDICATOR: {
    q: 'Check whether 185.220.101.45 is a known malicious threat indicator.',
    expect: [/185\.220\.101\.45/, /flag|malicious|clean|no threat/i]
  },
  WASH_TRADING_DETECTION_GENERAL: {
    q: 'Wallet 0x28C6c06298d514Db089934071355E5743bf21d60 shows repeated round-trip trades of the same token within minutes. Is this wash trading?',
    expect: [/organic|wash/i]
  },
  LIQUIDITY_DEPTH_VERIFY_GENERAL: {
    q: 'A synthetic DEL/USDC book at 10:00 UTC contains asks of 10 DEL at 100 and 5 DEL at 110 USDC, then the feed ends. Estimate execution cost for buying 12 DEL.',
    expect: [/1,220/, /101\.66/]
  },
  TRANSACTION_RISK_GENERAL: {
    q: 'Transfer 5000 USD to a new beneficiary from a new device abroad. What is the transaction risk?',
    expect: [/risk/i, /low|medium|high|score/i]
  },
  PAYMENT_METHOD_VERIFY_GENERAL: {
    q: 'Verify card 4242424242424242 exp 12/28 for a 250 USD charge.',
    expect: [/visa|confirmed|valid|luhn/i]
  }
};

// An answer that names its missing input has not answered the question.
const ABSTENTION = /no (?:threat )?indicator provided|no transaction (?:hash|details)|no hostname provided|no host provided|not provided|unverified|unavailable|insufficient evidence/i;

const manifests = readdirSync('manifests')
  .filter((f) => f.endsWith('.yaml'))
  .sort()
  .map((f) => ({ file: f, doc: parseYaml(readFileSync(join('manifests', f), 'utf8')) }));

let base = manifests[0]?.doc?.base_url;
let server = null;
if (LOCAL) {
  const { handleApiRequest } = await import('../src/handlers.mjs');
  server = http.createServer((req, res) => handleApiRequest(req, res));
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  base = `http://127.0.0.1:${PORT}`;
}

const rows = [];
let missing = 0;
for (const { file, doc } of manifests) {
  for (const ep of doc.endpoints || []) {
    for (const intent of ep.intents || []) {
      const spec = CASES[intent];
      if (!spec) { missing += 1; rows.push({ ok: false, file, intent, detail: 'no probe case defined' }); continue; }
      const qs = new URLSearchParams({ question: spec.q, ...(spec.params || {}) });
      const url = `${base}${ep.path}?${qs}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(25000) });
        const body = await res.json().catch(() => null);
        // Judge the answer a caller reads, not the JSON keys: "certificate_valid: false"
        // must not satisfy an expectation looking for "valid".
        const text = `${body?.summary || ''} ${body?.answer || ''}`.replace(/\s+/g, ' ').trim();
        const abstained = ABSTENTION.test(text);
        const failed = spec.expect.filter((re) => !re.test(text));
        const reasons = [];
        if (abstained && !spec.allowAbstain) reasons.push('abstained');
        if (failed.length) reasons.push(`missing ${failed.join(' ')}`);
        rows.push({
          ok: res.status === 200 && reasons.length === 0,
          file,
          intent,
          detail: `${res.status} ${String(body?.verdict ?? body?.status ?? '').slice(0, 22)} ${reasons.length ? reasons.join('; ') : 'ok'} :: ${text.slice(0, 84)}`
        });
      } catch (e) {
        rows.push({ ok: false, file, intent, detail: e.message });
      }
    }
  }
}

for (const r of rows) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.file.replace('praman-', '').replace('.yaml', '').padEnd(16)} ${r.intent.padEnd(36)} ${r.detail}`);
const failed = rows.filter((r) => !r.ok).length;
console.log(`\n${rows.length - failed}/${rows.length} intents answered accurately${LOCAL ? ' (local working tree)' : ` (live ${base})`}`);
if (server) server.close();
process.exit(failed === 0 ? 0 : 1);
