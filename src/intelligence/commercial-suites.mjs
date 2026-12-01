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

/** @type {Array<{id:number, partner:string, title:string, route:string, method:string, missionRoute?:string}>} */
const RAW_CATALOG = [
  { id: 1, partner: 'tencent', title: 'Enterprise Decision Assurance', route: '/api/mission/tencent-assurance', method: 'POST' },
  { id: 2, partner: 'tencent', title: 'Continuous Enterprise Intelligence', route: '/api/mission/tencent-monitor', method: 'POST' },
  { id: 3, partner: 'tencent', title: 'Agent Output Verification', route: '/api/agent/verify-output', method: 'POST' },
  { id: 4, partner: 'bytedance', title: 'Autonomous Advertising Campaigns', route: '/api/mission/bytedance-campaign', method: 'POST' },
  { id: 5, partner: 'bytedance', title: 'Independent Creative QA', route: '/api/creative-qa/audit', method: 'POST' },
  { id: 6, partner: 'bytedance', title: 'Continuous Creative Intelligence', route: '/api/mission/bytedance-monitor', method: 'POST' },
  { id: 7, partner: 'praman', title: 'Autonomous Spend Guard', route: '/api/mission/autonomous-spend', method: 'GET' },
  { id: 8, partner: 'praman', title: 'Exchange Integrity Gate', route: '/api/mission/exchange-integrity', method: 'GET' },
  { id: 9, partner: 'praman', title: '5-Jurisdiction Diligence Pack', route: '/api/mission/diligence-pack', method: 'GET' },
  { id: 10, partner: 'visa', title: 'Intelligence Purchasing', route: '/api/mission/visa-procurement', method: 'POST' },
  { id: 11, partner: 'visa', title: 'Autonomous Commercial P&L', route: '/api/mission/visa-procurement', method: 'POST' },
  { id: 12, partner: 'visa', title: 'Verified Autonomous Procurement', route: '/api/mission/visa-procurement', method: 'POST' },
  { id: 13, partner: 'praman', title: 'Trade Assurance Audit', route: '/api/trade-assurance/audit', method: 'GET' },
  { id: 14, partner: 'praman', title: 'Solana Pre-Signature Spend Guard', route: '/api/audit/solana-spend-guard', method: 'POST' },
  { id: 15, partner: 'praman', title: 'Stablecoin Settlement Gate', route: '/api/mission/stablecoin-gate', method: 'GET' },
  { id: 16, partner: 'praman', title: 'Contract Obligation Audit', route: '/api/mission/contract-audit', method: 'GET' },
  { id: 17, partner: 'praman', title: 'Grid Power Price Oracle', route: '/api/mission/grid-power', method: 'GET' },
  { id: 18, partner: 'praman', title: 'Gold Rush Forensic Registry', route: '/api/mission/gold-rush', method: 'GET' },
  { id: 19, partner: 'praman', title: 'Sanctions Batch Evaluator', route: '/api/evaluator/sanctions-batch', method: 'POST' },
  { id: 20, partner: 'praman', title: 'B2B Identity Enrichment', route: '/api/miner/vendor-verify', method: 'GET' },
  { id: 21, partner: 'praman', title: 'Fraud Risk Scoring', route: '/api/miner/fraud-risk', method: 'GET' },
  { id: 22, partner: 'nvidia', title: 'AI Performance & Economics', route: '/api/mission/nvidia-eval-economics', method: 'POST' },
  { id: 23, partner: 'nvidia', title: 'NeMo / Telegraph MCP Bridge', route: '/api/mission/nvidia-nemo-bridge', method: 'POST' },
  { id: 24, partner: 'nvidia', title: 'NVIDIA NIM Specialist Provider', route: '/api/mission/nvidia-nemo-bridge', method: 'POST' },
  { id: 25, partner: 'nvidia', title: 'Commercial NIM Distribution', route: '/api/mission/nvidia-eval-economics', method: 'POST' },
  { id: 26, partner: 'nvidia', title: 'Industrial Predictive Maintenance', route: '/api/mission/nvidia-industrial', method: 'POST' },
  { id: 27, partner: 'nvidia', title: 'Industrial Visual Inspection', route: '/api/mission/nvidia-industrial', method: 'POST' },
  { id: 28, partner: 'nvidia', title: 'Physical AI & Autonomous Mission', route: '/api/mission/nvidia-industrial', method: 'POST' },
  { id: 29, partner: 'tencent', title: 'Enterprise Intelligence Marketplace', route: '/api/mission/tencent-marketplace', method: 'POST' },
  { id: 30, partner: 'tencent', title: 'Enterprise Customer Resolution', route: '/api/mission/tencent-suite', method: 'POST' },
  { id: 31, partner: 'tencent', title: 'Insurance Claims Investigation', route: '/api/mission/tencent-suite', method: 'POST' },
  { id: 32, partner: 'tencent', title: 'Hunyuan Intelligence Distribution', route: '/api/mission/tencent-suite', method: 'POST' },
  { id: 33, partner: 'tencent', title: 'Enterprise Security Operations', route: '/api/mission/tencent-suite', method: 'POST' },
  { id: 34, partner: 'bytedance', title: 'Coze Intelligence Marketplace', route: '/api/mission/bytedance-suite', method: 'POST' },
  { id: 35, partner: 'bytedance', title: 'International Merchant Intel', route: '/api/mission/bytedance-suite', method: 'POST' },
  { id: 36, partner: 'bytedance', title: 'Commercial Media Localisation', route: '/api/mission/bytedance-suite', method: 'POST' },
  { id: 37, partner: 'bytedance', title: 'Advertising Performance Intel', route: '/api/mission/bytedance-campaign', method: 'POST' },
  { id: 38, partner: 'bytedance', title: 'Seed & ModelArk Distribution', route: '/api/mission/bytedance-monitor', method: 'POST' },
  { id: 39, partner: 'statseeker', title: 'Retail Network SLA Template', route: '/api/mission/statseeker-network', method: 'POST', missionRoute: '/api/mission/statseeker-network' },
  { id: 40, partner: 'statseeker', title: 'Pharmacy Cold-Chain Template', route: '/api/mission/statseeker-network', method: 'POST', missionRoute: '/api/mission/statseeker-network' },
  { id: 41, partner: 'statseeker', title: 'Outage Root Cause Analysis', route: '/api/mission/statseeker-network', method: 'POST', missionRoute: '/api/mission/statseeker-network' },
  { id: 42, partner: 'statseeker', title: 'Server Uptime Monitor', route: '/api/miner/server-uptime', method: 'GET' },
  { id: 43, partner: 'statseeker', title: 'Weather Forecast Operations', route: '/api/miner/weather-forecast', method: 'GET' },
  { id: 44, partner: 'statseeker', title: 'SLA Credit Audit', route: '/api/mission/statseeker-network', method: 'POST', missionRoute: '/api/mission/statseeker-network' },
  { id: 45, partner: 'ethereum', title: 'Validator Staking Assurance', route: '/api/mission/p2p-staking-assurance', method: 'POST' },
  { id: 46, partner: 'ethereum', title: 'Gas Price Oracle', route: '/api/miner/gas-price', method: 'GET' },
  { id: 47, partner: 'ethereum', title: 'TVL Attestation Lookup', route: '/api/miner/tvl-lookup', method: 'GET' },
  { id: 48, partner: 'ethereum', title: 'Crypto Yield Rate', route: '/api/miner/crypto-yield', method: 'GET' },
  { id: 49, partner: 'ethereum', title: 'Multi-RPC Assurance', route: '/api/mission/p2p-staking-assurance', method: 'POST' },
  { id: 50, partner: 'ethereum', title: 'Asset Reserve Attestation', route: '/api/miner/asset-reserve', method: 'GET' },
  { id: 51, partner: 'ethereum', title: 'Stablecoin Treasury Posture', route: '/api/mission/ethereum-suite', method: 'POST' },
  { id: 52, partner: 'ethereum', title: 'RWA Supply Attestation', route: '/api/mission/ethereum-suite', method: 'POST' },
  { id: 53, partner: 'ethereum', title: 'On-Chain Wallet Balance', route: '/api/miner/wallet-balance', method: 'GET' },
  { id: 54, partner: 'ethereum', title: 'Cross-Chain Commerce Bridge', route: '/api/mission/ethereum-suite', method: 'POST' },
  { id: 55, partner: 'praman', title: 'Autonomous ACP Supply Chains', route: '/api/mission/diligence-pack', method: 'GET' },
  { id: 56, partner: 'praman', title: 'Recurring ACP Intelligence', route: '/api/miner/arbitrate', method: 'POST' },
  { id: 57, partner: 'praman', title: 'Minds & Portfolio Intelligence', route: '/api/business', method: 'GET' },
  { id: 58, partner: 'alibaba', title: 'Cross-Border Landed Cost', route: '/api/mission/alibaba-landed-cost', method: 'POST' }
];

export const COMMERCIAL_USE_CASES = RAW_CATALOG.map((row) => ({
  ...row,
  partnerLabel: PARTNER_META[row.partner] || row.partner,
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
    mcpUrl: 'https://praman-desk.vercel.app/api/mcp',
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
    return withMeta(
      {
        note: 'Composite #01/#03 — prefer POST /api/mission/tencent-assurance for full two-stage flow',
        stage02Monitor: await runTencentContinuousMonitor(params),
        stage03: await verifyEnterpriseAgentOutput(params, deps)
      },
      1,
      '/api/mission/tencent-assurance'
    );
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
    if (ucId === 23 || m === 'nemo') {
      return withMeta(await runNvidiaNemoBridge(params, deps), 23, '/api/mission/nvidia-nemo-bridge');
    }
    return withMeta(await runNvidiaPerformanceEconomics(params, deps), 22, '/api/mission/nvidia-eval-economics');
  }

  if (p === 'statseeker' || (ucId >= 39 && ucId <= 44)) {
    const statParams = { ...params, mode: params.mode || (ucId === 44 ? 'sla_credit' : ucId === 41 ? 'root_cause' : ucId === 40 ? 'pharmacy' : 'retail') };
    return withMeta(await runStatseekerNetworkMission(statParams), ucId || 39, '/api/mission/statseeker-network');
  }

  if (p === 'ethereum' || (ucId >= 45 && ucId <= 54)) {
    if (ucId === 49 || m === 'multi_rpc') {
      return withMeta(await runP2pStakingAssurance({ ...params, mode: 'multi_rpc' }), 49, '/api/mission/p2p-staking-assurance');
    }
    if (ucId >= 45 && ucId <= 48) {
      return withMeta(await runP2pStakingAssurance(params), ucId, '/api/mission/p2p-staking-assurance');
    }
    const suiteMode = ucId === 51 ? 'treasury' : ucId === 52 ? 'rwa' : ucId === 54 ? 'cross_chain' : params.mode || 'full';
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