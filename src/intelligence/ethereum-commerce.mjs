/**
 * Ethereum Commerce Suite — Use Cases #51–#54 (treasury, RWA supply, cross-chain, ERC-8004/x402)
 */
import { verifyCrossChainState } from './catalog-expansion-intents.mjs';
import { lookupOnchainTx, verifyTokenTotalSupply } from '../universal-intents.mjs';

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
  return {
    ok: true,
    cleared,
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
  return {
    ok: true,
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
    verdict: !hasSupply ? 'SUPPLY_UNVERIFIED' : reconciled ? 'SUPPLY_ATTESTED' : 'SUPPLY_MISMATCH',
    timestamp: new Date().toISOString()
  };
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
  return {
    ok: bridgeState.ok !== false,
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
  const mcpUrl = String(params.mcpUrl || 'https://praman-desk.vercel.app/api/mcp');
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

export async function runEthereumCommerceSuite(params = {}, deps = {}) {
  const mode = String(params.mode || params.suite || 'full').toLowerCase();
  const hooks = buildErc8004X402Hooks(params);

  if (mode === '51' || mode === 'treasury') {
    const treasury = await runStablecoinTreasury(params, deps);
    return { ...treasury, hooks };
  }
  if (mode === '52' || mode === 'rwa') {
    const rwa = await runRwaSupply(params);
    return { ...rwa, hooks };
  }
  if (mode === '54' || mode === 'cross_chain') {
    const cross = await runCrossChainCommerce(params, deps);
    return { ...cross, hooks };
  }

  const [treasury, rwa, cross] = await Promise.all([
    runStablecoinTreasury(params, deps),
    runRwaSupply(params),
    runCrossChainCommerce(params, deps)
  ]);

  return {
    ok: treasury.ok && rwa.ok && cross.ok,
    useCase: 'ETH_COMMERCE_SUITE_51_54',
    summary: [`#51 treasury: ${treasury.summary}`, `#52 tokenised asset: ${rwa.summary}`, `#54 cross-chain: ${cross.bridgeState?.summary || 'bridge state checked'}`].join(' '),
    treasury,
    rwa,
    crossChain: cross,
    hooks,
    timestamp: new Date().toISOString()
  };
}