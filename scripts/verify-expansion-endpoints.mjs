import http from 'node:http';
import { handleApiRequest } from '../src/handlers.mjs';
import { CATALOG_EXPANSION_ROUTES } from '../src/intelligence/catalog-expansion-intents.mjs';

const SMOKE_PARAMS = {
  GAS_PRICE_GENERAL: '?chain=ethereum',
  TVL_LOOKUP_GENERAL: '?chain=Ethereum',
  CRYPTO_YIELD_RATE_GENERAL: '?chain=ethereum&pool=ETH',
  ASSET_RESERVE_ATTESTATION_GENERAL: '?asset=USDC',
  ONCHAIN_METRIC_VERIFY_GENERAL: '?chain=ethereum&metric=transactions',
  CRYPTO_TRANSFER_VERIFY_GENERAL: '?tx_hash=0x976d78bb84e2f9ff131ae137646f3faa2640a81b7b77c7829feb222f1eb27f13&chain=sepolia',
  VALIDATOR_PERFORMANCE_VERIFY_GENERAL: '?validator=1',
  CROSS_CHAIN_STATE_VERIFY_GENERAL: '?bridge=stargate',
  MINING_HASHPRICE_VERIFY_GENERAL: '',
  DNS_RECORD_LOOKUP_GENERAL: '?domain=google.com&type=A',
  EMAIL_SECURITY_GENERAL: '?domain=google.com',
  THREAT_IP_REPUTATION_GENERAL: '?ip=8.8.8.8',
  URL_SAFE_GENERAL: '?url=https%3A%2F%2Funiswap.org',
  MALWARE_DETECTION_HASH_GENERAL: '?hash=d41d8cd98f00b204e9800998ecf8427e',
  VULNERABILITY_TRIAGE_GENERAL: '?cve_id=CVE-2024-3094',
  API_HEALTH_CHECK_GENERAL: '?url=https%3A%2F%2Fpraman-desk-live.vercel.app%2Fapi%2Fstatus',
  SERVER_UPTIME_MONITOR_GENERAL: '?host=praman-desk-live.vercel.app',
  WEATHER_FORECAST_GENERAL: '?location=London',
  WEATHER_FORECAST_VERIFY_GENERAL: '?location=London&temperature=12',
  AIR_QUALITY_INDEX_GENERAL: '?location=London',
  MACRO_ECONOMIC_INDICATOR_GENERAL: '?country=US&indicator=NY.GDP.MKTP.CD',
  FINANCIAL_DATA_GENERAL: '?ticker=AAPL',
  LOAN_INTEREST_RATE_QUOTE_GENERAL: '',
  ACADEMIC_SEARCH_GENERAL: '?query=bitcoin%20consensus',
  FACT_CHECK_GENERAL: '?query=Earth%20orbits%20the%20Sun',
  NEWS_SEARCH_GENERAL: '?query=ethereum',
  NEWS_HEADLINES_GENERAL: '?region=US',
  ENTITY_EXTRACTION_GENERAL: '?text=Contact%20Siemens%20AG%20at%20ops%40siemens.com',
  KEYWORD_EXTRACTION_GENERAL: '?text=invoice%20reconciliation%20ledger%20matching'
};

async function main() {
  const server = http.createServer((req, res) => handleApiRequest(req, res));
  const port = 3498;
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  console.log(`Catalog expansion smoke server on :${port}\n`);

  let passed = 0;
  let failed = 0;

  for (const [path, intent] of Object.entries(CATALOG_EXPANSION_ROUTES)) {
    const qs = SMOKE_PARAMS[intent] ?? '';
    const fullPath = `${path}${qs}`;
    try {
      const res = await fetch(`http://127.0.0.1:${port}${fullPath}`, { signal: AbortSignal.timeout(12000) });
      const json = await res.json().catch(() => ({}));
      const summary = String(json.summary || json.answer || json.explanation || '');
      const intentOk = json.intent === intent;
      const hasSummary = summary.length > 3;
      const confidenceOk = json.ok === false ? json.confidence === 0 : json.confidence > 0;
      if (res.status === 200 && intentOk && hasSummary && confidenceOk) {
        console.log(`✅ ${intent}`);
        passed++;
      } else {
        console.log(`❌ ${intent}`, { status: res.status, intentOk, hasSummary, confidenceOk, ok: json.ok });
        failed++;
      }
    } catch (err) {
      console.log(`❌ ${intent}`, err.message);
      failed++;
    }
  }

  server.close();
  console.log(`\nCatalog expansion: ${passed} passed, ${failed} failed, ${Object.keys(CATALOG_EXPANSION_ROUTES).length} total`);
  process.exit(failed ? 1 : 0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});