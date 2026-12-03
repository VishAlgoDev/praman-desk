import { readFileSync } from 'node:fs';
/**
 * Update active Sepolia miner registration (Diamond reg #6135) with pinned miner.yaml from GitHub.
 * Uses production DIAMOND_PORT — NOT legacy 0x3624... contract.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, parseAbi } from 'viem';
import { sepolia } from 'viem/chains';
import { loadOrCreateWallet } from './init-wallet.mjs';
import { DIAMOND_PORT } from '../src/handlers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const evidenceDir = path.join(rootDir, 'evidence');

const RPC = process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';
const COMMIT_HASH = process.env.MINER_YAML_COMMIT || 'HEAD';
const PINNED_URL = `https://raw.githubusercontent.com/VishAlgoDev/praman-desk/${COMMIT_HASH}/miner.yaml`;
const PREVIOUS_REGISTRATION_ID = BigInt(process.env.MINER_REGISTRATION_ID || JSON.parse(fs.readFileSync(path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'evidence', 'miner-registration-live.json'), 'utf8')).registrationId);
const DRY_RUN = process.argv.includes('--dry-run');

const MACHINA = '0xd68305cA83C7AF42A4F720144E7416fB53F8AaF4';
const TEST_USDC = '0xcc194e1a843B658526D0D5C431f670028582Ae17';

const SUPPORTED_INTENTS_FALLBACK = [
  'PURCHASE_ORDER_VERIFY_GENERAL',
  'INVOICE_LEDGER_RECONCILE_GENERAL',
  'VENDOR_VERIFY_GENERAL',
  'DOCUMENT_AUTHENTICITY_GENERAL',
  'CORPORATE_REGISTRY_LOOKUP_GENERAL',
  'SANCTIONS_SCREENING_MATCH_GENERAL',
  'REGULATORY_FILING_MONITOR_GENERAL',
  'CONTRACT_OBLIGATION_AUDIT_GENERAL',
  'GRID_POWER_PRICE_GENERAL',
  'WEB_SEARCH_GENERAL',
  'ONCHAIN_TX_LOOKUP_GENERAL',
  'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL',
  'WALLET_BALANCE_CHECK_GENERAL',
  'RESEARCH_QUERY_GENERAL',
  'LIQUIDITY_DEPTH_VERIFY_GENERAL',
  'B2B_IDENTITY_ENRICHMENT_GENERAL',
  'FRAUD_RISK_GENERAL',
  'PAYMENT_METHOD_VERIFY_GENERAL',
  'URL_SCAN_VERDICT',
  'THREAT_INTELLIGENCE_INDICATOR',
  'TRANSACTION_RISK_GENERAL',
  'SSL_VERIFICATION_CERT',
  'CVE_LOOKUP_CVSS',
  'SHIPMENT_DELAY_RISK_GENERAL',
  'IP_GEOLOCATION_GENERAL',
  'TOKEN_HOLDER_COUNT_GENERAL',
  'WASH_TRADING_DETECTION_GENERAL',
  'TELEGRAPH_KNOWLEDGE_GENERAL',
  'CRYPTO_PRICE_USD',
  'CURRENCY_EXCHANGE_CONVERT',
  'FX_NOW_CAD',
  'FX_NOW_EUR',
  'FX_NOW_SEK',
  'STOCK_PRICE_US_EQUITY',
  'WEATHER_CHECK_TEMPERATURE',
  'GAS_PRICE_GENERAL',
  'TVL_LOOKUP_GENERAL',
  'CRYPTO_YIELD_RATE_GENERAL',
  'ASSET_RESERVE_ATTESTATION_GENERAL',
  'ONCHAIN_METRIC_VERIFY_GENERAL',
  'CRYPTO_TRANSFER_VERIFY_GENERAL',
  'VALIDATOR_PERFORMANCE_VERIFY_GENERAL',
  'CROSS_CHAIN_STATE_VERIFY_GENERAL',
  'MINING_HASHPRICE_VERIFY_GENERAL',
  'DNS_RECORD_LOOKUP_GENERAL',
  'EMAIL_SECURITY_GENERAL',
  'THREAT_IP_REPUTATION_GENERAL',
  'URL_SAFE_GENERAL',
  'MALWARE_DETECTION_HASH',
  'VULNERABILITY_TRIAGE_GENERAL',
  'API_HEALTH_CHECK_GENERAL',
  'SERVER_UPTIME_MONITOR_GENERAL',
  'WEATHER_FORECAST_GENERAL',
  'WEATHER_FORECAST_VERIFY_GENERAL',
  'AIR_QUALITY_INDEX_GENERAL',
  'MACRO_ECONOMIC_INDICATOR_GENERAL',
  'FINANCIAL_DATA_GENERAL',
  'LOAN_INTEREST_RATE_QUOTE_GENERAL',
  'ACADEMIC_SEARCH_GENERAL',
  'FACT_CHECK_GENERAL',
  'NEWS_SEARCH_GENERAL',
  'NEWS_HEADLINES_GENERAL',
  'ENTITY_EXTRACTION_GENERAL',
  'KEYWORD_EXTRACTION_GENERAL',
  'STORM_ALERT_GENERAL',
  'SLA_COMPLIANCE_GENERAL',
  'SMART_CONTRACT_AUDIT_GENERAL',
  'SECURITY_REVIEW_GENERAL',
  'FRAUD_DETECTION_GENERAL',
  'TRAVEL_DISRUPTION_GENERAL',
  'PORT_SCAN_AUDIT_GENERAL',
  'CODE_REVIEW_GENERAL',
  'CODE_PATCH_VERIFY_GENERAL',
  'REGRESSION_VERIFY_GENERAL',
  'CONTENT_EXTRACTION_GENERAL',
  'CONTENT_MODERATION_GENERAL',
  'CONTENT_VERIFICATION_GENERAL',
  'LLM_OUTPUT_EVALUATION_GENERAL',
  'SENTIMENT_ANALYSIS_GENERAL',
  'TEXT_CLASSIFICATION_GENERAL',
  'LANGUAGE_TRANSLATION_GENERAL',
  'RESEARCH_SYNTHESIS_GENERAL',
  'RETURN_POLICY_VERIFY_GENERAL',
  'DELIVERY_WINDOW_VERIFY_GENERAL',
  'SHIP_RATE_ETA_GENERAL',
  'COMMERCE_PURCHASE_VERIFY_GENERAL',
  'OPTIMAL_EXECUTION_ROUTE_GENERAL',
  'EVENT_OUTCOME_RESOLUTION_GENERAL'
  // MINING_INTELLIGENCE_GENERAL & MULTI_MINER_DISCREPANCY_ARBITRATION: HTTP/miner.yaml only
];
// Bonded intent list = miner.yaml semantics.supported_intents (keeps on-chain bond in sync with the pinned YAML).
const SUPPORTED_INTENTS = (() => {
  try {
    const t = readFileSync(new URL('../miner.yaml', import.meta.url), 'utf8').split(/\r?\n/);
    const k = t.findIndex(l => /^  supported_intents:/.test(l));
    const out = [];
    for (let n = k + 1; k >= 0 && n < t.length; n++) {
      const m = t[n].match(/^    -\s+([A-Z0-9_]+)\s*$/);
      if (m) out.push(m[1]); else if (t[n].trim()) break;
    }
    const notInRegistry = new Set(['MINING_INTELLIGENCE_GENERAL', 'MULTI_MINER_DISCREPANCY_ARBITRATION']);
    return out.length ? [...new Set(out)].filter(x => !notInRegistry.has(x)) : SUPPORTED_INTENTS_FALLBACK;
  } catch { return SUPPORTED_INTENTS_FALLBACK; }
})();

const erc20Abi = parseAbi([
  'function balanceOf(address account) external view returns (uint256)',
  'function allowance(address owner, address spender) external view returns (uint256)',
  'function approve(address spender, uint256 amount) external returns (bool)'
]);

const diamondAbi = parseAbi([
  'function quoteMinerBond(uint256 intentCount) external view returns (uint256 usd, uint256 machina)',
  'function updateMiner(uint256 oldRegistrationId, string yamlUrl, bytes32 yamlHash, address feeAddress, uint256 minPriceUsdc, string[] supportedIntents) external returns (uint256 registrationId)',
  'event MinerRegistered(uint256 indexed registrationId, address indexed miner, string yamlUrl, bytes32 yamlHash, address feeAddress, uint256 minPriceUsdc, string[] supportedIntents)'
]);

const client = createPublicClient({ chain: sepolia, transport: http(RPC) });
const { account, address } = loadOrCreateWallet();
const walletClient = createWalletClient({ account, chain: sepolia, transport: http(RPC) });

async function main() {
  console.log('=== LIVE DIAMOND MINER YAML UPDATE ===');
  console.log('Diamond:', DIAMOND_PORT);
  console.log('Wallet:', address);
  console.log('Previous registration:', PREVIOUS_REGISTRATION_ID.toString());
  console.log('YAML URL:', PINNED_URL);
  console.log('Intents:', SUPPORTED_INTENTS.length);

  const yamlRes = await fetch(PINNED_URL);
  if (!yamlRes.ok) throw new Error(`Failed to fetch yaml: ${yamlRes.status}`);
  const yamlText = await yamlRes.text();
  const yamlHash = `0x${crypto.createHash('sha256').update(Buffer.from(yamlText)).digest('hex')}`;
  console.log('YAML SHA-256:', yamlHash);

  const bondQuote = await client.readContract({
    address: DIAMOND_PORT,
    abi: diamondAbi,
    functionName: 'quoteMinerBond',
    args: [BigInt(SUPPORTED_INTENTS.length)]
  });
  console.log(`Bond quote (${SUPPORTED_INTENTS.length} bonded intents) usd/machina:`, bondQuote);

  const neededAllowance = 1000000000000000000n;
  const currentAllowance = await client.readContract({
    address: MACHINA,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [address, DIAMOND_PORT]
  });
  if (!DRY_RUN && currentAllowance < neededAllowance) {
    console.log('Approving MACHINA for Diamond...');
    const approveTx = await walletClient.writeContract({
      address: MACHINA,
      abi: erc20Abi,
      functionName: 'approve',
      args: [DIAMOND_PORT, neededAllowance]
    });
    await client.waitForTransactionReceipt({ hash: approveTx });
  }

  const neededUsdcAllowance = 80000000n; // 80.00 test-USDC allowance for 60+ bonded intents
  const currentUsdcAllowance = await client.readContract({
    address: TEST_USDC,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [address, DIAMOND_PORT]
  });
  console.log('Current USDC / MACHINA allowance:', currentUsdcAllowance.toString(), currentAllowance.toString());
  if (!DRY_RUN && currentUsdcAllowance < neededUsdcAllowance) {
    console.log('Approving TEST_USDC for Diamond...');
    const approveUsdcTx = await walletClient.writeContract({
      address: TEST_USDC,
      abi: erc20Abi,
      functionName: 'approve',
      args: [DIAMOND_PORT, neededUsdcAllowance]
    });
    await client.waitForTransactionReceipt({ hash: approveUsdcTx });
  }

  if (process.argv.includes('--probe-intents')) {
    // Find which YAML intents the on-chain registry accepts (it reverts with "unsupported intent").
    const base = SUPPORTED_INTENTS_FALLBACK.filter(x => SUPPORTED_INTENTS.includes(x));
    for (const cand of SUPPORTED_INTENTS.filter(x => !base.includes(x))) {
      try {
        await client.simulateContract({ account: address, address: DIAMOND_PORT, abi: diamondAbi, functionName: 'updateMiner', args: [PREVIOUS_REGISTRATION_ID, PINNED_URL, yamlHash, address, 10000n, [...base, cand]] });
        console.log('ACCEPTED', cand);
      } catch (e) { console.log('REJECTED', cand, (e.shortMessage || e.message).split('\n').slice(-1)[0]); }
    }
    return;
  }

  let simulatedNewRegId = null;
  try {
    const sim = await client.simulateContract({
      account: address,
      address: DIAMOND_PORT,
      abi: diamondAbi,
      functionName: 'updateMiner',
      args: [
        PREVIOUS_REGISTRATION_ID,
        PINNED_URL,
        yamlHash,
        address,
        10000n,
        SUPPORTED_INTENTS
      ]
    });
    simulatedNewRegId = sim.result.toString();
    console.log('Simulation OK — projected new registrationId:', simulatedNewRegId);
  } catch (simErr) {
    if (DRY_RUN) {
      console.warn('Dry-run simulation note:', simErr.shortMessage || simErr.message);
      return;
    }
    throw simErr;
  }

  if (DRY_RUN) {
    console.log('--dry-run: stopping before broadcast');
    return;
  }

  const updateTx = await walletClient.writeContract({
    address: DIAMOND_PORT,
    abi: diamondAbi,
    functionName: 'updateMiner',
    args: [
      PREVIOUS_REGISTRATION_ID,
      PINNED_URL,
      yamlHash,
      address,
      10000n,
      SUPPORTED_INTENTS
    ]
  });
  console.log('Broadcast tx:', updateTx);
  const receipt = await client.waitForTransactionReceipt({ hash: updateTx });
  console.log('Confirmed block', receipt.blockNumber, 'status', receipt.status);

  let newRegId = null;
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== DIAMOND_PORT.toLowerCase()) continue;
    try {
      const decoded = client.decodeEventLog({
        abi: diamondAbi,
        data: log.data,
        topics: log.topics
      });
      if (decoded.eventName === 'MinerRegistered') {
        newRegId = decoded.args.registrationId.toString();
        break;
      }
    } catch {
      // continue
    }
  }

  const evidence = {
    previousRegistrationId: PREVIOUS_REGISTRATION_ID.toString(),
    registrationId: newRegId || simulatedNewRegId,
    txHash: updateTx,
    blockNumber: Number(receipt.blockNumber),
    diamond: DIAMOND_PORT,
    miner: address,
    yamlUrl: PINNED_URL,
    yamlHash,
    supportedIntents: SUPPORTED_INTENTS,
    updatedAt: new Date().toISOString()
  };
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.writeFileSync(path.join(evidenceDir, 'miner-registration-live.json'), JSON.stringify(evidence, null, 2));
  console.log('Saved evidence/miner-registration-live.json');
  console.log('New registration ID:', newRegId || '(decode from receipt)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});