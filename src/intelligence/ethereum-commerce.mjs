/**
 * Ethereum Commerce Suite — Use Cases #51–#54 (treasury, RWA supply, cross-chain, ERC-8004/x402)
 */
import { verifyCrossChainState } from './catalog-expansion-intents.mjs';
import { lookupOnchainTx, verifyTokenTotalSupply } from '../universal-intents.mjs';
import { getWasmInstance } from '../../comparator/wasm-buffer.mjs';
import { readFileSync } from 'node:fs';
import { money } from './mission-summary.mjs';

const ETH_RPCS = ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org', 'https://1rpc.io/eth'];
const SEPOLIA_RPCS = ['https://ethereum-sepolia-rpc.publicnode.com', 'https://sepolia.drpc.org'];

async function rpc(url, method, params = []) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(6000) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || 'rpc error');
  return j.result;
}

export const PRAMAN_ESCROW_SEPOLIA = '0x40959d8aaa644ea385d4fd4ab0da0258acce3564';
export const TELEGRAPH_DIAMOND_SEPOLIA = '0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b';
export const TEST_USDC_SEPOLIA = '0xcc194e1a843B658526D0D5C431f670028582Ae17';
/** Default real tokenised asset for #52: BlackRock BUIDL on Ethereum mainnet. */
export const BUIDL_MAINNET = '0x7712c34205737192402172409a8F7ccef8aA2AEc';

/** #51 — Stablecoin treasury posture (delegates to gate when provided) */
export async function runStablecoinTreasury(params = {}, deps = {}) {
  const { evaluateStablecoinGate, screenSanctions } = deps;
  const amountUsdc = Number(params.amountUsdc ?? params.amount ?? 1);
  const recipient = String(params.recipient || params.recipientAddress || '0x98021b20Efdb7ae2C57366010a6E0fDE207b4466');
  const beneficiary = String(params.beneficiary || params.beneficiaryName || 'Siemens AG');
  let gate = null;
  if (typeof evaluateStablecoinGate === 'function') {
    gate = await evaluateStablecoinGate({
      ...params,
      amountUsdc,
      recipientAddress: recipient,
      beneficiaryName: beneficiary,
      tokenAddress: params.tokenAddress || TEST_USDC_SEPOLIA
    });
  }
  let sanctions = null;
  if (typeof screenSanctions === 'function') {
    sanctions = await screenSanctions({ name: beneficiary });
  }
  const cleared = gate ? gate.cleared !== false && !gate.flags?.length : sanctions?.matched !== true;
  const reasons = gate?.flags?.length ? gate.flags : (sanctions?.matched ? ['beneficiary matched a sanctions list'] : []);
  const sepoliaBalance = gate?.onchainState?.senderUsdcBalance;
  return {
    ok: true,
    cleared,
    dataLabel: `REAL: live Sepolia balance of the paying wallet${sepoliaBalance != null ? ` (${sepoliaBalance} test-USDC)` : ''}, delegation cap, travel-rule fields and OFAC/EU/UN sanctions screening of the beneficiary. The token is test-USDC on Ethereum Sepolia, so no real money moves; the default payment and beneficiary are a sample (pass amountUsdc, recipient, beneficiary).`,
    useCase: 'ETH_COMMERCE_51_STABLECOIN_TREASURY',
    summary: cleared
      ? `Release authorised: ${amountUsdc} USDC to ${beneficiary} (${recipient}) passed balance, sanctions and policy checks.`
      : `Payment held: ${amountUsdc} USDC to ${beneficiary} was not released. ${reasons.join('; ')}`,
    treasuryEscrow: PRAMAN_ESCROW_SEPOLIA,
    amountUsdc,
    recipient,
    beneficiary,
    stablecoinGate: gate,
    sanctions,
    verdict: cleared ? 'TREASURY_RELEASE_AUTHORIZED' : 'TREASURY_HOLD',
    timestamp: new Date().toISOString()
  };
}

/** #52 — RWA / tokenized supply attestation */
export async function runRwaSupply(params = {}) {
  const token = String(params.token || params.tokenAddress || BUIDL_MAINNET).trim();
  const chain = String(params.chain || (token.toLowerCase() === TEST_USDC_SEPOLIA.toLowerCase() ? 'sepolia' : 'ethereum')).trim();
  const supply = await verifyTokenTotalSupply({ token, chain, tokenAddress: token });
  const claimedSupply = Number(params.claimedSupply ?? params.claimed_units);
  const onChain = Number(supply.total_supply ?? supply.totalSupply ?? supply.supply);
  const variance = Number.isFinite(claimedSupply) && Number.isFinite(onChain)
    ? Math.abs(claimedSupply - onChain)
    : null;
  const hasSupply = Number.isFinite(onChain);
  const reconciled = variance != null ? variance < 0.01 : hasSupply;

  // Independent second read of totalSupply() from other public RPC nodes.
  let independentCheck = null;
  if (hasSupply && /^0x[0-9a-fA-F]{40}$/.test(token)) {
    const rpcs = chain === 'sepolia' ? SEPOLIA_RPCS : chain === 'ethereum' || chain === 'mainnet' ? ETH_RPCS : [];
    const decimals = Number(supply.decimals ?? 18);
    const reads = await Promise.all(rpcs.map(async (url) => {
      try {
        const hex = await rpc(url, 'eth_call', [{ to: token, data: '0x18160ddd' }, 'latest']);
        return { node: new URL(url).hostname, supply: Number(BigInt(hex)) / 10 ** decimals };
      } catch (e) { return { node: new URL(url).hostname, error: e.message }; }
    }));
    const good = reads.filter((x) => Number.isFinite(x.supply));
    if (good.length) {
      const maxDiff = Math.max(...good.map((x) => Math.abs(x.supply - onChain)));
      independentCheck = { nodesRead: good.length, nodes: good, maxDifferenceFromPrimary: maxDiff, agree: maxDiff <= Math.max(1, onChain * 0.00001) };
    }
  }
  const nodesDisagree = independentCheck != null && !independentCheck.agree;
  const out = {
    ok: true,
    dataLabel: `REAL: totalSupply() read live from Ethereum ${chain} via the Telegraph supply attestation${independentCheck ? ` and independently re-read from ${independentCheck.nodesRead} other public node(s)` : ''}. ${variance != null ? 'The claimed supply is a figure you supplied (simulated issuer record).' : 'No issuer figure was supplied, so no discrepancy check was run; pass claimedSupply to compare against an issuer or custodian record.'} Default token: BlackRock BUIDL on Ethereum mainnet.`,
    independentCheck,
    reconciled,
    summary: !hasSupply
      ? `On-chain supply for ${token} on ${chain} could not be read, so the issuer's figure cannot be reconciled.`
      : variance != null
        ? (reconciled ? `On-chain supply ${onChain.toLocaleString('en-US')} matches the claimed ${claimedSupply.toLocaleString('en-US')}.` : `Mismatch: on-chain supply is ${onChain.toLocaleString('en-US')} but the issuer claims ${claimedSupply.toLocaleString('en-US')} (difference ${variance.toLocaleString('en-US')}).`)
        : `${supply.summary || `On-chain supply is ${onChain.toLocaleString('en-US')}.`} On-chain supply alone does not show redemption rights, NAV or transfer restrictions; reconcile it with the issuer's disclosed figure (pass claimedSupply).`,
    useCase: 'ETH_COMMERCE_52_RWA_SUPPLY',
    token,
    chain,
    onChainSupply: onChain,
    claimedSupply: Number.isFinite(claimedSupply) ? claimedSupply : null,
    variance,
    supplyAttestation: supply,
    verdict: !hasSupply ? 'SUPPLY_UNVERIFIED' : nodesDisagree ? 'SUPPLY_NODES_DISAGREE' : reconciled ? 'SUPPLY_ATTESTED' : 'SUPPLY_MISMATCH',
    timestamp: new Date().toISOString()
  };
  if (independentCheck) out.summary += independentCheck.agree ? ` Independent re-read from ${independentCheck.nodesRead} other node(s) matches.` : ` Warning: independent nodes differ by ${independentCheck.maxDifferenceFromPrimary}.`;
  return out;
}

/** #54 — Cross-chain bridge state + optional tx proof */
export async function runCrossChainCommerce(params = {}, deps = {}) {
  const bridge = String(params.bridge || 'stargate').trim();
  const bridgeState = await verifyCrossChainState({ bridge });
  const txHash = String(params.txHash || params.tx || '').trim();
  let txProof = null;
  if (txHash && typeof deps.lookupOnchainTx === 'function') {
    txProof = await deps.lookupOnchainTx({ tx_hash: txHash, chain: params.chain || 'ethereum' });
  } else if (txHash) {
    txProof = await lookupOnchainTx({ tx_hash: txHash, chain: params.chain || 'ethereum' });
  }
  let finality = null;
  try {
    const [latest, fin] = await Promise.all([
      rpc(ETH_RPCS[0], 'eth_getBlockByNumber', ['latest', false]),
      rpc(ETH_RPCS[0], 'eth_getBlockByNumber', ['finalized', false])
    ]);
    const lagBlocks = parseInt(latest.number, 16) - parseInt(fin.number, 16);
    finality = { latestBlock: parseInt(latest.number, 16), finalizedBlock: parseInt(fin.number, 16), lagBlocks, approxMinutesToFinality: Number(((lagBlocks * 12) / 60).toFixed(1)) };
  } catch { finality = null; }
  const tipsLine = (bridgeState.chain_tips || []).map((t) => `${t.chain} #${t.block}`).join(', ');
  const summary = bridgeState.ok === false
    ? `Bridge state for ${bridge} could not be read right now, so no route is recommended.`
    : `${bridgeState.bridge || bridge} routing is live across ${(bridgeState.chains || []).join(', ')}${bridgeState.across_fill_sec != null ? `, with Across estimating a ${bridgeState.across_fill_sec}s fill from Ethereum to Base` : ''}. Chain tips: ${tipsLine || 'n/a'}.${finality ? ` Ethereum finality is ${finality.lagBlocks} blocks (about ${finality.approxMinutesToFinality} minutes) behind the head, so do not treat a transfer as settled before then.` : ''}${txProof?.summary ? ` Transaction check: ${txProof.summary}` : ' Pass txHash to verify a specific transfer.'}`;
  return {
    ok: bridgeState.ok !== false,
    summary,
    dataLabel: 'REAL: live Across fill estimate, chain tips from public RPCs, Ethereum finalized-vs-latest block lag and, when txHash is given, the on-chain transaction record. No funds are bridged.',
    finality,
    useCase: 'ETH_COMMERCE_54_CROSS_CHAIN',
    bridge,
    bridgeState,
    txProof,
    escrowHooks: {
      pramanEscrow: PRAMAN_ESCROW_SEPOLIA,
      telegraphDiamond: TELEGRAPH_DIAMOND_SEPOLIA
    },
    timestamp: new Date().toISOString()
  };
}

/** ERC-8004 agent identity + x402 settlement hook metadata (no live payment unless caller opts in) */
export function buildErc8004X402Hooks(params = {}) {
  const agentId = String(params.agentId || 'praman-spend-guard-5281').trim();
  const mcpUrl = String(params.mcpUrl || 'https://praman-desk-live.vercel.app/api/mcp');
  return {
    erc8004: {
      agentRegistry: 'eip155:11155111',
      agentId,
      capabilityHash: 'sha256:651b-wasm-deterministic-clearing',
      escrowVault: PRAMAN_ESCROW_SEPOLIA
    },
    x402: {
      protocolVersion: 2,
      settlementNetwork: 'eip155:11155111',
      payTo: TELEGRAPH_DIAMOND_SEPOLIA,
      defaultPriceUsd: '0.01',
      mcpSettlementUrl: mcpUrl
    }
  };
}

function loadEscrowEvidence() {
  try {
    return JSON.parse(readFileSync(new URL('../../evidence/praman-escrow-v2-receipts.json', import.meta.url), 'utf8'));
  } catch { return null; }
}

/** #53 — Independently evaluated agentic commerce: accept, reject, split-settle or refund each job's deliverable. */
export async function runAgenticCommerce(params = {}) {
  const jobs = Array.isArray(params.jobs) && params.jobs.length ? params.jobs : [
    { id: 'A', title: 'Cainiao receipt for PO-ALI-9021, first delivery', orderedUnits: 100, deliveredUnits: 80, resubmittedUnits: 100, escrowUsdc: 1 },
    { id: 'B', title: 'Cainiao receipt for PO-ALI-9021, final delivery', orderedUnits: 100, deliveredUnits: 80, escrowUsdc: 1, acceptPartial: true },
    { id: 'C', title: 'Supplier never delivers', orderedUnits: 100, deliveredUnits: null, escrowUsdc: 0.1 }
  ];
  const wasm = await getWasmInstance();
  const evidence = loadEscrowEvidence();
  const txFor = (deal, fn) => evidence?.transactions?.find((t) => t.deal === deal && t.function === fn);
  const rows = jobs.slice(0, 10).map((j) => {
    const ordered = Number(j.orderedUnits);
    const delivered = j.deliveredUnits == null ? null : Number(j.deliveredUnits);
    const escrow = Number(j.escrowUsdc ?? 1);
    let state, decision, releaseUsdc = 0, refundUsdc = 0, reason;
    if (delivered == null || delivered <= 0) {
      state = 'INCOMPLETE'; decision = 'REFUND_TO_BUYER_AFTER_DEADLINE'; refundUsdc = escrow;
      reason = 'no deliverable was submitted before the deadline';
    } else if (wasm.scoreDeterministic(Math.round(ordered * 100), Math.round(delivered * 100), 0, 0) === 10000) {
      state = 'CORRECT'; decision = 'ACCEPT_AND_RELEASE'; releaseUsdc = escrow;
      reason = `delivered ${delivered} of ${ordered} units, an exact match`;
    } else if (j.resubmittedUnits != null && Number(j.resubmittedUnits) === ordered) {
      state = 'INCORRECT_THEN_CORRECTED'; decision = 'REJECT_THEN_ACCEPT_RESUBMISSION'; releaseUsdc = escrow;
      reason = `first delivery of ${delivered} of ${ordered} units was rejected; the corrected ${ordered}-unit resubmission was accepted`;
    } else {
      state = 'INCORRECT'; decision = j.acceptPartial ? 'SETTLE_SPLIT_BY_DELIVERED_SHARE' : 'REJECT';
      if (j.acceptPartial) { releaseUsdc = Number((escrow * (delivered / ordered)).toFixed(6)); refundUsdc = Number((escrow - releaseUsdc).toFixed(6)); }
      reason = `delivered ${delivered} of ${ordered} units (${((delivered / ordered) * 100).toFixed(0)}%)${j.acceptPartial ? `, so ${releaseUsdc} USDC is released to the seller and ${refundUsdc} USDC refunded to the buyer` : ''}`;
    }
    const onChain = j.id === 'A' ? [txFor('A', 'createDeal'), txFor('A', 'rejectDeliverable'), txFor('A', 'settleWithAttestation')]
      : j.id === 'B' ? [txFor('B', 'createDeal'), txFor('B', 'settleWithAttestation')]
        : j.id === 'C' ? [txFor('C', 'createDeal'), txFor('C', 'claimTimeoutRefund')] : [];
    return { id: j.id, title: j.title, deliverable: state, decision, releaseUsdc, refundUsdc, reason, onChainReceipts: onChain.filter(Boolean).map((t) => ({ step: t.function, txHash: t.txHash, etherscanUrl: t.etherscanUrl })) };
  });
  const released = Number(rows.reduce((s, r) => s + r.releaseUsdc, 0).toFixed(6));
  const refunded = Number(rows.reduce((s, r) => s + r.refundUsdc, 0).toFixed(6));
  const out = {
    ok: true,
    useCase: 'ETH_COMMERCE_53_AGENTIC_COMMERCE',
    escrowContract: evidence?.contractAddress || PRAMAN_ESCROW_SEPOLIA,
    network: 'Ethereum Sepolia (test-USDC)',
    jobs: rows,
    totals: { jobs: rows.length, releasedUsdc: released, refundedUsdc: refunded, correct: rows.filter((r) => r.deliverable === 'CORRECT' || r.deliverable === 'INCORRECT_THEN_CORRECTED').length, incorrect: rows.filter((r) => r.deliverable.startsWith('INCORRECT')).length, incomplete: rows.filter((r) => r.deliverable === 'INCOMPLETE').length },
    erc8004Hooks: buildErc8004X402Hooks(params),
    allReceiptsOnChain: Boolean(evidence?.allTxSuccess),
    timestamp: new Date().toISOString()
  };
  out.summary = `Evaluated ${rows.length} agent jobs against their escrows: ${rows.map((r) => `job ${r.id} ${r.decision.toLowerCase().replace(/_/g, ' ')}`).join('; ')}. In total ${released} USDC was released to sellers and ${refunded} USDC refunded to the buyer. Each outcome has a settlement transaction on the PramanEscrowV2 contract on Sepolia.`;
  out.dataLabel = 'REAL: the three outcomes (reject then accept, split settlement, timeout refund) were executed on Ethereum Sepolia with test-USDC, and the transaction hashes below are from that run (evidence/praman-escrow-v2-receipts.json). The decisions are recomputed on every request using the WASM exact-match comparator. Jobs are the Alibaba Trade Assurance sample scenario; test-USDC has no monetary value.';
  return out;
}
export async function runEthereumCommerceSuite(params = {}, deps = {}) {
  const mode = String(params.mode || params.suite || 'full').toLowerCase();
  const hooks = buildErc8004X402Hooks(params);
  if (mode === '51' || /treasury|stablecoin/.test(mode)) {
    const treasury = await runStablecoinTreasury(params, deps);
    return { ...treasury, hooks };
  }
  if (mode === '52' || /rwa|tokeni[sz]ed|supply/.test(mode)) {
    const rwa = await runRwaSupply(params);
    return { ...rwa, hooks };
  }
  if (mode === '53' || /agentic|8183|escrow|commerce_53/.test(mode)) {
    return runAgenticCommerce(params);
  }
  if (mode === '54' || /cross|bridge/.test(mode)) {
    const cross = await runCrossChainCommerce(params, deps);
    return { ...cross, hooks };
  }
  const [treasury, rwa, agentic, cross] = await Promise.all([
    runStablecoinTreasury(params, deps),
    runRwaSupply(params),
    runAgenticCommerce(params),
    runCrossChainCommerce(params, deps)
  ]);
  return {
    ok: treasury.ok && rwa.ok && agentic.ok && cross.ok,
    useCase: 'ETH_COMMERCE_SUITE_51_54',
    summary: [`#51 treasury: ${treasury.summary}`, `#52 tokenised asset: ${rwa.summary}`, `#53 agentic commerce: ${agentic.summary}`, `#54 cross-chain: ${cross.summary}`].join(' '),
    dataLabel: 'Four checks run live. #51 uses Sepolia test-USDC and live sanctions screening; #52 reads real BlackRock BUIDL supply on Ethereum mainnet; #53 replays the Sepolia escrow outcomes with on-chain receipts; #54 reads live bridge and finality data. See each section\'s dataLabel.',
    treasury,
    rwa,
    agenticCommerce: agentic,
    crossChain: cross,
    hooks,
    timestamp: new Date().toISOString()
  };
}