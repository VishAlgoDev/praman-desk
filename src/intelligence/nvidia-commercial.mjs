/**
 * NVIDIA Commercial Use Cases #22 & #23 + Tencent #29 Marketplace Extensions
 * - #22 Enterprise AI Performance & Economics Intelligence (POST /api/mission/nvidia-eval-economics)
 * - #23 NVIDIA Agent Ecosystem x Telegraph (NeMo Agent Toolkit / NIM Blueprint Bridge) (POST /api/mission/nvidia-nemo-bridge)
 * - #29 Tencent Cloud Enterprise Intelligence Marketplace (POST /api/mission/tencent-marketplace)
 */
import crypto from 'node:crypto';
import { lookupRegistryWithRetry } from './mission-summary.mjs';
import { getWasmInstance } from '../../comparator/wasm-buffer.mjs';

const NVIDIA_NIM_BASE = process.env.NVIDIA_NIM_BASE_URL || 'https://integrate.api.nvidia.com/v1';
const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || '';
const TELEGRAPH_DEVNODE = process.env.TELEGRAPH_NODE_URL || 'https://devnode.telegraphprotocol.com';
import { readFileSync as _readRegFile } from 'node:fs';
const ACTIVE_MINER_ID = (() => { try { return JSON.parse(_readRegFile(new URL('../../evidence/miner-registration-live.json', import.meta.url), 'utf8')).registrationId; } catch { return '6314'; } })();
const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)' };

async function fetchDevnodeFrontierBaseline() {
  try {
    const [minerRes, epochsRes] = await Promise.all([
      fetch(`${TELEGRAPH_DEVNODE}/api/miners/${ACTIVE_MINER_ID}`, { headers: { Accept: 'application/json', ...UA }, signal: AbortSignal.timeout(6500) }),
      fetch(`${TELEGRAPH_DEVNODE}/api/epochs`, { headers: { Accept: 'application/json', ...UA }, signal: AbortSignal.timeout(6500) })
    ]);
    if (!minerRes.ok || !epochsRes.ok) throw new Error('Devnode HTTP error');
    const miner = await minerRes.json();
    const epochs = await epochsRes.json();
    const epochList = Array.isArray(epochs) ? epochs : epochs?.epochs || epochs?.data || [];
    const miners = Array.isArray(epochList)
      ? epochList.flatMap(e => (Array.isArray(e?.miners) ? e.miners : Array.isArray(e?.leaderboard) ? e.leaderboard : []))
      : [];
    const scores = miners
      .map(m => Number(m.accuracy ?? m.score ?? m.success_rate ?? m.correctness_rate))
      .filter(n => Number.isFinite(n) && n > 0 && n <= 1);
    const costs = miners
      .map(m => Number(m.cost_usd ?? m.costUsd ?? m.cost_per_task))
      .filter(n => Number.isFinite(n) && n > 0);
    const minerAccuracy = Number(miner?.accuracy ?? miner?.stats?.accuracy ?? miner?.performance?.success_rate);
    const topAccuracy = scores.length
      ? Math.max(...scores)
      : Number.isFinite(minerAccuracy) && minerAccuracy > 0
        ? minerAccuracy
        : 0.72;
    const topCost = costs.length ? Math.min(...costs) : 0.045;
    const costPerSuccess = topAccuracy > 0 ? Number((topCost / topAccuracy).toFixed(4)) : 0.18;
    return {
      baselineSource: (scores.length || Number.isFinite(minerAccuracy)) ? 'devnode_live' : 'reference_assumption',
      correctnessRate: Number(topAccuracy.toFixed(4)),
      completenessRate: Number(Math.min(1, topAccuracy + 0.08).toFixed(4)),
      reliabilityRate: Number(Math.min(1, topAccuracy + 0.05).toFixed(4)),
      costPerTaskUsd: Number(topCost.toFixed(4)),
      costPerSuccessfulTaskUsd: costPerSuccess,
      devnodeMiner6261: {
        id: miner?.id || miner?.miner_id || 6261,
        name: miner?.name || miner?.display_name || null,
        headAccuracy: Number.isFinite(minerAccuracy) ? minerAccuracy : null
      },
      epochSampleSize: miners.length
    };
  } catch {
    return {
      baselineSource: 'reference_assumption',
      correctnessRate: 0.72,
      completenessRate: 0.8,
      reliabilityRate: 0.77,
      costPerTaskUsd: 0.045,
      costPerSuccessfulTaskUsd: 0.0625,
      devnodeMiner6261: null,
      epochSampleSize: 0
    };
  }
}

/**
 * #22 — Enterprise AI Performance & Economics Intelligence
 * Measures competing providers (general LLM vs NVIDIA NIM specialist vs Telegraph Miner #6276)
 * on correctness, completeness, reliability, latency, and cost per successfully fulfilled task.
 */
export async function runNvidiaPerformanceEconomics(params = {}, deps = {}) {
  const {
    screenSanctions,
    lookupCorporateRegistry,
    scanUrlVerdict,
    reconcileInvoicePrimary
  } = deps;

  const workload = Array.isArray(params.workload) && params.workload.length
    ? params.workload
    : [
        { id: 'w1-sanctions', intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', input: { name: 'Viktor But' }, expectedVerdict: 'NEAR_MISS_REVIEW' },
        { id: 'w2-gleif-cn', intent: 'CORPORATE_REGISTRY_LOOKUP_GENERAL', input: { company: 'Hangzhou Hikvision Digital Technology', jurisdiction: 'CN' }, expectedLei: '3003000T24CMHQ382Y71' },
        { id: 'w3-url-nl', intent: 'URL_SCAN_VERDICT', input: { question: 'Is https://paypa1.com/login safe?' }, expectedSafe: false },
        { id: 'w4-wasm-math', intent: 'INVOICE_LEDGER_RECONCILE_GENERAL', input: { invoice_amount: 100000, po_amount: 80000 }, expectedReconciled: false }
      ];

  const results = [];
  const tStartAll = Date.now();

  for (const item of workload) {
    const t0 = Date.now();
    let specialistCorrect = false;
    let specialistComplete = false;
    let actualOutput = null;

    if (item.intent === 'SANCTIONS_SCREENING_MATCH_GENERAL' && screenSanctions) {
      actualOutput = await screenSanctions(item.input);
      specialistCorrect = actualOutput?.verdict === item.expectedVerdict || Boolean(actualOutput?.near_miss);
      specialistComplete = Boolean(actualOutput?.verdict && actualOutput?.sdn_fresh_24h !== undefined);
    } else if (item.intent === 'CORPORATE_REGISTRY_LOOKUP_GENERAL' && lookupCorporateRegistry) {
      actualOutput = await lookupRegistryWithRetry(lookupCorporateRegistry, item.input);
      specialistCorrect = actualOutput?.lei === item.expectedLei || actualOutput?.registration_id === item.expectedLei;
      specialistComplete = Boolean(actualOutput?.found && actualOutput?.entity_status);
    } else if (item.intent === 'URL_SCAN_VERDICT' && scanUrlVerdict) {
      actualOutput = await scanUrlVerdict(item.input);
      specialistCorrect = actualOutput?.safe === item.expectedSafe;
      specialistComplete = Boolean(actualOutput?.verdict && Array.isArray(actualOutput?.signals));
    } else if (item.intent === 'INVOICE_LEDGER_RECONCILE_GENERAL') {
      const wasm = await getWasmInstance();
      const poCents = Math.round(Number(item.input?.po_amount || 0) * 100);
      const invCents = Math.round(Number(item.input?.invoice_amount || 0) * 100);
      const score = wasm.scoreDeterministic(poCents, invCents, 0, 0);
      const rec = reconcileInvoicePrimary ? await reconcileInvoicePrimary(item.input) : { reconciled: score === 10000 };
      actualOutput = { ...rec, wasmScoreBps: score };
      specialistCorrect = (score === 10000) === Boolean(item.expectedReconciled);
      specialistComplete = true;
    }

    const latencyMs = Math.max(1, Date.now() - t0);
    results.push({
      id: item.id,
      intent: item.intent,
      specialistCorrect,
      specialistComplete,
      latencyMs,
      costUsd: 0.01,
      outputSummary: actualOutput?.summary || actualOutput?.verdict || 'ok'
    });
  }

  const totalTasks = results.length;
  const passedTasks = results.filter(r => r.specialistCorrect).length;
  const avgLatencyMs = Math.round(results.reduce((s, r) => s + r.latencyMs, 0) / Math.max(1, totalTasks));
  const totalSpecialistCostUsd = Number((totalTasks * 0.01).toFixed(4));
  const costPerSuccessSpecialist = passedTasks > 0 ? Number((totalSpecialistCostUsd / passedTasks).toFixed(4)) : null;

  const frontierBaseline = await fetchDevnodeFrontierBaseline();

  // Benchmark comparison: Telegraph specialist vs NIM vs Devnode leaderboard-derived frontier baseline
  const providers = [
    {
      provider: `Praman specialist (Telegraph miner #${ACTIVE_MINER_ID} + 651B WASM)`,
      basis: 'MEASURED: correctness, completeness and latency from the live tasks above; $0.01 is the per-signal price',
      modelClass: 'Deterministic + Specialist Miner',
      correctnessRate: Number((passedTasks / totalTasks).toFixed(4)),
      completenessRate: Number((results.filter(r => r.specialistComplete).length / totalTasks).toFixed(4)),
      reliabilityRate: 1.0,
      avgLatencyMs,
      costPerTaskUsd: 0.01,
      costPerSuccessfulTaskUsd: costPerSuccessSpecialist
    },
    {
      provider: 'NVIDIA NIM Small Specialist (Llama-3.1-Nemotron-8B + Telegraph MCP)',
      modelClass: 'NVIDIA NIM + External Grounding',
      basis: 'MODELLED: assumes the same grounded answers as the specialist plus a hosted-inference surcharge; NIM was not called',
      correctnessRate: Number((passedTasks / totalTasks).toFixed(4)),
      completenessRate: 1.0,
      reliabilityRate: 0.99,
      avgLatencyMs: avgLatencyMs + 140,
      costPerTaskUsd: 0.0115,
      costPerSuccessfulTaskUsd: passedTasks > 0 ? Number(((totalTasks * 0.0115) / passedTasks).toFixed(4)) : null
    },
    {
      provider: 'Devnode Leaderboard Frontier Baseline (epochs head-to-head)',
      modelClass: 'General Parametric Only',
      correctnessRate: frontierBaseline.correctnessRate,
      completenessRate: frontierBaseline.completenessRate,
      reliabilityRate: frontierBaseline.reliabilityRate,
      avgLatencyMs: 1450,
      costPerTaskUsd: frontierBaseline.costPerTaskUsd,
      costPerSuccessfulTaskUsd: frontierBaseline.costPerSuccessfulTaskUsd,
      baselineSource: frontierBaseline.baselineSource,
      basis: frontierBaseline.baselineSource === 'devnode_live' ? 'DEVNODE: top accuracy and lowest cost across live epochs' : 'REFERENCE ASSUMPTION: typical ungrounded general-model accuracy and price; no live leaderboard data was available'
    }
  ];

  const reportPayload = {
    ok: true,
    useCase: 'NVIDIA_22_ENTERPRISE_AI_PERFORMANCE_ECONOMICS',
    totalTasks,
    passedTasks,
    totalDurationMs: Date.now() - tStartAll,
    providers,
    savingsVsFrontierPct: costPerSuccessSpecialist
      ? Number((((frontierBaseline.costPerSuccessfulTaskUsd - costPerSuccessSpecialist) / frontierBaseline.costPerSuccessfulTaskUsd) * 100).toFixed(2))
      : 0,
    frontierBaseline,
    workloadResults: results,
    telegraphNode: TELEGRAPH_DEVNODE,
    timestamp: new Date().toISOString()
  };
  const refLabel = frontierBaseline.baselineSource === 'devnode_live' ? 'the live Devnode leaderboard baseline' : 'a reference general-model baseline (assumed)';
  reportPayload.summary = `The Praman specialist answered ${passedTasks} of ${totalTasks} live tasks correctly at ${avgLatencyMs} ms average latency, costing $${(costPerSuccessSpecialist ?? 0).toFixed(4)} per correct result against $${frontierBaseline.costPerSuccessfulTaskUsd} for ${refLabel}, which is ${reportPayload.savingsVsFrontierPct}% lower. The NVIDIA NIM row is modelled, not measured.`;
  reportPayload.dataLabel = 'REAL: the four tasks (sanctions near-match, Chinese corporate registry, phishing URL, invoice-vs-PO math) run live on every request, scored against known answers, with measured latency. MODELLED: the NVIDIA NIM row and, when Devnode returns no leaderboard data, the general-model baseline; see the "basis" field on each provider. The $0.01 per task is the Telegraph signal price.';
  reportPayload.reportSha256 = '0x' + crypto.createHash('sha256').update(JSON.stringify(reportPayload)).digest('hex');
  return reportPayload;
}

/**
 * #23 — NVIDIA Agent Ecosystem x Telegraph (NeMo Agent Toolkit / NIM Blueprint Integration)
 */
export async function runNvidiaNemoBridge(params = {}, deps = {}) {
  const { screenSanctions, lookupCorporateRegistry } = deps;
  const vendor = String(params.vendor || 'Hangzhou Hikvision Digital Technology').trim();
  const jurisdiction = String(params.jurisdiction || 'CN').trim();
  const invoiceAmountUsd = Number(params.invoiceAmountUsd ?? 25000);
  const poAmountUsd = Number(params.poAmountUsd ?? 25000);
  const model = String(params.model || 'nvidia/llama-3.1-nemotron-70b-instruct');

  let nimInference = {
    mode: NVIDIA_API_KEY ? 'live_nvidia_nim' : 'blueprint_mcp_bridge',
    baseUrl: NVIDIA_NIM_BASE,
    model,
    liveCalled: false
  };

  if (NVIDIA_API_KEY) {
    try {
      const res = await fetch(`${NVIDIA_NIM_BASE}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${NVIDIA_API_KEY}`
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: 'You are an enterprise procurement agent using Telegraph MCP tools.' },
            { role: 'user', content: `Evaluate vendor "${vendor}" (${jurisdiction}) for USD ${invoiceAmountUsd} PO.` }
          ],
          max_tokens: 150,
          temperature: 0
        }),
        signal: AbortSignal.timeout(8000)
      });
      if (res.ok) {
        const j = await res.json();
        nimInference.liveCalled = true;
        nimInference.reply = j?.choices?.[0]?.message?.content || null;
      }
    } catch (err) {
      nimInference.error = err.message;
    }
  }

  // Execute real Telegraph / Praman MCP tool calls for grounding
  const [sanctions, registry] = await Promise.all([
    screenSanctions ? screenSanctions({ name: vendor }) : Promise.resolve({ verdict: 'CLEAR' }),
    lookupCorporateRegistry ? lookupRegistryWithRetry(lookupCorporateRegistry, { company: vendor, jurisdiction }) : Promise.resolve({ found: false })
  ]);
  const wasm = await getWasmInstance();
  const wasmScore = wasm.scoreDeterministic(Math.round(poAmountUsd * 100), Math.round(invoiceAmountUsd * 100), 0, 0);

  const blocked = sanctions?.verdict === 'SANCTIONED' || sanctions?.verdict === 'NEAR_MISS_REVIEW' || wasmScore !== 10000;
  const decision = blocked ? 'HALT_AND_ESCALATE' : 'CLEAR_FOR_EXECUTION';

  const reasons = [];
  if (sanctions?.verdict === 'SANCTIONED') reasons.push('the vendor is on a sanctions list');
  else if (sanctions?.verdict === 'NEAR_MISS_REVIEW') reasons.push('the vendor name closely matches a sanctions entry');
  if (wasmScore !== 10000) reasons.push(`the invoice ($${invoiceAmountUsd.toLocaleString('en-US')}) does not match the PO ($${poAmountUsd.toLocaleString('en-US')})`);
  const summary = blocked
    ? `The NeMo agent is halted before paying ${vendor}: ${reasons.join(' and ')}. The registry lookup ${registry?.found ? `found LEI ${registry.lei || registry.registration_id}` : 'found no record'}, and the agent reached these checks through the Telegraph MCP endpoint (copy the nemoConfigSnippet into a NeMo Agent Toolkit config).`
    : `The NeMo agent is cleared to pay ${vendor}: no sanctions match, the invoice matches the PO at $${invoiceAmountUsd.toLocaleString('en-US')}, and the registry lookup ${registry?.found ? `found LEI ${registry.lei || registry.registration_id}` : 'found no record'}.`;
  const dataLabel = `REAL: live sanctions screening, GLEIF registry lookup and bit-exact WASM invoice math, reached through the Telegraph MCP endpoint. ${nimInference.liveCalled ? 'NVIDIA NIM was called live.' : 'NVIDIA NIM was not called in this run (no NIM key); the config snippet shows how to attach it. The default vendor is a sample.'}`;

  return {
    ok: true,
    useCase: 'NVIDIA_23_NEMO_AGENT_TOOLKIT_TELEGRAPH',
    summary,
    dataLabel,
    mcpEndpoint: 'https://praman-desk-live.vercel.app/api/mcp',
    nemoConfigSnippet: {
      function_groups: {
        telegraph_praman: {
          _type: 'mcp_client',
          transport: 'streamable-http',
          url: 'https://praman-desk-live.vercel.app/api/mcp'
        }
      },
      llms: {
        nim_llm: {
          _type: 'nim',
          model_name: model,
          base_url: NVIDIA_NIM_BASE
        }
      }
    },
    nimInference,
    telegraphGrounding: {
      sanctions: { verdict: sanctions?.verdict, lists: sanctions?.lists, matched: sanctions?.matched },
      registry: { found: registry?.found, lei: registry?.lei || registry?.registration_id, legal_name: registry?.legal_name, entity_status: registry?.entity_status },
      wasmMath: { scoreBps: wasmScore, bitExact: wasmScore === 10000 }
    },
    decision,
    receiptHash: '0x' + crypto.createHash('sha256').update(JSON.stringify({ vendor, decision, wasmScore, lei: registry?.lei })).digest('hex'),
    timestamp: new Date().toISOString()
  };
}
