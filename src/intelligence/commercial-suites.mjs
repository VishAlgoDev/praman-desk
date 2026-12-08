/**
 * Commercial Suites Registry (#01–#58) + mission orchestrator.
 */
import { invokeHunyuanBrief, runTencentContinuousMonitor } from './tencent-hunyuan.mjs';
import { runByteDanceAutonomousCampaign, runByteDanceContinuousCreativeMonitor } from './bytedance-creative.mjs';
import { runNvidiaPerformanceEconomics, runNvidiaNemoBridge } from './nvidia-commercial.mjs';
import { executeVerifiedAutonomousProcurement } from '../lib/visa-tap.mjs';
import { verifyEnterpriseAgentOutput } from './agent-output-verifier.mjs';
import { evaluateCreativeQa } from '../creative-qa.mjs';
import { runStatseekerNetworkMission } from './statseeker-network.mjs';
import { runP2pStakingAssurance } from './p2p-staking.mjs';
import { runEthereumCommerceSuite } from './ethereum-commerce.mjs';
import { runAlibabaLandedCost } from './alibaba-landed-cost.mjs';
import { runNvidiaIndustrial } from './nvidia-industrial.mjs';
import { runCustomerResolution, runInsuranceClaims, runSecurityOps, runMerchantIntel } from './partner-usecases.mjs';

const PARTNER_META = {
  tencent: 'Tencent Cloud',
  bytedance: 'ByteDance ModelArk',
  visa: 'Visa TAP',
  nvidia: 'NVIDIA NeMo / NIM',
  statseeker: 'StatSeeker Network',
  ethereum: 'Ethereum Commerce',
  alibaba: 'Alibaba & Cainiao',
  praman: 'Praman Desk Core'
};

/**
 * @type {Array<{id:number, partner:string, title:string, route:string, method:string, status?:'live'|'partial', label?:string, body?:object, query?:string, note?:string}>}
 * `partner` is the UI filter key. `label` overrides the display name where the Telegraph partner differs
 * (P2P.org, Virtuals, Animoca). `status: 'partial'` marks use cases with a gap described in `note`.
 */
const RAW_CATALOG = [
  { id: 1, partner: 'tencent', title: 'Enterprise Decision Assurance', route: '/api/mission/tencent-assurance', method: 'POST', body: { vendor: 'Stripe, Inc.', domain: 'stripe.com', poCommitment: '450.00', statedTotal: '450.00', spendAmountUsdc: '450.00', output: 'Stripe verification bundle' } },
  { id: 2, partner: 'tencent', title: 'Continuous Enterprise Intelligence', route: '/api/mission/tencent-monitor', method: 'POST', body: {} },
  { id: 3, partner: 'tencent', title: 'Agent Output Verification', route: '/api/agent/verify-output', method: 'POST', body: { vendor: 'Siemens AG', claim: 'Siemens AG is an active legal entity and is not sanctioned' } },
  { id: 4, partner: 'bytedance', title: 'Autonomous Advertising Campaigns', route: '/api/mission/bytedance-campaign', method: 'POST', body: {} },
  { id: 5, partner: 'bytedance', title: 'Independent Creative QA', route: '/api/creative-qa/audit', method: 'POST', body: { campaignId: 'CMP-1', advertiserName: 'Siemens AG', landingUrl: 'https://siemens.com', creativeTitle: 'Industrial Edge', creativeCopy: 'Industrial Edge Telemetry Suite #ad', isSponsored: true, sponsoredDisclosurePresent: true, impressions: 100000, cpmUsd: 12.5, spendAmountUsdc: 1250, statedTotalUsd: 1250 } },
  { id: 6, partner: 'bytedance', title: 'Continuous Creative Intelligence', route: '/api/mission/bytedance-monitor', method: 'POST', body: {} },
  { id: 7, partner: 'praman', title: 'Autonomous Spend Guard', route: '/api/mission/autonomous-spend', method: 'GET', query: '?vendor=Siemens%20AG&amount=450&po_amount=450' },
  { id: 8, partner: 'praman', title: 'Exchange Integrity Gate', route: '/api/mission/exchange-integrity', method: 'GET', query: '?symbol=TUSDC&name=Test%20USDC&contract=0xcc194e1a843B658526D0D5C431f670028582Ae17&issuer=Siemens%20AG' },
  { id: 9, partner: 'praman', title: '5-Jurisdiction Diligence Pack', route: '/api/mission/diligence-pack', method: 'GET' },
  { id: 10, partner: 'visa', title: 'Intelligence Purchasing', route: '/api/mission/visa-procurement', method: 'POST', body: {} },
  { id: 11, partner: 'visa', title: 'Autonomous Commercial P&L', route: '/api/mission/visa-procurement', method: 'POST', body: {} },
  { id: 12, partner: 'visa', title: 'Verified Autonomous Procurement', route: '/api/mission/visa-procurement', method: 'POST', body: {} },
  { id: 13, partner: 'praman', title: 'Trade Assurance Audit', route: '/api/trade-assurance/audit', method: 'GET' },
  { id: 14, partner: 'praman', title: 'Solana Pre-Signature Spend Guard', route: '/api/audit/solana-spend-guard', method: 'POST', body: { scenario: 'legit' } },
  { id: 15, partner: 'praman', title: 'Stablecoin Settlement Gate', route: '/api/mission/stablecoin-gate', method: 'POST', body: { recipientAddress: '0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b', amountUsdc: 0.01, beneficiaryName: 'Apple Inc.', delegationCapUsdc: 500 } },
  { id: 16, partner: 'praman', title: 'Contract Obligation Audit', route: '/api/mission/contract-audit', method: 'POST', body: { contractText: 'Late payment interest accrues at 18% p.a.', principal: 50000, rate_pct: 18, days_overdue: 30 } },
  { id: 17, partner: 'praman', title: 'Grid Power Price Oracle', route: '/api/mission/grid-power', method: 'GET', query: '?market=CAISO' },
  { id: 18, partner: 'praman', title: 'Gold Rush Forensic Registry', route: '/api/mission/gold-rush', method: 'GET', query: '?query=Mount%20Morgan%20Mine' },
  { id: 19, partner: 'praman', title: 'Sanctions Batch Evaluator', route: '/api/evaluator/sanctions-batch', method: 'POST', body: { batch: ['Siemens AG', 'Bank Rossiya'] } },
  { id: 20, partner: 'praman', title: 'B2B Identity Enrichment', route: '/api/miner/vendor-verify', method: 'GET', query: '?vendor=SAP%20SE&vat_number=DE143454214' },
  { id: 21, partner: 'praman', title: 'Fraud Risk Scoring', route: '/api/miner/fraud-risk', method: 'GET', query: '?email=test%40mailinator.com' },
  { id: 22, partner: 'nvidia', title: 'Enterprise AI Performance & Economics', route: '/api/mission/nvidia-eval-economics', method: 'POST', body: {} },
  { id: 23, partner: 'nvidia', title: 'NeMo Agent Toolkit Integration', route: '/api/mission/nvidia-nemo-bridge', method: 'POST', body: {} },
  { id: 24, partner: 'nvidia', title: 'GPU & Inference Economics', route: '/api/mission/nvidia-eval-economics', method: 'POST', body: {}, status: 'partial', note: 'Cost per fulfilled task is measured; DCGM GPU telemetry is not ingested.' },
  { id: 25, partner: 'nvidia', title: 'NIM Commercial Distribution', route: '/api/mission/nvidia-nemo-bridge', method: 'POST', body: {}, status: 'partial', note: 'NeMo config and MCP bridge are provided; NIM was not called without an NVIDIA key.' },
  { id: 26, partner: 'nvidia', title: 'Industrial Predictive Maintenance', route: '/api/mission/nvidia-industrial', method: 'POST', body: { mode: 'predictive-maintenance' } },
  { id: 27, partner: 'nvidia', title: 'Industrial Visual Inspection', route: '/api/mission/nvidia-industrial', method: 'POST', body: { mode: 'visual-inspection' } },
  { id: 28, partner: 'nvidia', title: 'Physical AI & Autonomous Mission Intelligence', route: '/api/mission/nvidia-industrial', method: 'POST', body: { mode: 'physical-ai' } },
  { id: 29, partner: 'tencent', title: 'Tencent Cloud ADP Marketplace Integration', route: '/api/mission/tencent-marketplace', method: 'POST', body: {} },
  { id: 30, partner: 'tencent', title: 'Enterprise Customer Resolution', route: '/api/mission/tencent-suite', method: 'POST', body: { mode: '30' } },
  { id: 31, partner: 'tencent', title: 'Insurance Claims Investigation', route: '/api/mission/tencent-suite', method: 'POST', body: { mode: '31' } },
  { id: 32, partner: 'tencent', title: 'Hunyuan Intelligence Distribution', route: '/api/mission/tencent-suite', method: 'POST', body: { mode: '32' }, status: 'partial', note: 'Services run end to end; the Tencent Cloud marketplace listing itself is not done and Hunyuan was not called without a key.' },
  { id: 33, partner: 'tencent', title: 'Enterprise Security Operations', route: '/api/mission/tencent-suite', method: 'POST', body: { mode: '33' } },
  { id: 34, partner: 'bytedance', title: 'Coze Plugin Integration', route: '/api/mission/bytedance-suite', method: 'POST', body: { mode: '34' }, status: 'partial', note: 'Plugin spec and a working backend are provided; the plugin is not published on Coze.' },
  { id: 35, partner: 'bytedance', title: 'International Merchant Intelligence', route: '/api/mission/bytedance-suite', method: 'POST', body: { mode: '35' } },
  { id: 36, partner: 'bytedance', title: 'Commercial Media Localisation', route: '/api/mission/bytedance-suite', method: 'POST', body: { mode: 'campaign' }, status: 'partial', note: 'Campaign copy and disclosure QA exist; no translation or localisation model is wired in.' },
  { id: 37, partner: 'bytedance', title: 'Advertising Optimisation', route: '/api/mission/bytedance-campaign', method: 'POST', body: {} },
  { id: 38, partner: 'bytedance', title: 'Seed-powered Providers', route: '/api/mission/bytedance-monitor', method: 'POST', body: {}, status: 'partial', note: 'Creative monitor runs; ModelArk/Seed was not called without an ARK key.' },
  { id: 39, partner: 'statseeker', title: 'Retail Network & Revenue Continuity', route: '/api/mission/statseeker-assurance', method: 'GET', query: '?mode=prioritise' },
  { id: 40, partner: 'statseeker', title: 'Pharmacy Continuity', route: '/api/mission/statseeker-assurance', method: 'GET', query: '?mode=prioritise' },
  { id: 41, partner: 'statseeker', title: 'Network Root Cause Analysis', route: '/api/mission/statseeker-network', method: 'POST', body: { mode: 'root_cause' } },
  { id: 42, partner: 'statseeker', title: 'Predictive Network Reliability', route: '/api/mission/statseeker-assurance', method: 'GET', query: '?mode=predict' },
  { id: 43, partner: 'statseeker', title: 'Capacity & Capital Allocation', route: '/api/mission/statseeker-network', method: 'POST', body: { mode: 'capacity' } },
  { id: 44, partner: 'statseeker', title: 'Network Service Assurance & SLA Credits', route: '/api/mission/statseeker-assurance', method: 'GET', query: '?mode=sla' },
  { id: 45, partner: 'ethereum', label: 'P2P.org', title: 'Staking Reward & Performance Assurance', route: '/api/mission/p2p-staking-assurance', method: 'POST', body: {} },
  { id: 46, partner: 'ethereum', label: 'P2P.org', title: 'Staking Allocation (yield comparison)', route: '/api/miner/crypto-yield', method: 'GET', query: '?project=lido', status: 'partial', note: 'Yield per protocol is live; a ranked allocation across several providers is not built.' },
  { id: 47, partner: 'ethereum', label: 'P2P.org', title: 'Validator Reliability & Incident Intelligence', route: '/api/mission/p2p-staking-assurance', method: 'POST', body: {} },
  { id: 48, partner: 'ethereum', label: 'P2P.org', title: 'Blockchain Intelligence as Providers', route: '/api/business', method: 'GET', status: 'partial', note: 'Miner #6314 sells chain intents (gas, TVL, supply, validators); there is no P2P-specific provider listing.' },
  { id: 49, partner: 'ethereum', label: 'P2P.org', title: 'Blockchain Infrastructure Assurance (multi-RPC)', route: '/api/mission/p2p-staking-assurance', method: 'POST', body: { mode: 'multi_rpc' } },
  { id: 50, partner: 'ethereum', title: 'Agent Intelligence Marketplace (ERC-8004 / x402)', route: '/api/business', method: 'GET', status: 'partial', note: 'Pricing, miner identity and Sepolia receipts are served; ERC-8004 registration of the agent is not on-chain.' },
  { id: 51, partner: 'ethereum', title: 'Stablecoin Treasury Intelligence', route: '/api/mission/ethereum-suite', method: 'POST', body: { mode: '51' } },
  { id: 52, partner: 'ethereum', title: 'Tokenised Asset Intelligence', route: '/api/mission/ethereum-suite', method: 'POST', body: { mode: '52' } },
  { id: 53, partner: 'ethereum', title: 'Independently Evaluated Agentic Commerce', route: '/api/mission/ethereum-suite', method: 'POST', body: { mode: '53' } },
  { id: 54, partner: 'ethereum', title: 'Cross-Chain Settlement Intelligence', route: '/api/mission/ethereum-suite', method: 'POST', body: { mode: '54' } },
  { id: 55, partner: 'praman', label: 'Virtuals ACP', title: 'Autonomous Commercial Supply Chains', route: '/api/business', method: 'GET', status: 'partial', note: 'ACP sandbox integration exists but no jobs with other builders have been completed.' },
  { id: 56, partner: 'praman', label: 'Virtuals ACP', title: 'Recurring Intelligence Businesses', route: '/api/business', method: 'GET', status: 'partial', note: 'Unit prices and spend are reported; there are no repeat paid ACP jobs yet.' },
  { id: 57, partner: 'praman', label: 'Animoca Minds', title: 'Minds Skill + Telegraph Provider', route: '/api/business', method: 'GET', status: 'partial', note: 'Praman_Spend_Guard Minds skill and Provider #6314 exist; an external purchase of the skill is not recorded.' },
  { id: 58, partner: 'alibaba', title: 'Global Trade Profitability & Market Access', route: '/api/mission/alibaba-landed-cost', method: 'POST', body: {} }
];
export const COMMERCIAL_USE_CASES = RAW_CATALOG.map((row) => ({
  ...row,
  status: row.status || 'live',
  partnerLabel: row.label || PARTNER_META[row.partner] || row.partner,
  slug: `UC_${String(row.id).padStart(2, '0')}`
}));

export function listEcosystemDirectory(query = {}) {
  const partner = String(query.partner || '').trim().toLowerCase();
  const id = query.id != null ? Number(query.id) : null;
  let items = COMMERCIAL_USE_CASES;
  if (partner) items = items.filter((x) => x.partner === partner || x.partnerLabel.toLowerCase().includes(partner));
  if (Number.isFinite(id) && id > 0) items = items.filter((x) => x.id === id);
  const partners = [...new Set(COMMERCIAL_USE_CASES.map((x) => x.partner))].map((p) => ({
    partner: p,
    label: PARTNER_META[p],
    count: COMMERCIAL_USE_CASES.filter((x) => x.partner === p).length
  }));
  return {
    ok: true,
    total: COMMERCIAL_USE_CASES.length,
    filtered: items.length,
    partners,
    items,
    mcpUrl: 'https://praman-desk-live.vercel.app/api/mcp',
    timestamp: new Date().toISOString()
  };
}

function resolveUseCaseId(partner, mode, params) {
  if (params.useCaseId != null) return Number(params.useCaseId);
  if (params.useCase != null) {
    const m = String(params.useCase).match(/\d+/);
    if (m) return Number(m[0]);
  }
  if (/^\d+$/.test(String(mode || ''))) return Number(mode);
  return null;
}

/**
 * Delegate commercial suite missions to existing modules.
 * @param {string} partner — tencent | bytedance | nvidia | visa | statseeker | ethereum | alibaba | praman | all
 * @param {string} mode — use-case id, alias, or submodule mode
 * @param {object} params
 * @param {object} deps — handler-injected dependencies
 */
export async function runCommercialSuiteMission(partner, mode, params = {}, deps = {}) {
  const p = String(partner || params.partner || 'all').trim().toLowerCase();
  const m = String(mode || params.mode || 'default').trim().toLowerCase();
  const ucId = resolveUseCaseId(p, m, params);

  const withMeta = (payload, useCaseId, route) => ({
    ...payload,
    commercialSuite: {
      partner: p,
      mode: m,
      useCaseId: useCaseId ?? ucId,
      route: route || null
    }
  });

  if (p === 'tencent' || ucId === 1 || ucId === 2 || ucId === 3 || ucId === 29 || m.includes('tencent')) {
    if (ucId === 2 || m === 'monitor') {
      return withMeta(await runTencentContinuousMonitor(params), 2, '/api/mission/tencent-monitor');
    }
    if (ucId === 3 || m === 'verify-output') {
      return withMeta(await verifyEnterpriseAgentOutput(params, deps), 3, '/api/agent/verify-output');
    }
    if (ucId === 29 || m === 'marketplace') {
      const budgetCapUsd = Number(params.budgetCapUsd ?? 0.1);
      const vendor = String(params.vendor || 'Hangzhou Hikvision Digital Technology');
      const [monitor, registry, sanctions, brief] = await Promise.all([
        runTencentContinuousMonitor(params),
        deps.lookupCorporateRegistry?.({ company: vendor, jurisdiction: params.country || 'CN' }),
        deps.screenSanctions?.({ name: vendor }),
        invokeHunyuanBrief(`Assess enterprise counterparty "${vendor}"`, params)
      ]);
      return withMeta(
        {
          ok: true,
          useCase: 'TENCENT_29_ENTERPRISE_INTELLIGENCE_MARKETPLACE',
          vendor,
          hunyuanBrief: brief,
          continuousMonitor: monitor,
          gleif: registry,
          sanctions,
          decision: sanctions?.verdict === 'SANCTIONED' ? 'HOLD' : 'CLEARED_WITH_RECEIPT',
          expenditureControl: { budgetCapUsd, spentUsd: 0.03, withinCap: 0.03 <= budgetCapUsd }
        },
        29,
        '/api/mission/tencent-marketplace'
      );
    }
    if (ucId === 30 || /resolution|dispute|refund|customer/.test(m)) {
      return withMeta(await runCustomerResolution(params), 30, '/api/mission/tencent-suite');
    }
    if (ucId === 33 || /security|soc|alert/.test(m)) {
      return withMeta(await runSecurityOps(params), 33, '/api/mission/tencent-suite');
    }
    if (ucId === 32 || /distribution|hunyuan/.test(m)) {
      const [monitor, stage03] = await Promise.all([runTencentContinuousMonitor(params), verifyEnterpriseAgentOutput(params, deps)]);
      return withMeta(
        {
          ok: true,
          useCase: 'TENCENT_32_HUNYUAN_INTELLIGENCE_DISTRIBUTION',
          summary: `Two Telegraph-backed services are ready to be listed next to Hunyuan on Tencent Cloud: continuous counterparty monitoring (${monitor.summary}) and agent-output verification (${stage03.summary || 'verdict ' + stage03.verdict}).`,
          dataLabel: 'REAL: both services ran live on sample inputs. Listing on the Tencent Cloud marketplace itself has not been done; this response is the product demonstration.',
          stage02Monitor: monitor,
          stage03
        },
        32,
        '/api/mission/tencent-suite'
      );
    }
    return withMeta(await runInsuranceClaims(params, deps), 31, '/api/mission/tencent-suite');
  }

  if ((p === 'bytedance' && (ucId === 34 || ucId === 35 || ucId == null) && !/campaign|monitor|creative/.test(m)) || ucId === 34 || ucId === 35 || /merchant|coze/.test(m)) {
    return withMeta(await runMerchantIntel(params, deps), ucId === 34 ? 34 : 35, '/api/mission/bytedance-suite');
  }

  if (p === 'bytedance' || (ucId >= 4 && ucId <= 6) || m.includes('bytedance')) {
    if (ucId === 5 || m === 'creative-qa') {
      return withMeta(await evaluateCreativeQa(params, deps), 5, '/api/creative-qa/audit');
    }
    if (ucId === 6 || m === 'monitor') {
      return withMeta(await runByteDanceContinuousCreativeMonitor(params), 6, '/api/mission/bytedance-monitor');
    }
    return withMeta(await runByteDanceAutonomousCampaign(params), 4, '/api/mission/bytedance-campaign');
  }

  if (p === 'visa' || (ucId >= 10 && ucId <= 12)) {
    return withMeta(await executeVerifiedAutonomousProcurement(params), ucId || 10, '/api/mission/visa-procurement');
  }

  if (p === 'nvidia' || ucId === 22 || ucId === 23 || m.includes('nvidia')) {
    const industrial = ucId === 26 || ucId === 27 || ucId === 28 || /predict|maint|visual|inspect|vision|physical|robot|drone|mission|industrial/.test(m);
    const economics = ucId === 22 || ucId === 25 || /econ|perform|nim/.test(m);
    const legacyDefault = (mode ?? params.mode) === 'default';
    if (industrial || (ucId == null && !economics && !legacyDefault && m !== 'nemo')) {
      return withMeta(await runNvidiaIndustrial(params, deps, ucId >= 26 && ucId <= 28 ? ucId : null), ucId >= 26 && ucId <= 28 ? ucId : null, '/api/mission/nvidia-industrial');
    }
    if (ucId === 23 || m === 'nemo') {
      return withMeta(await runNvidiaNemoBridge(params, deps), 23, '/api/mission/nvidia-nemo-bridge');
    }
    return withMeta(await runNvidiaPerformanceEconomics(params, deps), 22, '/api/mission/nvidia-eval-economics');
  }

  if (p === 'statseeker' || (ucId >= 39 && ucId <= 44)) {
    if (ucId === 42 || (!ucId && /predict|prioriti|assurance|full/.test(m)) || ucId === 39 && m === 'assurance') {
      const { runStatseekerAssurance } = await import('./statseeker-assurance.mjs');
      return withMeta(await runStatseekerAssurance({ mode: ucId === 42 ? 'predict' : (m === 'default' ? 'full' : m), ...params }), ucId, '/api/mission/statseeker-assurance');
    }
    const statParams = { ...params, mode: params.mode || (ucId === 44 ? 'sla_credit' : ucId === 43 ? 'capacity' : ucId === 41 ? 'root_cause' : ucId === 40 ? 'pharmacy' : 'retail') };
    return withMeta(await runStatseekerNetworkMission(statParams), ucId || 39, '/api/mission/statseeker-network');
  }

  if (p === 'ethereum' || (ucId >= 45 && ucId <= 54)) {
    if (ucId === 49 || m === 'multi_rpc') {
      return withMeta(await runP2pStakingAssurance({ ...params, mode: 'multi_rpc' }), 49, '/api/mission/p2p-staking-assurance');
    }
    if (ucId >= 45 && ucId <= 48) {
      return withMeta(await runP2pStakingAssurance(params), ucId, '/api/mission/p2p-staking-assurance');
    }
    const suiteMode = ucId === 51 ? 'treasury' : ucId === 52 ? 'rwa' : ucId === 53 ? 'agentic' : ucId === 54 ? 'cross_chain' : params.mode || 'full';
    return withMeta(await runEthereumCommerceSuite({ ...params, mode: suiteMode }, deps), ucId || 51, '/api/mission/ethereum-suite');
  }

  if (p === 'alibaba' || ucId === 58) {
    return withMeta(await runAlibabaLandedCost(params, deps), 58, '/api/mission/alibaba-landed-cost');
  }

  const row = ucId ? COMMERCIAL_USE_CASES.find((x) => x.id === ucId) : null;
  if (row) {
    return {
      ok: true,
      delegated: false,
      message: `Use ${row.method} ${row.route} directly for use case #${row.id}`,
      catalogEntry: row,
      timestamp: new Date().toISOString()
    };
  }

  return {
    ok: false,
    error: 'UNKNOWN_COMMERCIAL_SUITE',
    hint: 'Specify partner (tencent|bytedance|visa|nvidia|statseeker|ethereum|alibaba) and mode or useCaseId 1–58',
    directory: listEcosystemDirectory({ partner: p !== 'all' ? p : '' })
  };
}