/**
 * WALLET_BALANCE_CHECK_GENERAL answer layer (EVM).
 * Adds RPC fallbacks (all nodes queried concurrently), the chain named in the question, an "at block N" read with an honest
 * fallback to the latest block, and ERC-20 balances for well-known tokens. Solana and unknown tokens use the base handler.
 */
import { chainFromText } from './final-f-onchain.mjs';

const RPC = {
  ethereum: ['https://eth.drpc.org', 'https://ethereum-rpc.publicnode.com', 'https://rpc.mevblocker.io', 'https://eth-mainnet.public.blastapi.io', 'https://cloudflare-eth.com'],
  sepolia: ['https://ethereum-sepolia-rpc.publicnode.com', 'https://1rpc.io/sepolia', 'https://gateway.tenderly.co/public/sepolia', 'https://rpc.sepolia.org'],
  base: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com', 'https://base.drpc.org'],
  'base-sepolia': ['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com'],
  arbitrum: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com', 'https://arbitrum.drpc.org'],
  optimism: ['https://mainnet.optimism.io', 'https://optimism-rpc.publicnode.com', 'https://optimism.drpc.org', 'https://optimism-mainnet.public.blastapi.io', 'https://1rpc.io/op', 'https://op-pokt.nodies.app'],
  polygon: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon-rpc.com', 'https://polygon.drpc.org'],
  bsc: ['https://bsc-dataseed.binance.org', 'https://bsc-rpc.publicnode.com'],
  avalanche: ['https://api.avax.network/ext/bc/C/rpc', 'https://avalanche-c-chain-rpc.publicnode.com']
};
const NAME = { ethereum: 'Ethereum mainnet', sepolia: 'Ethereum Sepolia', base: 'Base', 'base-sepolia': 'Base Sepolia', arbitrum: 'Arbitrum One', optimism: 'Optimism', polygon: 'Polygon PoS', bsc: 'BNB Smart Chain', avalanche: 'Avalanche C-Chain' };
const NATIVE = { ethereum: 'ETH', sepolia: 'ETH', base: 'ETH', 'base-sepolia': 'ETH', arbitrum: 'ETH', optimism: 'ETH', polygon: 'POL', bsc: 'BNB', avalanche: 'AVAX' };
const TOKENS = {
  ethereum: { USDC: ['0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 6], USDT: ['0xdAC17F958D2ee523a2206206994597C13D831ec7', 6], DAI: ['0x6B175474E89094C44Da98b954EedeAC495271d0F', 18], WETH: ['0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', 18], WBTC: ['0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', 8], LINK: ['0x514910771AF9Ca656af840dff83E8264EcF986CA', 18], AAVE: ['0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9', 18], UNI: ['0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984', 18], PYUSD: ['0x6c3ea9036406852006290770BEdFcAbA0e23A0e8', 6] },
  base: { USDC: ['0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 6], WETH: ['0x4200000000000000000000000000000000000006', 18], DAI: ['0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb', 18] },
  arbitrum: { USDC: ['0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 6], USDT: ['0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', 6], WETH: ['0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', 18] },
  optimism: { USDC: ['0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', 6], USDT: ['0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', 6], WETH: ['0x4200000000000000000000000000000000000006', 18] },
  polygon: { USDC: ['0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', 6], USDT: ['0xc2132D05D31c914a87C6611C10748AEb04B58e8F', 6], WETH: ['0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', 18] }
};

async function rpcAny(urls, method, params, ms = 3500) {
  return Promise.any(urls.map(async u => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw new Error(`http ${r.status}`);
    const j = await r.json();
    if (j.error || j.result === undefined || j.result === null) throw new Error(j.error?.message || 'empty');
    return { result: j.result, rpc: u };
  }));
}

function fmtUnits(v, dec) {
  const base = 10n ** BigInt(dec);
  const whole = v / base;
  const frac = (v % base).toString().padStart(dec, '0').replace(/0+$/, '');
  return `${whole.toLocaleString('en-US')}${frac ? '.' + frac : ''}`;
}

function result(text, verdict, conf, extra) {
  return { ok: verdict !== 'Unavailable', verdict, summary: text, explanation: text, reason: text, answer: text, results: [text], confidence: conf, as_of: new Date().toISOString(), ...extra };
}

export async function answerWalletBalance(params = {}, baseFn = null) {
  const q = [params.question, params.query, params.prompt, params.text].filter(Boolean).map(String).join(' ').trim();
  const addr = (String(params.wallet_address || params.address || params.account || '').match(/0x[a-fA-F0-9]{40}/) || q.match(/0x[a-fA-F0-9]{40}/) || [])[0];
  const isSolana = /solana/i.test(`${params.chain || ''} ${q}`) || (!addr && /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/.test(String(params.wallet_address || params.address || '')));
  if (!addr || isSolana) return baseFn ? baseFn(params) : null;

  const paramChain = String(params.chain || '').toLowerCase().trim();
  let chain = chainFromText(q) || (RPC[paramChain] ? paramChain : null) || (paramChain ? chainFromText(paramChain) : null) || 'ethereum';
  if (!RPC[chain]) return baseFn ? baseFn(params) : null;
  const native = NATIVE[chain];

  const tokenParam = String(params.token || params.token_address || '').trim();
  let tokenSym = null; let tokenAddr = null; let tokenDec = null;
  const fromQ = (q.match(/\b(USDC|USDT|DAI|WETH|WBTC|LINK|AAVE|UNI|PYUSD)\b/i) || [])[1];
  if (/^0x[a-fA-F0-9]{40}$/.test(tokenParam)) { tokenAddr = tokenParam; tokenSym = null; }
  else {
    const s = (tokenParam || fromQ || '').toUpperCase();
    if (s && s !== native && !/^(ETH|NATIVE|ETHER|POL|MATIC|BNB|AVAX)$/.test(s)) {
      const hit = TOKENS[chain]?.[s];
      if (hit) { tokenSym = s; [tokenAddr, tokenDec] = hit; }
      else return baseFn ? baseFn(params) : null;
    }
  }
  const askedBoth = /\b(?:native|eth)\b.*\b(?:and|plus)\b.*\b(?:usdc|usdt|dai|token)/i.test(q) || /\b(?:usdc|usdt|dai)\b.*\b(?:and|plus)\b.*\bnative\b/i.test(q);

  const blockM = q.match(/\bblock(?:\s+(?:number|height))?\s*#?\s*([0-9][0-9,]{3,})/i) || String(params.block || params.block_number || '').match(/^(\d+)$/);
  const blockNum = blockM ? Number(String(blockM[1]).replace(/,/g, '')) : null;
  const tag = blockNum ? '0x' + blockNum.toString(16) : 'latest';
  const urls = RPC[chain];

  async function readAt(t) {
    const out = {};
    if (tokenAddr) {
      if (tokenDec == null) {
        try { tokenDec = parseInt((await rpcAny(urls, 'eth_call', [{ to: tokenAddr, data: '0x313ce567' }, 'latest'])).result, 16); } catch { tokenDec = 18; }
        try {
          const sym = (await rpcAny(urls, 'eth_call', [{ to: tokenAddr, data: '0x95d89b41' }, 'latest'])).result;
          if (sym.length >= 130) tokenSym = Buffer.from(sym.slice(130, 130 + parseInt(sym.slice(66, 130), 16) * 2), 'hex').toString('utf8');
          else tokenSym = Buffer.from(sym.slice(2), 'hex').toString('utf8').replace(/\0+/g, '');
        } catch {}
      }
      const data = '0x70a08231' + addr.slice(2).toLowerCase().padStart(64, '0');
      const r = await rpcAny(urls, 'eth_call', [{ to: tokenAddr, data }, t]);
      out.token_raw = BigInt(r.result); out.rpc = r.rpc;
    }
    if (!tokenAddr || askedBoth) {
      const r = await rpcAny(urls, 'eth_getBalance', [addr, t]);
      out.native_raw = BigInt(r.result); out.rpc = r.rpc;
    }
    return out;
  }

  let data; let usedBlock = blockNum; let fellBack = false;
  try {
    data = await readAt(tag);
  } catch {
    if (blockNum) {
      try { data = await readAt('latest'); usedBlock = null; fellBack = true; } catch {}
    }
  }
  if (!data) {
    const t = `Could not read the balance of ${addr} on ${NAME[chain]}: none of the public RPC nodes (${urls.map(u => new URL(u).hostname).join(', ')}) answered. The balance is unknown, not zero.`;
    return result(t, 'Unavailable', 0.1, { address: addr, chain, status: 'unavailable' });
  }

  let tip = null;
  if (!usedBlock) { try { tip = parseInt((await rpcAny(urls, 'eth_blockNumber', [])).result, 16); } catch {} }
  const when = usedBlock ? `at block ${usedBlock.toLocaleString('en-US')}` : tip ? `at the latest block (${tip.toLocaleString('en-US')})` : 'at the latest block';
  const parts = [];
  const extra = { address: addr, chain, chain_name: NAME[chain], block_number: usedBlock || tip, status: 'confirmed', wallet_address: addr, checked_at: new Date().toISOString() };
  const plain = (v, d) => Number(fmtUnits(v, d).replace(/,/g, ''));
  let empty = true;
  if (data.token_raw !== undefined) {
    const amt = fmtUnits(data.token_raw, tokenDec ?? 18);
    parts.push(`${addr} holds ${amt} ${tokenSym || 'tokens'} (${data.token_raw.toString()} raw units, ${tokenDec ?? 18} decimals, token contract ${tokenAddr}) on ${NAME[chain]} ${when}.`);
    Object.assign(extra, { token: tokenSym, token_address: tokenAddr, token_decimals: tokenDec, decimals: tokenDec, balance: plain(data.token_raw, tokenDec ?? 18), balance_formatted: amt, balance_raw: data.token_raw.toString(), symbol: tokenSym, token_symbol: tokenSym, funded: data.token_raw > 0n });
    if (data.token_raw > 0n) empty = false;
  }
  if (data.native_raw !== undefined) {
    const amt = fmtUnits(data.native_raw, 18);
    parts.push(`${addr} holds ${amt} ${native} (${data.native_raw.toString()} wei, native balance) on ${NAME[chain]} ${when}.`);
    Object.assign(extra, { native_balance: amt, native_balance_wei: data.native_raw.toString() });
    Object.assign(extra, { balance_eth: plain(data.native_raw, 18) });
    if (!tokenAddr) Object.assign(extra, { balance: plain(data.native_raw, 18), balance_formatted: amt, balance_raw: data.native_raw.toString(), symbol: native, token_symbol: native, decimals: 18, funded: data.native_raw > 0n });
    if (data.native_raw > 0n) empty = false;
  }
  if (fellBack) parts.push(`The question asks for block ${blockNum.toLocaleString('en-US')}, but the free public nodes do not serve state that old (no archive access), so this is the latest balance and not the historical one.`);
  const verdict = empty ? 'Zero balance' : 'Funded';
  return result(parts.join(' '), verdict, fellBack ? 0.6 : 1, extra);
}
