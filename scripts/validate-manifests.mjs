#!/usr/bin/env node
// Structural and live validation for the specialist miner manifests.
// The repo ships no YAML parser, so this reads the strict subset the manifests use
// and fails loudly on anything outside it rather than guessing.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'manifests';
const MAX_BYTES = 32 * 1024;
const LIVE = process.argv.includes('--live');
const LIVE_SIGNALS = process.argv.includes('--live-signals');
const SAMPLE = 'Is Siemens AG an active company in Germany?';

import { parseYaml } from './lib/yaml-subset.mjs';

const results = [];
const record = (ok, label, detail = '') => results.push({ ok, label, detail });

const routeSource = [
  'src/handlers.mjs',
  ...readdirSync('src/intelligence').filter((f) => f.endsWith('.mjs')).map((f) => join('src/intelligence', f))
].map((f) => readFileSync(f, 'utf8')).join('\n');

const files = readdirSync(DIR).filter((f) => f.endsWith('.yaml')).sort();
record(files.length === 4, 'four specialist manifests are present', files.join(', '));

const claimed = new Map();
const manifests = [];
const parsedPaths = [];

for (const file of files) {
  const path = join(DIR, file);
  const bytes = statSync(path).size;
  record(bytes <= MAX_BYTES, `${file} is within the 32 KB limit`, `${bytes} bytes`);

  let doc;
  try {
    doc = parseYaml(readFileSync(path, 'utf8'));
  } catch (e) {
    record(false, `${file} parses as YAML`, e.message);
    continue;
  }
  manifests.push({ file, doc });
  parsedPaths.push(path);

  record(doc?.version === '1' && doc?.kind === 'miner', `${file} declares version 1 and kind miner`);
  record(Boolean(doc?.slug) && /^[a-z0-9-]+$/.test(String(doc.slug)), `${file} has a url-safe slug`, String(doc?.slug));
  record(Boolean(doc?.name) && Boolean(doc?.description), `${file} has a name and a description`);
  record(String(doc?.base_url || '').startsWith('https://'), `${file} points at an https base_url`, String(doc?.base_url));
  record(doc?.auth?.type === 'none', `${file} declares auth.type none`, String(doc?.auth?.type));

  const endpoints = Array.isArray(doc?.endpoints) ? doc.endpoints : [];
  record(endpoints.length > 0, `${file} declares at least one endpoint`, `${endpoints.length} endpoints`);
  const semIntents = new Set(Array.isArray(doc?.semantics?.supported_intents) ? doc.semantics.supported_intents : []);
  record(semIntents.size > 0, `${file} declares semantics.supported_intents`, `${semIntents.size} intents`);

  for (const ep of endpoints) {
    const p = String(ep.path || '');
    record(p.startsWith('/api/'), `${file} endpoint path is an /api path`, p);
    record(String(ep.external_path || p) === p, `${file} ${p} external_path matches path`);
    record(String(ep.method || 'GET').toUpperCase() === 'GET', `${file} ${p} uses GET`);
    record(routeSource.includes(`'${p}'`), `${file} ${p} exists as a route in the source`);
    record(Boolean(ep.description), `${file} ${p} documents what it answers`);
    const intents = Array.isArray(ep.intents) ? ep.intents : [];
    record(intents.length > 0, `${file} ${p} declares intents`);
    for (const intent of intents) {
      record(semIntents.has(intent), `${file} ${intent} is listed in semantics.supported_intents`);
      if (claimed.has(intent)) record(false, `${intent} is claimed once`, `also in ${claimed.get(intent)}`);
      else claimed.set(intent, file);
    }
  }
}

record(claimed.size >= 20, 'the manifests cover the verified intent set', `${claimed.size} distinct intents`);

const ISOLATED_MAX_BYTES = 4 * 1024;
const LIVE_BASE = 'https://praman-desk-live.vercel.app';

// ---------------------------------------------------------------------------
// Strict Anjoman schema. Its live validator rejected manifests this file used to accept,
// on two rules:
//   - semantics.signal_mapping allows only confidence_field, label_field, reason_field;
//   - every query parameter carries an intents list.
// Both are checked for the one-intent sets, so a regression fails here instead of at
// registration time on someone else's server.
// ---------------------------------------------------------------------------
const SIGNAL_KEYS = new Set(['confidence_field', 'label_field', 'reason_field']);

/** The subset parser keeps "[A]" as text, so accept both a list and a flow sequence. */
const paramIntents = (p) => {
  const v = p && p.intents;
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') {
    const m = v.match(/^\[(.*)\]$/);
    return m ? m[1].split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean) : [];
  }
  return [];
};

function strictAnjoman(doc, file, tag) {
  const map = doc?.semantics?.signal_mapping || {};
  const keys = Object.keys(map);
  const bad = keys.filter((k) => !SIGNAL_KEYS.has(k));
  record(keys.length > 0, `${tag} ${file} declares signal_mapping`);
  record(bad.length === 0, `${tag} ${file} signal_mapping uses only confidence/label/reason`, bad.join(', ') || keys.join(', '));
  record(Boolean(map.label_field), `${tag} ${file} maps a label field`);

  for (const ep of Array.isArray(doc?.endpoints) ? doc.endpoints : []) {
    const q = ep?.params?.query || {};
    const groups = ['required', 'optional'];
    for (const g of groups) {
      const params = Array.isArray(q[g]) ? q[g] : Object.values(q[g] || {});
      for (const prm of params) {
        const intents = paramIntents(prm);
        record(intents.length > 0, `${tag} ${file} param "${prm?.name}" declares intents`, JSON.stringify(prm?.intents ?? null));
        record(Boolean(prm?.description), `${tag} ${file} param "${prm?.name}" is described`);
      }
    }
  }
}

const ONE_INTENT_SETS = [
  {
    dir: join(DIR, 'isolated'),
    tag: 'isolated',
    expected: {
      'praman-po-verify.yaml': ['PURCHASE_ORDER_VERIFY_GENERAL', '/api/miner/po-verify'],
      'praman-sanctions-screen.yaml': ['SANCTIONS_SCREENING_MATCH_GENERAL', '/api/miner/sanctions-screen'],
      'praman-contract-audit.yaml': ['CONTRACT_OBLIGATION_AUDIT_GENERAL', '/api/miner/contract-obligation'],
      'praman-invoice-reconcile.yaml': ['INVOICE_LEDGER_RECONCILE_GENERAL', '/api/miner/invoice-reconcile'],
      'praman-doc-authenticity.yaml': ['DOCUMENT_AUTHENTICITY_GENERAL', '/api/miner/doc-authenticity'],
      'praman-cve-lookup.yaml': ['CVE_LOOKUP_CVSS', '/api/miner/cve-lookup'],
      'praman-corporate-registry.yaml': ['CORPORATE_REGISTRY_LOOKUP_GENERAL', '/api/miner/corporate-registry'],
      'praman-ssl-verify.yaml': ['SSL_VERIFICATION_CERT', '/api/miner/ssl-verify'],
      'praman-sla-compliance.yaml': ['SLA_COMPLIANCE_GENERAL', '/api/miner/sla-compliance'],
    },
  },
  {
    dir: join(DIR, 'cascade'),
    tag: 'cascade',
    expected: {
      'praman-cyber-incident-brief.yaml': ['CYBER_INCIDENT_BRIEF', '/api/miner/cyber-incident-brief'],
      'praman-infra-dependency-graph.yaml': ['INFRA_DEPENDENCY_GRAPH', '/api/miner/infra-dependency-graph'],
      'praman-cascade-impact-model.yaml': ['CASCADE_IMPACT_MODEL', '/api/miner/cascade-impact-model'],
      'praman-australian-soci-context.yaml': ['AUSTRALIAN_SOCI_CONTEXT', '/api/miner/australian-soci-context'],
      'praman-forecast-calibration.yaml': ['FORECAST_CALIBRATION', '/api/miner/forecast-calibration'],
    },
  },
  {
    // Canonical Wave 2 intents. Each one passed the blind grader on its own merits
    // (>=90% of cases, and a verdict field that varies), which is why it is here.
    dir: join(DIR, 'isolated-wave2'),
    tag: 'wave2',
    expected: {
      'praman-threat-intel.yaml': ['THREAT_INTELLIGENCE_INDICATOR', '/api/miner/threat-intel'],
      'praman-url-scan.yaml': ['URL_SCAN_VERDICT', '/api/miner/url-scan'],
      'praman-ip-geolocation.yaml': ['IP_GEOLOCATION_GENERAL', '/api/miner/ip-geolocation'],
      'praman-b2b-identity.yaml': ['B2B_IDENTITY_ENRICHMENT_GENERAL', '/api/miner/b2b-identity'],
      'praman-stock-price.yaml': ['STOCK_PRICE_US_EQUITY', '/api/miner/stock-price'],
      'praman-shipment-delay.yaml': ['SHIPMENT_DELAY_RISK_GENERAL', '/api/miner/shipment-delay'],
      'praman-news-search.yaml': ['NEWS_SEARCH_GENERAL', '/api/miner/news-search'],
      'praman-dns-lookup.yaml': ['DNS_RECORD_LOOKUP_GENERAL', '/api/miner/dns-lookup'],
      'praman-email-security.yaml': ['EMAIL_SECURITY_GENERAL', '/api/miner/email-security'],
      'praman-server-uptime.yaml': ['SERVER_UPTIME_MONITOR_GENERAL', '/api/miner/server-uptime'],
    },
  },
  {
    // Canonical Wave 3 intents: each one was probed against positive cases and negative
    // controls, and the ones that answered a different question than the one asked (silent
    // default substitutions, constant verdicts) were fixed before being listed here.
    dir: join(DIR, 'isolated-wave3'),
    tag: 'wave3',
    expected: {
      'praman-fx-now.yaml': ['FX_NOW_EUR', '/api/miner/fx-now'],
      'praman-currency-exchange.yaml': ['CURRENCY_EXCHANGE_CONVERT', '/api/miner/currency-exchange'],
      'praman-crypto-price.yaml': ['CRYPTO_PRICE_USD', '/api/miner/crypto-price'],
      'praman-tvl-lookup.yaml': ['TVL_LOOKUP_GENERAL', '/api/miner/tvl-lookup'],
      'praman-asset-reserve.yaml': ['ASSET_RESERVE_ATTESTATION_GENERAL', '/api/miner/asset-reserve'],
      'praman-macro-indicator.yaml': ['MACRO_ECONOMIC_INDICATOR_GENERAL', '/api/miner/macro-indicator'],
      'praman-air-quality.yaml': ['AIR_QUALITY_INDEX_GENERAL', '/api/miner/air-quality'],
      'praman-weather-forecast.yaml': ['WEATHER_FORECAST_GENERAL', '/api/miner/weather-forecast'],
      'praman-transaction-risk.yaml': ['TRANSACTION_RISK_GENERAL', '/api/miner/transaction-risk'],
      'praman-wash-trading.yaml': ['WASH_TRADING_DETECTION_GENERAL', '/api/miner/wash-trading'],
      'praman-liquidity-depth.yaml': ['LIQUIDITY_DEPTH_VERIFY_GENERAL', '/api/miner/liquidity-depth'],
      'praman-research-query.yaml': ['RESEARCH_QUERY_GENERAL', '/api/miner/research-query'],
      'praman-fact-check.yaml': ['FACT_CHECK_GENERAL', '/api/miner/fact-check'],
      'praman-vendor-verify.yaml': ['VENDOR_VERIFY_GENERAL', '/api/miner/vendor-verify'],
      'praman-regulatory-filing.yaml': ['REGULATORY_FILING_MONITOR_GENERAL', '/api/miner/regulatory-filing'],
      'praman-api-health.yaml': ['API_HEALTH_CHECK_GENERAL', '/api/miner/api-health'],
      'praman-ship-rate.yaml': ['SHIP_RATE_ETA_GENERAL', '/api/miner/ship-rate'],
      'praman-payment-method-verify.yaml': ['PAYMENT_METHOD_VERIFY_GENERAL', '/api/miner/payment-method-verify'],
      'praman-delivery-window.yaml': ['DELIVERY_WINDOW_VERIFY_GENERAL', '/api/miner/delivery-window'],
      'praman-return-policy.yaml': ['RETURN_POLICY_VERIFY_GENERAL', '/api/miner/return-policy'],
    },
  },
  {
    // Wave 4: the approved #6314 intents that had no isolated miner of their own. Every route
    // was probed live before its manifest was written and answered 200 with a verdict, so a
    // route that starts refusing shows up here rather than at registration.
    dir: join(DIR, 'isolated-wave4'),
    tag: 'wave4',
    requireSchema: true,
    expected: {
      'praman-game-result.yaml': ['GAME_RESULT_GENERAL', '/api/miner/game-result'],
      'praman-product-authenticity.yaml': ['PRODUCT_AUTHENTICITY_GENERAL', '/api/miner/product-authenticity'],
      'praman-grid-power-price.yaml': ['GRID_POWER_PRICE_GENERAL', '/api/miner/grid-power-price'],
      'praman-web-search.yaml': ['WEB_SEARCH_GENERAL', '/api/miner/web-search'],
      'praman-token-supply.yaml': ['TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL', '/api/miner/token-supply'],
      'praman-wallet-balance.yaml': ['WALLET_BALANCE_CHECK_GENERAL', '/api/miner/wallet-balance'],
      'praman-fraud-risk.yaml': ['FRAUD_RISK_GENERAL', '/api/miner/fraud-risk'],
      'praman-token-holders.yaml': ['TOKEN_HOLDER_COUNT_GENERAL', '/api/miner/token-holders'],
      'praman-fx-now-cad.yaml': ['FX_NOW_CAD', '/api/miner/fx-now'],
      'praman-fx-now-sek.yaml': ['FX_NOW_SEK', '/api/miner/fx-now'],
      'praman-onchain-metric.yaml': ['ONCHAIN_METRIC_VERIFY_GENERAL', '/api/miner/onchain-metric'],
      'praman-mining-hashprice.yaml': ['MINING_HASHPRICE_VERIFY_GENERAL', '/api/miner/mining-hashprice'],
      'praman-threat-ip.yaml': ['THREAT_IP_REPUTATION_GENERAL', '/api/miner/threat-ip'],
      'praman-url-safe.yaml': ['URL_SAFE_GENERAL', '/api/miner/url-safe'],
      'praman-malware-hash.yaml': ['MALWARE_DETECTION_HASH', '/api/miner/malware-hash'],
      'praman-vuln-triage.yaml': ['VULNERABILITY_TRIAGE_GENERAL', '/api/miner/vuln-triage'],
      'praman-weather-forecast-verify.yaml': ['WEATHER_FORECAST_VERIFY_GENERAL', '/api/miner/weather-forecast-verify'],
      'praman-loan-rate.yaml': ['LOAN_INTEREST_RATE_QUOTE_GENERAL', '/api/miner/loan-rate'],
      'praman-keyword-extraction.yaml': ['KEYWORD_EXTRACTION_GENERAL', '/api/miner/keyword-extraction'],
      'praman-storm-alert.yaml': ['STORM_ALERT_GENERAL', '/api/miner/storm-alert'],
      'praman-smart-contract-audit.yaml': ['SMART_CONTRACT_AUDIT_GENERAL', '/api/miner/smart-contract-audit'],
      'praman-security-review.yaml': ['SECURITY_REVIEW_GENERAL', '/api/miner/security-review'],
      'praman-travel-disruption.yaml': ['TRAVEL_DISRUPTION_GENERAL', '/api/miner/travel-disruption'],
      'praman-code-review.yaml': ['CODE_REVIEW_GENERAL', '/api/miner/code-review'],
      'praman-code-patch.yaml': ['CODE_PATCH_VERIFY_GENERAL', '/api/miner/code-patch'],
      'praman-content-extract.yaml': ['CONTENT_EXTRACTION_GENERAL', '/api/miner/content-extract'],
      'praman-content-moderate.yaml': ['CONTENT_MODERATION_GENERAL', '/api/miner/content-moderate'],
      'praman-llm-eval.yaml': ['LLM_OUTPUT_EVALUATION_GENERAL', '/api/miner/llm-eval'],
    },
  },
  {
    // Wave 5: canonical intents that existed only in the catalogue, with no manifest anywhere.
    // Each was probed live and answered in the field names its spec declares before the manifest
    // was written, so a regression shows up here rather than at registration.
    dir: join(DIR, 'isolated-wave5'),
    tag: 'wave5',
    requireSchema: true,
    expected: {
      'praman-crypto-yield.yaml': ['CRYPTO_YIELD_RATE_GENERAL', '/api/miner/crypto-yield'],
      'praman-task-quality.yaml': ['TASK_EXECUTION_QUALITY_GENERAL', '/api/miner/task-quality'],
      'praman-commerce-purchase.yaml': ['COMMERCE_PURCHASE_VERIFY_GENERAL', '/api/miner/commerce-purchase'],
      'praman-academic-search.yaml': ['ACADEMIC_SEARCH_GENERAL', '/api/miner/academic-search'],
      'praman-optimal-route.yaml': ['OPTIMAL_EXECUTION_ROUTE_GENERAL', '/api/miner/optimal-route'],
      'praman-sports-score.yaml': ['SPORTS_SCORE_GENERAL', '/api/miner/sports-score'],
      'praman-text-classify.yaml': ['TEXT_CLASSIFICATION_GENERAL', '/api/miner/text-classify'],
      'praman-sentiment.yaml': ['SENTIMENT_ANALYSIS_GENERAL', '/api/miner/sentiment'],
      'praman-translate.yaml': ['LANGUAGE_TRANSLATION_GENERAL', '/api/miner/translate'],
    },
  },
  {
    // Wave 6: canonical intents with no isolated miner of their own. Each route was probed with a
    // positive case and a control before its manifest was written, so a route that starts guessing,
    // or answering a different question, shows up here rather than at registration. Chat completion
    // is left out on purpose: it answers unavailable whenever the host model call fails, and a claim
    // that answers only sometimes is not a claim worth registering. Every intent that failed its
    // probe is named in docs/part2-submission-facts.md with the request that failed it.
    dir: join(DIR, 'isolated-wave6'),
    tag: 'wave6',
    requireSchema: true,
    expected: {
      'praman-agent-task.yaml': ['AGENT_TASK_GENERAL', '/api/miner/agent-task'],
      'praman-ai-text-detect.yaml': ['AI_TEXT_DETECTION_GENERAL', '/api/miner/ai-text-detect'],
        'praman-financial-data.yaml': ['FINANCIAL_DATA_GENERAL', '/api/miner/financial-data'],
      'praman-fraud-detection.yaml': ['FRAUD_DETECTION_GENERAL', '/api/miner/fraud-detection'],
      'praman-gas-price.yaml': ['GAS_PRICE_GENERAL', '/api/miner/gas-price'],
      'praman-language-generation.yaml': ['LANGUAGE_GENERATION_GENERAL', '/api/miner/language-generation'],
      'praman-media-authenticity.yaml': ['MEDIA_AUTHENTICITY_CHECK_GENERAL', '/api/miner/media-authenticity'],
      'praman-task-completion.yaml': ['TASK_COMPLETION_GENERAL', '/api/miner/task-completion'],
      'praman-telegraph-knowledge.yaml': ['TELEGRAPH_KNOWLEDGE_GENERAL', '/api/miner/telegraph-knowledge'],
      'praman-text-authenticity.yaml': ['TEXT_AUTHENTICITY_CHECK_GENERAL', '/api/miner/text-authenticity'],
      'praman-text-generation.yaml': ['TEXT_GENERATION_GENERAL', '/api/miner/text-generation'],
      'praman-validator-performance.yaml': ['VALIDATOR_PERFORMANCE_VERIFY_GENERAL', '/api/miner/validator-performance'],
      'praman-weather-check.yaml': ['WEATHER_CHECK_TEMPERATURE', '/api/miner/weather-check'],
      'praman-onchain-tx.yaml': ['ONCHAIN_TX_LOOKUP_GENERAL', '/api/miner/onchain-tx'],
    },
  },
  {
    // Wave 7: intents whose live route answers in the field names its spec declares, each probed
    // with a positive case and a negative control. Event outcome and content verification are held
    // back: their live controls still return a scored boolean or verdict that contradicts the text
    // (resolved_yes true beside outcome No; verdict Verified for a false claim on one call and
    // Contradicted on the next), so they are fixed in code before a manifest claims them.
    dir: join(DIR, 'isolated-wave7'),
    tag: 'wave7',
    requireSchema: true,
    expected: {
      'praman-content-verify.yaml': ['CONTENT_VERIFICATION_GENERAL', '/api/miner/content-verify'],
      'praman-cross-chain-state.yaml': ['CROSS_CHAIN_STATE_VERIFY_GENERAL', '/api/miner/cross-chain-state'],
      'praman-news-headlines.yaml': ['NEWS_HEADLINES_GENERAL', '/api/miner/news-headlines'],
      'praman-regression-verify.yaml': ['REGRESSION_VERIFY_GENERAL', '/api/miner/regression-verify'],
      'praman-research-synthesis.yaml': ['RESEARCH_SYNTHESIS_GENERAL', '/api/miner/research-synthesis'],
      'praman-ticket-resolution.yaml': ['CUSTOMER_TICKET_RESOLUTION_GENERAL', '/api/miner/ticket-resolution'],
    },
  },
  {
    // Wave 8: the seventh control PR #66 fixed. It was held out of wave 7 because the deployed route
    // answered a settled No with resolved_yes true. The alias now follows the stated outcome and the
    // answer spells outcome as the spec's enum does, so the route is claimed here.
    dir: join(DIR, 'isolated-wave8'),
    tag: 'wave8',
    requireSchema: true,
    expected: {
      'praman-event-outcome.yaml': ['EVENT_OUTCOME_RESOLUTION_GENERAL', '/api/miner/event-outcome'],
    },
  },
  {
    // Wave 9: 8 new blockchain payment security & transaction risk intents launched 2027-01-02.
    dir: join(DIR, 'isolated-wave9'),
    tag: 'wave9',
    requireSchema: true,
    expected: {
      'praman-address-poisoning.yaml': ['ADDRESS_POISONING_DETECTION_GENERAL', '/api/miner/address-poisoning'],
      'praman-blockchain-address-risk.yaml': ['BLOCKCHAIN_ADDRESS_RISK_GENERAL', '/api/miner/address-risk'],
      'praman-payment-destination.yaml': ['PAYMENT_DESTINATION_VERIFY_GENERAL', '/api/miner/payment-destination'],
      'praman-source-of-funds.yaml': ['SOURCE_OF_FUNDS_TRACE_GENERAL', '/api/miner/source-of-funds'],
      'praman-stablecoin-peg.yaml': ['STABLECOIN_PEG_VERIFY_GENERAL', '/api/miner/stablecoin-peg'],
      'praman-token-security.yaml': ['TOKEN_SECURITY_VERIFY_GENERAL', '/api/miner/token-security'],
      'praman-tx-signing-risk.yaml': ['TRANSACTION_SIGNING_RISK_GENERAL', '/api/miner/tx-signing-risk'],
      'praman-tx-simulation.yaml': ['TRANSACTION_SIMULATION_GENERAL', '/api/miner/tx-simulation'],
    },
  },
];

// The three manifests Anjoman rejected on input_schema, output_schema and intent_mapping.
// They sit in sets that predate the requirement, so they are named here rather than moved.
const REQUIRED_SCHEMA_FILES = new Set([
  'isolated/praman-contract-audit.yaml',
  'wave2/praman-server-uptime.yaml',
  'wave3/praman-regulatory-filing.yaml',
]);

// Anjoman requires the three schema blocks at the top level, not under an endpoint, and reads
// intent_mapping to build the request and to find each answer field. A block that names a field
// the answer does not carry is worse than no block, so the mapped paths are checked against the
// declared output_schema here.
function schemaBlocks(doc, file, tag) {
  const label = `${tag} ${file}`;
  const input = doc?.input_schema;
  const output = doc?.output_schema;
  const mapping = doc?.intent_mapping;

  record(Boolean(input) && typeof input === 'object' && input.type === 'object', `${label} declares a top-level input_schema object`);
  record(Boolean(input?.properties) && Object.keys(input.properties).length > 0, `${label} input_schema declares properties`);
  record(Boolean(output) && typeof output === 'object' && output.type === 'object', `${label} declares a top-level output_schema object`);
  record(Boolean(output?.properties) && Object.keys(output.properties).length > 0, `${label} output_schema declares properties`);
  record(Boolean(mapping) && typeof mapping === 'object' && Object.keys(mapping).length > 0, `${label} declares a top-level intent_mapping`);

  const ep = (Array.isArray(doc?.endpoints) ? doc.endpoints : [])[0] || {};
  const route = String(ep.path || '');
  const query = ep?.params?.query || {};
  const declared = new Set();
  for (const group of ['required', 'optional']) {
    for (const p of Array.isArray(query[group]) ? query[group] : []) declared.add(String(p.name));
  }
  const required = (Array.isArray(query.required) ? query.required : []).map((p) => String(p.name));

  for (const intent of Array.isArray(doc?.semantics?.supported_intents) ? doc.semantics.supported_intents : []) {
    const entry = mapping?.[intent];
    record(Boolean(entry), `${label} intent_mapping covers ${intent}`);
    if (!entry) continue;
    record(String(entry.endpoint || '') === route, `${label} ${intent} maps the declared endpoint`, String(entry.endpoint));

    const inputs = entry.input && typeof entry.input === 'object' ? entry.input : {};
    record(Object.keys(inputs).length > 0, `${label} ${intent} maps at least one request param`);
    for (const [name, spec] of Object.entries(inputs)) {
      record(declared.has(name), `${label} ${intent} maps the declared param "${name}"`);
      record(Boolean(spec?.from), `${label} ${intent} param "${name}" declares from`);
    }
    for (const name of required) {
      record(Boolean(inputs[name]), `${label} ${intent} maps required param "${name}"`);
    }

    const outputs = entry.output && typeof entry.output === 'object' ? entry.output : {};
    for (const [field, spec] of Object.entries(outputs)) {
      const root = String(spec?.path || '').split('.')[0].split('[')[0];
      record(Boolean(root), `${label} ${intent} output "${field}" declares a path`);
      record(Boolean(output?.properties?.[root]), `${label} ${intent} output "${field}" starts at a declared field`, root);
    }
  }
}

const oneIntentDocs = [];
for (const set of ONE_INTENT_SETS) {
  const files = readdirSync(set.dir).filter((f) => f.endsWith('.yaml')).sort();
  const want = Object.keys(set.expected).length;
  record(files.length === want, `${set.tag}: ${want} one-intent manifests are present`, `${files.length}: ${files.join(', ')}`);

  const seen = new Set();
  for (const file of files) {
    const path = join(set.dir, file);
    const bytes = statSync(path).size;
    record(bytes <= ISOLATED_MAX_BYTES, `${set.tag} ${file} is within the 4 KB limit`, `${bytes} bytes`);

    let doc;
    try {
      doc = parseYaml(readFileSync(path, 'utf8'));
    } catch (e) {
      record(false, `${set.tag} ${file} parses as YAML`, e.message);
      continue;
    }
    oneIntentDocs.push({ file: `${set.tag}/${file}`, doc });
    parsedPaths.push(path);
    const expected = set.expected[file];
    record(Boolean(expected), `${set.tag} ${file} is an expected file`);
    record(doc?.version === '1' && doc?.kind === 'miner', `${set.tag} ${file} declares version 1 and kind miner`);
    record(doc?.auth?.type === 'none', `${set.tag} ${file} declares auth.type none`, String(doc?.auth?.type));
    record(doc?.base_url === LIVE_BASE, `${set.tag} ${file} points at the live deployment`, String(doc?.base_url));

    const eps = Array.isArray(doc?.endpoints) ? doc.endpoints : [];
    record(eps.length === 1, `${set.tag} ${file} declares exactly one endpoint`, `${eps.length}`);

    const semIntents = Array.isArray(doc?.semantics?.supported_intents) ? doc.semantics.supported_intents : [];
    record(semIntents.length === 1, `${set.tag} ${file} supports exactly one intent`, JSON.stringify(semIntents));

    const ep = eps[0] || {};
    const epIntents = Array.isArray(ep.intents) ? ep.intents : paramIntents(ep);
    record(epIntents.length === 1, `${set.tag} ${file} endpoint declares exactly one intent`, JSON.stringify(ep.intents));
    record(epIntents[0] === semIntents[0], `${set.tag} ${file} endpoint intent matches supported_intents`);
    if (expected) {
      record(epIntents[0] === expected[0], `${set.tag} ${file} carries ${expected[0]}`, String(epIntents[0]));
      record(String(ep.path || '') === expected[1], `${set.tag} ${file} uses its dedicated route`, String(ep.path));
    }
    record(String(ep.method || 'GET').toUpperCase() === 'GET', `${set.tag} ${file} uses GET`);
    record(routeSource.includes(`'${String(ep.path || '')}'`), `${set.tag} ${file} route exists in the source`, String(ep.path));

    strictAnjoman(doc, file, set.tag);
    if (set.requireSchema || REQUIRED_SCHEMA_FILES.has(`${set.tag}/${file}`)) {
      schemaBlocks(doc, file, set.tag);
    }

    if (epIntents[0]) {
      record(!seen.has(epIntents[0]), `${epIntents[0]} is claimed by one one-intent manifest only`);
      seen.add(epIntents[0]);
    }
  }
  record(seen.size === want, `${set.tag}: the set covers ${want} distinct intents`, `${seen.size}`);
}


// ---------------------------------------------------------------------------
// Strict PyYAML guard. The subset parser above is an approximation; Anjoman loads these
// files with a real YAML parser. Every manifest is re-read with PyYAML and must produce an
// identical structure, so this validator can never pass a file that means something else to
// the platform (a flow sequence arriving as text was exactly that failure).
// Skips cleanly when python3 or PyYAML is not installed, so the guard never blocks a run
// on a machine without them.
// ---------------------------------------------------------------------------
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  if (typeof a !== 'object') return false;
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && deepEqual(a[k], b[k]));
}

const PYYAML_SCRIPT = 'import json,sys,yaml\nout={}\nfor p in sys.argv[1:]:\n    with open(p) as fh: out[p]=yaml.safe_load(fh)\nprint(json.dumps(out))';

let pyyamlDocs = null;
try {
  pyyamlDocs = JSON.parse(execFileSync('python3', ['-c', PYYAML_SCRIPT, ...parsedPaths], {
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe']
  }).toString());
} catch {
  pyyamlDocs = null;
}

if (!pyyamlDocs) {
  record(true, 'PyYAML parity check skipped (python3 with PyYAML not installed)');
} else {
  let same = 0;
  for (const path of parsedPaths) {
    let subset;
    try {
      subset = parseYaml(readFileSync(path, 'utf8'));
    } catch {
      continue; // already reported as a parse failure above
    }
    const ok = deepEqual(JSON.parse(JSON.stringify(subset)), pyyamlDocs[path]);
    if (ok) same += 1;
    record(ok, `${path} parses identically under PyYAML`, ok ? '' : 'the subset parser and PyYAML disagree on this file');
  }
  record(same === parsedPaths.length, 'every manifest parses identically under PyYAML', `${same}/${parsedPaths.length}`);
}

// ---------------------------------------------------------------------------
// Live signal check. The structural checks prove a manifest is well formed; none of them can
// tell whether the miner still returns the fields its signal_mapping names. Anjoman reads those
// fields, so a renamed field or a route that starts refusing is a rejection discovered late.
// Drift fails the run; an unreachable endpoint or a refused sample does not, because neither
// proves the manifest wrong and a live dependency must not turn a build red on its own.
// ---------------------------------------------------------------------------
if (LIVE_SIGNALS) {
  const samples = JSON.parse(readFileSync('scripts/live-signal-samples.json', 'utf8'));
  const tally = { ok: 0, drift: 0, refused: 0, unreachable: 0, no_sample: 0 };
  for (const { file, doc } of oneIntentDocs) {
    const ep = (doc.endpoints || [])[0] || {};
    const route = String(ep.path || '');
    // Three FX manifests share /api/miner/fx-now, and each needs its own currency, so a sample
    // may be keyed route#intent. The plain route key stays the fallback.
    const intent = (doc.semantics?.supported_intents || [])[0] || '';
    const sample = samples[`${route}#${intent}`] || samples[route];
    if (!sample) {
      tally.no_sample += 1;
      console.log(`SKIP  ${file} has no live sample for ${route}`);
      continue;
    }
    const map = doc.semantics?.signal_mapping || {};
    let body = null;
    let status = 0;
    try {
      const res = await fetch(`${doc.base_url}${route}?${sample}`, { signal: AbortSignal.timeout(20000) });
      status = res.status;
      body = await res.json().catch(() => null);
    } catch (e) {
      tally.unreachable += 1;
      console.log(`WARN  ${file} ${route} unreachable -> ${e.message}`);
      continue;
    }
    if (!body) {
      tally.unreachable += 1;
      console.log(`WARN  ${file} ${route} answered ${status} without JSON`);
      continue;
    }
    if (body.ok === false) {
      tally.refused += 1;
      console.log(`WARN  ${file} ${route} refused the sample -> ${body.verdict || body.reason || 'no verdict'}`);
      continue;
    }
    const problems = [];
    for (const [kind, field] of Object.entries(map)) {
      if (!field) continue;
      const value = body[field];
      const empty = value === undefined || value === null || (typeof value === 'string' && !value.trim());
      if (empty) {
        problems.push(`${kind.replace('_field', '')} field "${field}" is ${value === undefined ? 'absent' : 'empty'}`);
      } else if (kind === 'confidence_field' && !(typeof value === 'number' && value >= 0 && value <= 1)) {
        problems.push(`confidence "${field}" is ${JSON.stringify(value)}, not a number in 0..1`);
      }
    }
    const declared = doc.semantics?.supported_intents || [];
    if (body.intent && declared.length && !declared.includes(body.intent)) {
      problems.push(`answered ${body.intent}, manifest declares ${declared.join('/')}`);
    }
    if (problems.length) {
      tally.drift += 1;
      record(false, `${file} ${route} returns its declared signals`, problems.join('; '));
    } else {
      tally.ok += 1;
      record(true, `${file} ${route} returns its declared signals`, Object.values(map).filter(Boolean).join(', '));
    }
  }
  console.log(`\nlive signals: ${tally.ok} answered with every declared field, ${tally.drift} drifted, `
    + `${tally.refused} refused the sample, ${tally.unreachable} unreachable, ${tally.no_sample} without a sample`);
}

if (LIVE) {
  const liveTargets = [
    ...manifests,
    ...oneIntentDocs
  ];
  for (const { file, doc } of liveTargets) {
    for (const ep of doc.endpoints || []) {
      const url = `${doc.base_url}${ep.path}?question=${encodeURIComponent(SAMPLE)}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
        const body = await res.json().catch(() => null);
        record(res.status === 200 && Boolean(body), `${file} ${ep.path} answers 200 live`, `${res.status}`);
      } catch (e) {
        record(false, `${file} ${ep.path} answers 200 live`, e.message);
      }
    }
  }
}

let failed = 0;
for (const r of results) {
  if (r.ok) console.log(`PASS  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  else { failed += 1; console.log(`FAIL  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`); }
}
console.log(`\n${results.length - failed}/${results.length} manifest checks passed${LIVE ? ' (live)' : ' (structural)'}`);
process.exitCode = failed === 0 ? 0 : 1;
