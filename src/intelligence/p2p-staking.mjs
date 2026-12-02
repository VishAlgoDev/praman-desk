/**
 * P2P Staking Assurance — Commercial Use Cases #45–#49
 * Multi-RPC consensus, validator performance via beaconcha.in.
 */
import { verifyValidatorPerformance, verifyCrossChainState } from './catalog-expansion-intents.mjs';

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk.vercel.app)' };
const FETCH_MS = 6000;

const SEPOLIA_RPCS = [
  'https://ethereum-sepolia-rpc.publicnode.com',
  'https://sepolia.drpc.org',
  'https://1rpc.io/sepolia',
  'https://sepolia.gateway.tenderly.co',
  'https://gateway.tenderly.co/public/sepolia',
  'https://rpc2.sepolia.org'
];

const ETHEREUM_RPCS = [
  'https://ethereum-rpc.publicnode.com',
  'https://eth.drpc.org',
  'https://1rpc.io/eth',
  'https://eth.llamarpc.com',
  'https://rpc.ankr.com/eth',
  'https://cloudflare-eth.com'
];

async function fetchJsonRpc(rpcUrl, method, params = []) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...UA },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(FETCH_MS)
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || 'RPC error');
  return j.result;
}

/** #49 — Multi-RPC head agreement for chain state assurance */
export async function runMultiRpcAssurance(params = {}) {
  const chain = String(params.chain || 'sepolia').toLowerCase();
  const defaultRpcs = chain === 'ethereum' || chain === 'mainnet' ? ETHEREUM_RPCS : SEPOLIA_RPCS;
  const rpcList = Array.isArray(params.rpcs) && params.rpcs.length ? params.rpcs : defaultRpcs;
  const results = await Promise.all(
    rpcList.map(async (url) => {
      try {
        const blockHex = await fetchJsonRpc(url, 'eth_blockNumber', []);
        const block = parseInt(blockHex, 16);
        return { url, ok: true, blockNumber: block };
      } catch (err) {
        return { url, ok: false, error: err.message };
      }
    })
  );
  const live = results.filter((r) => r.ok && Number.isFinite(r.blockNumber));
  const heads = live.map((r) => r.blockNumber);
  const maxHead = heads.length ? Math.max(...heads) : null;
  const minHead = heads.length ? Math.min(...heads) : null;
  const drift = maxHead != null && minHead != null ? maxHead - minHead : null;
  const quorum = live.length >= 2 && drift != null && drift <= 3;
  return {
    ok: quorum,
    useCase: 'P2P_49_MULTI_RPC_ASSURANCE',
    chain,
    rpcResults: results,
    headSpread: drift,
    quorumMet: quorum,
    consensusBlock: maxHead,
    timestamp: new Date().toISOString()
  };
}

/** #45–#48 — Validator / staking performance bundle */
export async function runValidatorStakingSuite(params = {}, deps = {}) {
  const validatorIndex = String(params.validatorIndex || params.validator || '1').replace(/\D/g, '') || '1';
  const bridge = String(params.bridge || 'stargate').trim();
  const [validator, crossChain, multiRpc] = await Promise.all([
    verifyValidatorPerformance({ validator: validatorIndex, index: validatorIndex }),
    verifyCrossChainState({ bridge }),
    runMultiRpcAssurance(params)
  ]);

  const balanceEth = Number(validator.balance_eth ?? validator.balanceEth ?? 0);
  const minStakeEth = Number(params.minStakeEth ?? 32);
  const stakingOk = balanceEth >= minStakeEth * 0.99;

  return {
    ok: validator.ok !== false && multiRpc.quorumMet,
    useCase: 'P2P_45_48_VALIDATOR_STAKING_ASSURANCE',
    validatorIndex: Number(validatorIndex),
    validator,
    crossChainBridge: crossChain,
    multiRpc,
    staking: {
      balanceEth,
      minStakeEth,
      meetsMinimum: stakingOk,
      status: validator.status
    },
    assuranceVerdict: stakingOk && multiRpc.quorumMet ? 'STAKE_AND_BRIDGE_CLEAR' : 'HOLD_FOR_MANUAL_REVIEW',
    timestamp: new Date().toISOString()
  };
}

export async function runP2pStakingAssurance(params = {}) {
  const mode = String(params.mode || 'full').toLowerCase();
  if (mode === 'multi_rpc' || mode === '49') return runMultiRpcAssurance(params);
  return runValidatorStakingSuite(params);
}