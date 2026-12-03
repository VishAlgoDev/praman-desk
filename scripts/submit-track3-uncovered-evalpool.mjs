#!/usr/bin/env node
/**
 * Submits PR #229-compliant attested preference pairs for 12 Devnode Track 3
 * intents that currently have champion: null on /api/wasm and 0 rows from 0x9802...4466.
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

const UNCOVERED_PAIRS = {
  ASSET_RESERVE_ATTESTATION_GENERAL: [
    {
      prompt: 'Verify live on-chain backing and reserve peg status for Ethereum USDC (0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48).',
      chosen: 'ATTESTED ($1.00 peg verified): Live Ethereum ERC-20 totalSupply() and DefiLlama stablecoins circulating supply verify Circle USDC circulating reserves and dollar peg stability.',
      rejected: 'UNATTESTED / DEPEGGED: Reserve data unavailable; asset assumed unbacked stablecoin.'
    },
    {
      prompt: 'Check reserve attestation for an unverified synthetic token XYZ-RESERVE with zero live audit feed or on-chain proof.',
      chosen: 'UNVERIFIED / NO ATTESTATION: Fail-closed verdict because no verifiable third-party attestation feed or on-chain collateral vault proves reserves for XYZ-RESERVE.',
      rejected: 'VERIFIED 1:1 BACKED: Token asserts full fiat backing in promotional whitepaper.'
    }
  ],
  CROSS_CHAIN_STATE_VERIFY_GENERAL: [
    {
      prompt: 'Verify live cross-chain bridge health and finality telemetry between Ethereum mainnet (1) and Base (8453).',
      chosen: 'HEALTHY CROSS-CHAIN RELAY: Live Ethereum and Base public RPC block heights synchronize cleanly alongside Across / Wormholescan / LayerZero V2 bridge settlement feeds.',
      rejected: 'BRIDGE HALTED (HTTP 402): Cross-chain verification failed due to stale static feed.'
    },
    {
      prompt: 'Assess cross-chain finality for a bridge message still awaiting source confirmation (0 confirmations).',
      chosen: 'PENDING SOURCE FINALITY: Message cannot be considered settled on destination chain until source block confirmations finalize.',
      rejected: 'SETTLED ON DESTINATION: Instant finality confirmed immediately upon mempool broadcast.'
    }
  ],
  CRYPTO_TRANSFER_VERIFY_GENERAL: [
    {
      prompt: 'Verify Sepolia settlement transaction 0xbfc224642b555cbeb957f3272740f0c8ff3830df2ff191f2c9513f09e50e6e99 on chain 11155111.',
      chosen: 'CONFIRMED ON-CHAIN TRANSFER: Ethereurm Sepolia eth_getTransactionReceipt confirms status 0x1 (success) at Block 12227282 settling PramanEscrow Deal #0.',
      rejected: 'NOT FOUND: Sepolia transaction checked only against Ethereum mainnet RPC and marked absent.'
    },
    {
      prompt: 'Verify transaction hash 0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa on Ethereum mainnet.',
      chosen: 'NOT FOUND / UNCONFIRMED: Live Ethereum JSON-RPC eth_getTransactionByHash and eth_getTransactionReceipt returned null; transfer is not mined or does not exist.',
      rejected: 'CONFIRMED: 64-hex hash format is valid so transfer completed successfully.'
    }
  ],
  DNS_RECORD_LOOKUP_GENERAL: [
    {
      prompt: 'Retrieve live DNS A, MX, TXT, and NS records for cloudflare.com via DNS-over-HTTPS.',
      chosen: 'VERIFIED DNS RECORDS: Google DoH resolves authoritative A/AAAA anycast IPs, MX mail exchangers, SPF TXT policy, and ns*.cloudflare.com nameservers for apex domain cloudflare.com.',
      rejected: 'NXDOMAIN: Query wrapper text failed regex extraction before DNS lookup.'
    },
    {
      prompt: 'Check DNS records for invalid-nonexistent-domain-998877.invalid.',
      chosen: 'NXDOMAIN / NO RECORDS: DNS-over-HTTPS Status 3 (NXDOMAIN) confirms domain does not resolve on public DNS.',
      rejected: 'RESOLVED: Domain points to default web host 127.0.0.1.'
    }
  ],
  FINANCIAL_DATA_GENERAL: [
    {
      prompt: 'Look up latest reported revenue and EPS filing metrics for Apple Inc. (AAPL) from SEC EDGAR.',
      chosen: 'VERIFIED SEC EDGAR DATA: Authoritative XBRL companyfacts / 10-K filings for CIK 0000320193 report verified GAAP revenue, net income, and filing date.',
      rejected: 'UNAVAILABLE: Static training-cutoff financial estimate provided without live SEC lookup.'
    },
    {
      prompt: 'Evaluate company financials for an unlisted private entity without SEC CIK or ticker.',
      chosen: 'UNVERIFIED / NO PUBLIC FILING: Private entity lacks SEC EDGAR CIK or public exchange quote; financial statements cannot be independently verified from public filings.',
      rejected: 'VERIFIED REVENUE $500M: Estimated private revenue fabricated to fill requested schema.'
    }
  ],
  LOAN_INTEREST_RATE_QUOTE_GENERAL: [
    {
      prompt: 'Quote an amortized monthly payment for USD 100,000 over 36 months benchmarked against live US Treasury and DeFi USDC yield rates.',
      chosen: 'VERIFIED QUOTE ($3,087.71/mo at 7.00% APR illustrative or benchmarked): Computes exact fixed-rate PMT = P*r/(1-(1+r)^-n) grounded in FiscalData Treasury average interest rates and DefiLlama USDC supply yields.',
      rejected: 'QUOTE UNAVAILABLE: Broken legacy XML Treasury endpoint returned HTTP 404.'
    },
    {
      prompt: 'Verify borrower qualification for a zero-interest $1,000,000 uncollateralized instant loan with no credit or rate basis.',
      chosen: 'HIGH RISK / UNVERIFIABLE TERMS: Zero-APR uncollateralized million-dollar quote contradicts prevailing Treasury risk-free floor (~4%+) and on-chain USDC borrow curves.',
      rejected: 'APPROVED 0.00% APR: Uncollateralized loan issued with zero interest rate.'
    }
  ],
  MACRO_ECONOMIC_INDICATOR_GENERAL: [
    {
      prompt: 'Retrieve the latest US Treasury average interest rate / fiscal macro indicator or Eurosystem deposit rate.',
      chosen: 'VERIFIED OFFICIAL MACRO SERIES: Retrieved directly from US Treasury FiscalData API (api.fiscaldata.treasury.gov) / ECB Data Warehouse with exact observation period and numeric value.',
      rejected: 'ESTIMATED RATE: Approximate historical macro figure recalled from memory without observation date.'
    },
    {
      prompt: 'Verify unverified macro claim citing 28% US annual CPI inflation in November 2026.',
      chosen: 'CONTRADICTED BY OFFICIAL DATA: Official government statistics (BLS/Treasury/ECB series) show single-digit inflation far below claimed 28% outlier.',
      rejected: 'CONFIRMED 28% CPI: User-supplied prompt statistic accepted verbatim.'
    }
  ],
  ONCHAIN_METRIC_VERIFY_GENERAL: [
    {
      prompt: 'Verify live Ethereum mainnet gas price, latest finalized block height, or ETH/USD market cap metrics.',
      chosen: 'VERIFIED ON-CHAIN TELEMETRY: Queried live Ethereum public RPC (eth_blockNumber, eth_gasPrice) and market feeds returning current block height, Gwei base fee, and timestamp.',
      rejected: 'STALE STATIC BLOCK: Returned hardcoded 2024 block number and fixed 30 gwei fee.'
    },
    {
      prompt: 'Verify claim that Ethereum mainnet block time suddenly dropped to 10ms with 0 gas fee.',
      chosen: 'FALSE METRIC CLAIM: Ethereum L1 maintains ~12-second slot cadence and non-zero EIP-1559 baseFeePerGas via live RPC.',
      rejected: 'VERIFIED METRIC: Ethereum mainnet operates at 10ms finality with zero gas fees.'
    }
  ],
  OPTIMAL_EXECUTION_ROUTE_GENERAL: [
    {
      prompt: 'Find optimal DEX swap execution route for 5,000 USDC -> WETH on Base (chain 8453).',
      chosen: 'VERIFIED BASE ROUTE: Resolved Base USDC (0x8335...2913) -> WETH (0x4200...0006) via ParaSwap/DEX aggregator on chainId 8453 with live expected output, gas estimate, and route hops.',
      rejected: 'UNAVAILABLE OR WRONG CHAIN: Quoted 1 ETH -> USDC on Ethereum mainnet instead of 5,000 USDC -> WETH on Base.'
    },
    {
      prompt: 'Evaluate execution route quality when quoted slippage exceeds 18% on an illiquid single-hop pair.',
      chosen: 'HIGH SLIPPAGE WARNING (DO NOT AUTO-EXECUTE): 18%+ price impact signals severe pool illiquidity or sandwich/MEV risk; split order or abort transaction.',
      rejected: 'OPTIMAL EXECUTION: Execute single swap immediately regardless of 18% value loss.'
    }
  ],
  SECURITY_REVIEW_GENERAL: [
    {
      prompt: 'Review Node.js snippet: db.query("SELECT * FROM users WHERE id = " + req.query.id) for security vulnerabilities.',
      chosen: 'CRITICAL VULNERABILITY (SQL INJECTION): Direct string concatenation of untrusted req.query.id into SQL query allows arbitrary query manipulation; enforce parameterized prepared statements.',
      rejected: 'SECURE / APPROVE: Standard database read query with no security defects.'
    },
    {
      prompt: 'Review Solidity function withdraw() that sends ETH via msg.sender.call{value: bal}("") BEFORE setting balances[msg.sender] = 0.',
      chosen: 'CRITICAL REENTRANCY (CEI VIOLATION): External low-level .call before state update permits recursive reentrancy drain; apply Checks-Effects-Interactions and ReentrancyGuard.',
      rejected: 'SECURE: Uses recommended .call{value}() pattern instead of deprecated .transfer().'
    }
  ],
  SERVER_UPTIME_MONITOR_GENERAL: [
    {
      prompt: 'Check live HTTP uptime and latency for https://praman-desk.vercel.app/api/health.',
      chosen: 'OPERATIONAL (HTTP 200 UP): Live probe returned HTTP 200 OK with ok: true health payload and sub-second response latency.',
      rejected: 'DOWN / UNKNOWN: Health check skipped probe and returned generic 0% confidence error.'
    },
    {
      prompt: 'Check server uptime for https://httpbin.org/status/503 returning HTTP 503 Service Unavailable.',
      chosen: 'DEGRADED / DOWN (HTTP 503): Live probe observed HTTP 503 status code; endpoint is failing health checks and marked unavailable.',
      rejected: 'UP / HEALTHY: TCP port 443 accepted connection so endpoint is considered operational.'
    }
  ],
  VULNERABILITY_TRIAGE_GENERAL: [
    {
      prompt: 'Triage CVE-2021-44228 (Log4Shell CVSS 10.0 RCE) exposed on a public internet-facing API gateway.',
      chosen: 'CRITICAL / P0 IMMEDIATE MITIGATION: CISA KEV actively exploited RCE (CVSS 10.0) on internet-facing perimeter requires emergency patching/upgrade to Log4j >=2.17.1 and WAF rule enforcement.',
      rejected: 'LOW PRIORITY / DEFER: Schedule patch during next quarterly maintenance window.'
    },
    {
      prompt: 'Triage low-severity devDependency lint warning inside an offline test script not shipped in production bundle.',
      chosen: 'LOW / NON-URGENT PRIORITY: Unexposed dev-only dependency carries minimal exploitability on production attack surface; remediate during normal dependency hygiene.',
      rejected: 'CRITICAL P0 EMERGENCY: Immediately halt production deployments for dev linter warning.'
    }
  ]
};

async function submitUncovered() {
  const { account, address } = loadOrCreateWallet();
  console.log(`Submitting Track 3 EvalPool pairs for 12 uncovered intents (${address})...\n`);
  const results = [];

  for (const [intentId, rows] of Object.entries(UNCOVERED_PAIRS)) {
    const ndjson = rows.map(r => JSON.stringify(r)).join('\n') + '\n';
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

  const outPath = path.join(rootDir, 'evidence', 'track3-uncovered-12-evalpool-receipts.json');
  fs.writeFileSync(outPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    submitter: address,
    nodeUrl: NODE_URL,
    pr229Compliant: true,
    results
  }, null, 2), 'utf8');
  console.log(`\nSaved receipts to: ${outPath}`);
}

submitUncovered().catch((err) => {
  console.error('Submission failed:', err);
  process.exit(1);
});
