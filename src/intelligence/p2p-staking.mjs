/**
 * P2P Staking Assurance — Commercial Use Cases #45–#49
 * Multi-RPC consensus, validator performance via beaconcha.in.
 */
import { verifyValidatorPerformance, verifyCrossChainState } from './catalog-expansion-intents.mjs';
import { withNarrative } from './mission-summary.mjs';

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)' };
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
  const dead = results.filter((r) => !r.ok).length;
  return withNarrative({
    ok: true,
    useCase: 'P2P_49_MULTI_RPC_ASSURANCE',
    chain,
    rpcResults: results,
    headSpread: drift,
    quorumMet: quorum,
    consensusBlock: maxHead,
    timestamp: new Date().toISOString()
  },
  quorum
    ? `${live.length} of ${results.length} ${chain} RPC providers agree on the chain head: block ${maxHead}, with a spread of ${drift} block(s)${dead ? `; ${dead} provider(s) did not answer` : ''}. Reads from this set can be trusted.`
    : `Only ${live.length} of ${results.length} ${chain} RPC providers answered consistently (head spread ${drift ?? 'n/a'} blocks), so quorum is not met and reads from this set should not be trusted until providers recover.`,
  'REAL: eth_blockNumber is queried live from independent public RPC providers on each request. Quorum means at least 2 providers answer within 3 blocks of each other. Defaults to Sepolia; pass chain "ethereum" for mainnet or rpcs [...] to audit your own providers.');
}

/** #45–#48 — Validator / staking performance bundle */
export async function runValidatorStakingSuite(params = {}, deps = {}) {
  const validatorIndex = String(params.validatorIndex || params.validator || '1').replace(/\D/g, '') || '1';
  const bridge = String(params.bridge || 'stargate').trim();
  const [validator, crossChain, multiRpc] = await Promise.all([
    verifyValidatorPerformance({ validator: validatorIndex, index: validatorIndex }),
    verifyCrossChainState({ bridge }),
    runMultiRpcAssurance({ chain: 'ethereum', ...params })
  ]);

  const balanceEth = Number(validator.balance_eth ?? validator.balanceEth ?? 0);
  const minStakeEth = Number(params.minStakeEth ?? 32);
  const stakingOk = balanceEth >= minStakeEth * 0.99;

  const verdict = stakingOk && multiRpc.quorumMet ? 'STAKE_AND_BRIDGE_CLEAR' : 'HOLD_FOR_MANUAL_REVIEW';
  const excess = Number((balanceEth - Number(validator.effective_balance_eth ?? minStakeEth)).toFixed(9));
  const summary = `Validator ${validatorIndex} is ${validator.status ? String(validator.status).replace(/_/g, ' ') : 'not found'}${validator.slashed === false ? ' and has not been slashed' : validator.slashed ? ' and HAS BEEN SLASHED' : ''}, with ${balanceEth} ETH balance (${stakingOk ? 'meets' : 'below'} the ${minStakeEth} ETH minimum)${excess > 0 ? `, ${excess} ETH of rewards accrued above its effective balance` : ''}. ${multiRpc.quorumMet ? `${multiRpc.rpcResults.filter((r) => r.ok).length} independent RPC providers agree on the chain head (spread ${multiRpc.headSpread} block(s))` : 'RPC providers do not agree on the chain head'}. Verdict: ${verdict === 'STAKE_AND_BRIDGE_CLEAR' ? 'clear, no action needed' : 'hold for manual review'}.`;
  return {
    ok: validator.ok !== false,
    summary,
    dataLabel: 'REAL: validator record from an Ethereum beacon node REST API (mainnet validator index, default 1), independent RPC head agreement across public providers and live bridge state. Rewards shown are the balance above effective balance at this moment; a reported-versus-actual reward comparison needs the provider\'s own report (not supplied here).',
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
    assuranceVerdict: verdict,
    timestamp: new Date().toISOString()
  };
}

export async function runP2pStakingAssurance(params = {}) {
  const mode = String(params.mode || 'full').toLowerCase();
  if (mode === 'multi_rpc' || mode === '49') return runMultiRpcAssurance(params);
  return runValidatorStakingSuite(params);
}