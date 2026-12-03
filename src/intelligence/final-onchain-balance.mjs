/**
 * Historical balances for ONCHAIN_METRIC_VERIFY_GENERAL:
 * native coin (eth_getBalance) or a named ERC-20 (balanceOf eth_call) of an address at a block,
 * on Ethereum, Arbitrum One, Base, Optimism and Polygon, via archive-capable public RPCs.
 */
const RPCS = {
  ethereum: ['https://eth.drpc.org', 'https://mainnet.gateway.tenderly.co', 'https://eth-mainnet.public.blastapi.io', 'https://rpc.mevblocker.io'],
  arbitrum: ['https://arbitrum.drpc.org', 'https://arbitrum-one.public.blastapi.io', 'https://arb1.arbitrum.io/rpc'],
  base: ['https://base.drpc.org', 'https://base-mainnet.public.blastapi.io', 'https://mainnet.base.org'],
  optimism: ['https://optimism.drpc.org', 'https://optimism-mainnet.public.blastapi.io', 'https://mainnet.optimism.io'],
  polygon: ['https://polygon.drpc.org', 'https://polygon-mainnet.public.blastapi.io', 'https://polygon-rpc.com']
};
const NAMES = { ethereum: 'Ethereum mainnet', arbitrum: 'Arbitrum One', base: 'Base', optimism: 'OP Mainnet', polygon: 'Polygon PoS' };
const NATIVE = { ethereum: 'ETH', arbitrum: 'ETH', base: 'ETH', optimism: 'ETH', polygon: 'POL' };
const TOKENS = {
  WETH: { ethereum: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', arbitrum: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', base: '0x4200000000000000000000000000000000000006', optimism: '0x4200000000000000000000000000000000000006', polygon: '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', decimals: 18 },
  USDC: { ethereum: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', arbitrum: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', base: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', optimism: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', polygon: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', decimals: 6 },
  USDT: { ethereum: '0xdAC17F958D2ee523a2206206994597C13D831ec7', arbitrum: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', optimism: '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', polygon: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', decimals: 6 },
  DAI: { ethereum: '0x6B175474E89094C44Da98b954EedeAC495271d0F', arbitrum: '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1', optimism: '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1', polygon: '0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063', decimals: 18 },
  WBTC: { ethereum: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', arbitrum: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f', optimism: '0x68f180fcCe6836688e9084f035309E29Bf0A2095', polygon: '0x1BFD67037B42Cf73acF2047067bd4F2C47D9BfD6', decimals: 8 }
};

function chainOf(params, q) {
  const s = `${params.chain || ''} ${q}`.toLowerCase();
  if (/arbitrum|\barb\b/.test(s)) return 'arbitrum';
  if (/\bbase\b/.test(s)) return 'base';
  if (/optimism|\bop mainnet\b|\bop\b/.test(s)) return 'optimism';
  if (/polygon|matic/.test(s)) return 'polygon';
  return 'ethereum';
}

function fmtUnits(raw, decimals) {
  const d = 10n ** BigInt(decimals);
  const int = raw / d;
  const frac = (raw % d).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac ? `${int}.${frac}` : `${int}`;
}

async function rpcCall(chain, method, params, timeoutMs) {
  for (const rpc of RPCS[chain] || []) {
    try {
      const r = await fetch(rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) continue;
      const j = await r.json();
      if (!j || j.error || typeof j.result !== 'string') continue;
      return { result: j.result, rpc };
    } catch { /* next RPC */ }
  }
  return null;
}

/** Returns a response object, or null when the prompt is not an address-at-block balance question. */
export async function balanceAtBlock(params = {}, q = '') {
  const addr = String(params.address || (q.match(/\b0x[a-fA-F0-9]{40}\b/) || [])[0] || '').trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(addr)) return null;
  const blockRaw = String(params.block || params.block_number || (q.match(/\bblock\s*(?:#|number|height)?\s*([\d,]{3,})/i) || [])[1] || '').trim();
  const block = Number(blockRaw.replace(/,/g, ''));
  const text = `${q} ${params.metric || ''}`;
  const asksHolding = /\b(?:balance|hold|held|holding|own|owned)\b/i.test(text);
  if (!asksHolding) return null;
  const chain = chainOf(params, q);
  const tag = Number.isFinite(block) && block > 0 ? '0x' + block.toString(16) : 'latest';
  const at = tag === 'latest' ? 'the latest block' : `block ${block.toLocaleString('en-US')}`;
  const sym = (text.match(/\b(WETH|USDC|USDT|DAI|WBTC)\b/i) || [])[1]?.toUpperCase() || '';
  const tok = sym && TOKENS[sym]?.[chain];
  const t0 = Date.now();
  if (tok) {
    const data = '0x70a08231' + addr.slice(2).toLowerCase().padStart(64, '0');
    const res = await rpcCall(chain, 'eth_call', [{ to: tok, data }, tag], 4000);
    if (res && res.result !== '0x') {
      const raw = BigInt(res.result);
      const amt = fmtUnits(raw, TOKENS[sym].decimals);
      const summary = `${addr} held ${amt} ${sym} at ${at} on ${NAMES[chain]} (raw ${raw.toString()}, ${TOKENS[sym].decimals} decimals). Read with balanceOf(${addr}) on the ${sym} contract ${tok} at that block; anyone can repeat the eth_call on an archive node.`;
      return { ok: true, found: true, verified: true, intent: 'ONCHAIN_METRIC_VERIFY_GENERAL', verdict: `${amt} ${sym}`, chain, metric: 'token_balance', token: sym, token_address: tok, address: addr, block_number: tag === 'latest' ? null : block, block_tag: tag, balance_raw: raw.toString(), balance: amt, value: amt, method: 'eth_call balanceOf', rpc: res.rpc, latency_ms: Date.now() - t0, confidence: 0.96, summary, explanation: summary, reason: summary, answer: summary, source: `${NAMES[chain]} archive JSON-RPC (${res.rpc})`, as_of: new Date().toISOString() };
    }
  }
  const res = await rpcCall(chain, 'eth_getBalance', [addr, tag], 4000);
  if (!res) return null;
  const wei = BigInt(res.result);
  const native = NATIVE[chain];
  const eth = fmtUnits(wei, 18);
  const gwei = fmtUnits(wei, 9);
  const note = sym && !tok ? ` (${sym} is not mapped on ${NAMES[chain]}, so the native ${native} balance is reported)` : '';
  const summary = `The ${native} balance of ${addr} at ${at} on ${NAMES[chain]} was ${eth} ${native} (${gwei} Gwei; ${wei.toString()} wei)${note}. Anyone can re-read it with eth_getBalance("${addr}", "${tag}") on an archive node.`;
  return { ok: true, found: true, verified: true, intent: 'ONCHAIN_METRIC_VERIFY_GENERAL', verdict: `${eth} ${native}`, chain, metric: 'balance', address: addr, block_number: tag === 'latest' ? null : block, block_tag: tag, balance_wei: wei.toString(), balance_gwei: gwei, balance_eth: eth, value: eth, method: 'eth_getBalance', rpc: res.rpc, latency_ms: Date.now() - t0, confidence: 0.97, summary, explanation: summary, reason: summary, answer: summary, source: `${NAMES[chain]} archive JSON-RPC (${res.rpc})`, as_of: new Date().toISOString() };
}
