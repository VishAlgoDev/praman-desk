/**
 * Agent H: question-aware helpers for OPTIMAL_EXECUTION_ROUTE_GENERAL.
 * Handles k/m-suffixed trade sizes (USD notionals), how-to/why questions, and a plain-English lead sentence.
 */

const STABLES = new Set(['USDC', 'USDT', 'DAI']);
const TOKEN_RE = '(?:WETH|ETH|USDC|USDT|DAI|WBTC|ARB|OP|AERO|CBETH|LINK|UNI|POL|MATIC)';

export function parseSuffixSize(q) {
  const m = String(q).match(new RegExp(`\\$?\\s*(\\d+(?:[.,]\\d+)?)\\s*([km])\\s*(?:usd\\s*(?:worth\\s*of\\s*)?|worth\\s*of\\s*)?(${TOKEN_RE})\\b`, 'i'));
  if (!m) return null;
  const mult = m[2].toLowerCase() === 'k' ? 1e3 : 1e6;
  return { value: Number(m[1].replace(',', '.')) * mult, symbol: m[3].toUpperCase(), text: m[0].trim() };
}

export function approveHowTo(q) {
  const t = String(q);
  if (!/\bapprov(?:e|al)\b/i.test(t) || !/\b(?:how|which|what)\b/i.test(t)) return null;
  const v2 = /\bv2\b/i.test(t) || !/\bv3\b/i.test(t);
  const router = v2 ? '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D' : '0xE592427A0AEce92De3Edee1F18E0157C05861564';
  const routerName = v2 ? 'Uniswap V2 Router02' : 'Uniswap V3 SwapRouter';
  const maxUint = '115792089237316195423570985008687907853269984665640564039457584007913129639935';
  const maxHex = '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
  return {
    verdict: 'Approve on the token contract',
    text: `Do not interact with a Uniswap contract to approve: call approve(spender, amount) on the ERC-20 token contract itself (Etherscan > Contract > Write Contract), with spender = ${routerName} ${router}. Required parameters: spender (address) and amount (uint256); the infinite approval value is 2^256 - 1 = ${maxUint} (${maxHex}). Uniswap then pulls tokens with transferFrom during the swap, which still requires the wallet to hold the token balance, so approving a token you do not own succeeds on-chain but the swap itself reverts.`,
    router, maxUint
  };
}

export function dedupeRoute(route) {
  const acc = new Map();
  for (const part of String(route || '').split(/,\s*(?=[^,]*\()/)) {
    const m = part.trim().match(/^(.+?)\s*\(([\d.]+)%\)$/);
    if (!m) continue;
    acc.set(m[1], (acc.get(m[1]) || 0) + Number(m[2]));
  }
  if (!acc.size) return route;
  return [...acc.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} (${Number(v.toFixed(2))}%)`).join(', ');
}

export const SPLIT_EXPLANATION = 'A single venue is rarely optimal because price impact is convex in trade size, so the cost-minimising allocation equalises the marginal price (and marginal gas) across venues, which means every pool with positive depth gets some flow. Set it up as: minimise lambda * sum_i impact_i(x_i) + (1 - lambda) * sum_i gas_i * 1[x_i > 0] subject to sum_i x_i = X and x_i >= 0, where impact_i comes from each pool\'s invariant (Curve stableswap with amplification A, Uniswap v3 concentrated-liquidity ticks, Balancer weighted pool). Data needed: per-pool reserves or tick liquidity, fee tier, amplification/weights, gas per hop, current gas price, and a reference price for the pair.';

export function wantsExplanation(q) {
  return /\b(?:why|how\s+to\s+set\s+up|set\s+up\s+optimi[sz]ation|data\s+needed|convex|rarely)\b/i.test(q);
}

export function composeRouteLead({ amount, srcSym, destSym, expectedOut, chain, route, gasUsd, notional }) {
  const outStr = expectedOut < 10 ? expectedOut.toFixed(6) : expectedOut.toFixed(2);
  const sizeStr = notional ? `$${Math.round(notional).toLocaleString('en-US')} of ${srcSym} (~${amount.toFixed(4)} ${srcSym})` : `${amount} ${srcSym}`;
  return `Best route for ${sizeStr} to ${destSym} on ${chain}: about ${outStr} ${destSym} out via ${route || 'the ParaSwap aggregator'}, est. gas $${Number(gasUsd || 0).toFixed(2)}; set max slippage to 30 bps or less.`;
}

export { STABLES };
