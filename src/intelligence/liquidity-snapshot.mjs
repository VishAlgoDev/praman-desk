/**
 * LIQUIDITY_DEPTH_VERIFY_GENERAL: answers questions that supply their own data.
 *
 * Three shapes are handled:
 *   1. A caller-supplied order book (text levels such as "asks of 10 DEL at 100", or
 *      pipe rows such as "2264.75 | 17.379352 | ask") plus a market order size.
 *   2. A caller-supplied execution (amount spent, amount received, amountOutMinimum,
 *      and a pre-swap spot price).
 *   3. A Uniswap V2 swap quoted at a specific Ethereum mainnet block, read via eth_call
 *      at that block.
 *
 * `answerLiquiditySnapshot(text)` returns null when none of these shapes is present, so the
 * caller can fall back to live pool lookups. All book and execution math uses exact
 * rational arithmetic on BigInt, rounded only when formatted for output.
 */
import { encodeFunctionData, decodeFunctionResult, parseAbi } from 'viem';

const INTENT = 'LIQUIDITY_DEPTH_VERIFY_GENERAL';
// Archive-capable public endpoints first; publicnode/1rpc only serve recent state.
const RPC_URLS = ['https://eth.drpc.org', 'https://mainnet.gateway.tenderly.co', 'https://eth-mainnet.public.blastapi.io', 'https://rpc.mevblocker.io', 'https://ethereum-rpc.publicnode.com'];
const V2_FACTORY = '0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f';
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const V2_TOKENS = {
  WETH: { address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', decimals: 18 },
  SNX: { address: '0xC011a73ee8576Fb46F5E1c5751cA3B9Fe0af2a6F', decimals: 18 },
  USDC: { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6 },
  DAI: { address: '0x6B175474E89094C44Da98b954EedeAC495271d0F', decimals: 18 }
};
const factoryAbi = parseAbi(['function getPair(address tokenA, address tokenB) view returns (address pair)']);
const pairAbi = parseAbi([
  'function token0() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)'
]);
const NUM = '\\d[\\d,]*(?:\\.\\d+)?';

// ---------- exact rational arithmetic on BigInt ----------
function fr(n, d = 1n) {
  if (d < 0n) return { n: -n, d: -d };
  return { n, d };
}
function parseNum(text) {
  const m = String(text ?? '').replace(/,/g, '').trim().match(/^(\d+)(?:\.(\d+))?$/);
  if (!m) return null;
  const frac = m[2] || '';
  return fr(BigInt(m[1] + frac), 10n ** BigInt(frac.length));
}
const fAdd = (a, b) => fr(a.n * b.d + b.n * a.d, a.d * b.d);
const fSub = (a, b) => fr(a.n * b.d - b.n * a.d, a.d * b.d);
const fMul = (a, b) => fr(a.n * b.n, a.d * b.d);
function fDiv(a, b) {
  if (b.n === 0n) throw new Error('division by zero');
  return fr(a.n * b.d, a.d * b.n);
}
const fCmp = (a, b) => {
  const l = a.n * b.d;
  const r = b.n * a.d;
  return l < r ? -1 : l > r ? 1 : 0;
};
// Round half up to `dp` decimal places.
function fFixed(a, dp) {
  const neg = a.n < 0n;
  const n = neg ? -a.n : a.n;
  const scaled = (n * 10n ** BigInt(dp) * 2n + a.d) / (2n * a.d);
  const digits = scaled.toString().padStart(dp + 1, '0');
  const int = digits.slice(0, digits.length - dp);
  const frac = digits.slice(digits.length - dp);
  const body = dp > 0 ? `${int}.${frac}` : int;
  return neg && scaled > 0n ? `-${body}` : body;
}
function trimZeros(s) {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}
function withCommas(s) {
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  const [int, frac] = body.split('.');
  return (neg ? '-' : '') + int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac !== undefined ? `.${frac}` : '');
}
const display = (a, dp = 6) => withCommas(trimZeros(fFixed(a, dp)));

// ---------- result builders ----------
function answered(fields) {
  return { ok: true, intent: INTENT, ...fields };
}
function notAnswered(status, summary, extra = {}) {
  return { ok: false, intent: INTENT, verdict: 'INSUFFICIENT_EVIDENCE', status, answer: summary, summary, explanation: summary, confidence: 0, ...extra };
}

// ---------- order book ----------
function sideOf(word) {
  return /^(bids?|buys?)$/i.test(word) ? 'bid' : 'ask';
}

function parseBook(text) {
  const levels = [];
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*(bids?|asks?|buys?|sells?)\b/gi)) {
    levels.push({ price: parseNum(m[1]), size: parseNum(m[2]), side: sideOf(m[3]), quote: null });
  }
  // Text levels: "asks of 10 DEL at 100 and 5 DEL at 110 USDC" (quote symbol optional, uppercase only).
  const levelRe = new RegExp(`(${NUM})\\s*([A-Za-z]{2,10})\\s+at\\s+(${NUM})(?:\\s+([A-Z]{2,10})\\b)?`, 'g');
  for (const clause of text.matchAll(/\b(asks?|bids?|offers?)\b((?:[^.;\n]|\.(?=\d))*)/gi)) {
    const side = /^bid/i.test(clause[1]) ? 'bid' : 'ask';
    for (const lv of clause[2].matchAll(levelRe)) {
      levels.push({ price: parseNum(lv[3]), size: parseNum(lv[1]), side, quote: lv[4] || null });
    }
  }
  return levels.filter(l => l.price && l.size);
}

function parseOrder(text) {
  const a = text.match(new RegExp(`(?<![A-Za-z0-9.])(${NUM})\\s*([A-Za-z]{2,10})\\s+market\\s+(buy|sell)\\b`, 'i'));
  if (a) return { qty: parseNum(a[1]), symbol: a[2].toUpperCase(), side: a[3].toLowerCase() };
  const b = text.match(new RegExp(`market\\s+(buy|sell)\\s+(?:of\\s+)?(${NUM})\\s*([A-Za-z]{2,10})`, 'i'));
  if (b) return { qty: parseNum(b[2]), symbol: b[3].toUpperCase(), side: b[1].toLowerCase() };
  // "execution cost for buying 12 DEL" / "sell 8 TOKEN" — the verb carries the side.
  const c = text.match(new RegExp(`\\b(buying|buy|selling|sell)\\s+(?:of\\s+)?(${NUM})\\s*([A-Za-z]{2,10})\\b`, 'i'));
  if (c) return { qty: parseNum(c[2]), symbol: c[3].toUpperCase(), side: /^sell/i.test(c[1]) ? 'sell' : 'buy' };
  // "12 DEL to buy"
  const d = text.match(new RegExp(`\\b(${NUM})\\s*([A-Za-z]{2,10})\\s+(?:to\\s+)?(buy|sell)\\b`, 'i'));
  if (d) return { qty: parseNum(d[1]), symbol: d[2].toUpperCase(), side: d[3].toLowerCase() };
  return null;
}

function parseCap(text) {
  const m = text.match(/slippage[^.\d]*?(\d+(?:\.\d+)?)\s*bps/i) || text.match(/caps?[^.\d]*?(\d+(?:\.\d+)?)\s*bps/i);
  return m ? parseNum(m[1]) : null;
}

// Fill an order against the side it consumes: buys take asks lowest first, sells hit bids highest first.
function walkBook(levels, qty, orderSide) {
  const want = orderSide === 'buy' ? 'ask' : 'bid';
  const dir = want === 'ask' ? 1 : -1;
  const sorted = levels
    .filter(l => l.side === want)
    .sort((x, y) => fCmp(x.price, y.price) * dir);
  let remaining = qty;
  let filled = fr(0n);
  let cost = fr(0n);
  for (const lv of sorted) {
    if (remaining.n === 0n) break;
    const take = fCmp(lv.size, remaining) <= 0 ? lv.size : remaining;
    filled = fAdd(filled, take);
    cost = fAdd(cost, fMul(take, lv.price));
    remaining = fSub(remaining, take);
  }
  return { filled, cost, remaining, avg: filled.n > 0n ? fDiv(cost, filled) : null };
}

function answerBook(text, levels) {
  const order = parseOrder(text);
  if (!order) {
    return notAnswered('order_size_missing', 'The question gives an order book but no market order size, so no fill can be computed.');
  }
  const walk = walkBook(levels, order.qty, order.side);
  if (!walk.avg) {
    return notAnswered('no_depth', `The snapshot has no ${order.side === 'buy' ? 'ask' : 'bid'} levels to fill a ${order.side} order.`);
  }
  const bids = levels.filter(l => l.side === 'bid');
  const asks = levels.filter(l => l.side === 'ask');
  const pick = (rows, dir) => rows.reduce((m, l) => (dir * fCmp(l.price, m) > 0 ? l.price : m), rows[0].price);
  const bestBid = bids.length ? pick(bids, 1) : null;
  const bestAsk = asks.length ? pick(asks, -1) : null;
  const mid = bestBid && bestAsk ? fDiv(fAdd(bestBid, bestAsk), fr(2n)) : null;
  const capBps = parseCap(text);
  const filled = walk.remaining.n === 0n;
  const slip = filled && mid
    ? fMul(fDiv(order.side === 'buy' ? fSub(walk.avg, mid) : fSub(mid, walk.avg), mid), fr(10000n))
    : null;
  const quote = levels.find(l => l.quote)?.quote || text.match(/\bprice\s+([A-Z]{2,5})\b/)?.[1] || 'quote units';
  const unit = order.symbol;
  const sideWord = order.side === 'buy' ? 'asks' : 'bids';
  const avgTxt = display(walk.avg);
  const costTxt = display(walk.cost);

  let verdict;
  let status;
  let confidence;
  let sentences;
  let withinCap = null;

  if (!filled) {
    verdict = 'CANNOT_VERIFY_FULL_ORDER';
    status = 'partial_depth';
    confidence = 0.9;
    sentences = [
      `Walking the ${sideWord} from the best price supports ${display(walk.filled)} ${unit} for ${costTxt} ${quote}, an average of ${avgTxt} ${quote} per ${unit}.`,
      `The remaining ${display(walk.remaining)} ${unit} is unfilled in the snapshot. The snapshot does not show whether deeper levels are absent or omitted, so full-order slippage cannot be verified.`
    ];
  } else if (!mid) {
    // The execution cost is fully determined even with no opposite side; only the
    // slippage-versus-mid figure is unavailable, so do not call the answer unknown.
    verdict = 'FILL_COMPUTED';
    status = 'cost_computed';
    confidence = 0.85;
    const missing = bestBid ? 'ask' : 'bid';
    sentences = [
      `The ${display(order.qty)} ${unit} ${order.side} fills completely at an average of ${avgTxt} ${quote} per ${unit}, for ${costTxt} ${quote}.`,
      `The snapshot has no ${missing} levels, so the mid price and slippage versus mid cannot be computed.`
    ];
  } else {
    const midTxt = display(mid);
    const slipTxt = display(slip, 4);
    const bbTxt = display(bestBid);
    const baTxt = display(bestAsk);
    sentences = [
      `The ${display(order.qty)} ${unit} ${order.side} fills completely at an average of ${avgTxt} ${quote} per ${unit}, against a mid of ${midTxt} ${quote} (best bid ${bbTxt}, best ask ${baTxt}).`,
      `That is ${slipTxt} bps of slippage versus mid.`
    ];
    if (capBps === null) {
      verdict = 'FULL_ORDER_FILLED';
      status = 'confirmed';
    } else {
      withinCap = fCmp(slip, capBps) <= 0;
      verdict = withinCap ? 'WITHIN_CAP' : 'EXCEEDS_CAP';
      status = 'confirmed';
      sentences.push(`The cap is ${display(capBps, 4)} bps, so the trade is ${withinCap ? 'inside' : 'outside'} the cap.`);
    }
    confidence = 0.95;
  }

  return answered({
    verdict,
    status,
    summary: sentences.join(' '),
    answer: sentences[0],
    explanation: 'Asks fill from the lowest price upward (bids from the highest for sell orders), using only the levels in the question. Mid is (best bid + best ask) / 2. Slippage in bps is (average fill - mid) / mid x 10,000 for buys and (mid - average fill) / mid x 10,000 for sells. No fees are applied.',
    confidence,
    side: order.side,
    order_size: display(order.qty),
    order_symbol: unit,
    quote,
    filled_quantity: display(walk.filled),
    unfilled_quantity: display(walk.remaining),
    cost: fFixed(walk.cost, 6),
    avg_fill_price: fFixed(walk.avg, 6),
    best_bid: bestBid ? fFixed(bestBid, 6) : null,
    best_ask: bestAsk ? fFixed(bestAsk, 6) : null,
    mid: mid ? fFixed(mid, 6) : null,
    slippage_bps: slip ? fFixed(slip, 4) : null,
    cap_bps: capBps ? fFixed(capBps, 4) : null,
    within_cap: withinCap,
    full_order_slippage_verifiable: filled && mid !== null
  });
}

// ---------- caller-supplied execution ----------
function answerExecution(text) {
  const spend = text.match(new RegExp(`(?:spends?|spent|sells?|sold|pays?|paid|input)\\s+(?:exactly\\s+)?(${NUM})\\s*([A-Za-z]{2,10})`, 'i'));
  const received = text.match(new RegExp(`(?:balance|recipient|wallet)[^.]*?(?:increase[sd]?|rose|grew|gain(?:ed)?)\\s+(?:of\\s+)?(${NUM})\\s*([A-Za-z]{2,10})`, 'i'))
    || text.match(new RegExp(`(?:received|receives|receiving)\\s+(${NUM})\\s*([A-Za-z]{2,10})`, 'i'));
  const minMatch = text.match(new RegExp(`amountOutMinimum\\s*[=:]?\\s*(${NUM})\\s*([A-Za-z]{2,10})?`, 'i'));
  const spot = text.match(new RegExp(`spot\\s+(?:price\\s+)?(?:of\\s+)?(${NUM})\\s*([A-Za-z]{2,10})\\s+per\\s+([A-Za-z]{2,10})`, 'i'));
  if (!minMatch && !(spend && received)) return null;
  if (!spend || !received || !spot) {
    return notAnswered('insufficient_evidence', 'The question describes an execution but is missing the amount spent, the amount received, or the pre-swap spot price, so no realized price can be computed.');
  }
  const spentF = parseNum(spend[1]);
  const receivedF = parseNum(received[1]);
  const spotF = parseNum(spot[1]);
  const quoteSym = spot[2].toUpperCase();
  const baseSym = spot[3].toUpperCase();
  if (spend[2].toUpperCase() !== quoteSym || received[2].toUpperCase() !== baseSym) {
    return notAnswered('unit_mismatch', `The spend is in ${spend[2]} and the received amount is in ${received[2]}, but the spot is quoted as ${quoteSym} per ${baseSym}.`);
  }
  if (receivedF.n === 0n || spotF.n === 0n) {
    return notAnswered('insufficient_evidence', 'The received amount or spot price is zero, so the price deterioration is undefined.');
  }
  const realized = fDiv(spentF, receivedF);
  const deterioration = fDiv(fSub(realized, spotF), spotF);
  const deterPct = fMul(deterioration, fr(100n));
  const deterBps = fMul(deterioration, fr(10000n));
  const minF = minMatch ? parseNum(minMatch[1]) : null;
  const minimumMet = minF ? fCmp(receivedF, minF) >= 0 : null;

  const sentences = [
    `Spending ${display(spentF)} ${quoteSym} for ${display(receivedF)} ${baseSym} gives a realized average price of ${display(realized, 6)} ${quoteSym} per ${baseSym}.`,
    `Against the pre-swap spot of ${display(spotF)} ${quoteSym} per ${baseSym}, that is ${fFixed(deterPct, 2)}% worse (${fFixed(deterBps, 2)} bps).`,
    minF
      ? `The price uses the received ${display(receivedF)} ${baseSym}. The ${display(minF)} ${baseSym} amountOutMinimum is only a bound, and the received amount ${minimumMet ? 'meets' : 'does not meet'} it.`
      : `The price uses the received ${display(receivedF)} ${baseSym}.`,
    'Gas is excluded.'
  ];

  return answered({
    verdict: 'REALIZED_PRICE_COMPUTED',
    status: 'confirmed',
    summary: sentences.join(' '),
    answer: sentences[0],
    explanation: 'Realized average price is the amount spent divided by the amount actually received. Deterioration is (realized - spot) / spot. The received amount is the basis; amountOutMinimum is a bound, not the executed amount.',
    confidence: 0.95,
    spend: display(spentF),
    spend_symbol: quoteSym,
    received: display(receivedF),
    received_symbol: baseSym,
    amount_out_minimum: minF ? display(minF) : null,
    minimum_met: minimumMet,
    price_basis: 'received',
    spot_price: display(spotF, 8),
    realized_avg_price: fFixed(realized, 6),
    deterioration_pct: fFixed(deterPct, 2),
    deterioration_bps: fFixed(deterBps, 2)
  });
}

// ---------- Uniswap V2 quote at a specific block ----------
async function rpcCall(method, params) {
  const errors = [];
  for (const url of RPC_URLS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(10000)
      });
      const json = await res.json();
      if (json.error) throw new Error(json.error.message || 'rpc error');
      if (typeof json.result !== 'string') throw new Error('no result');
      return json.result;
    } catch (e) {
      errors.push(`${new URL(url).host}: ${e.message}`);
    }
  }
  const err = new Error(errors.join('; '));
  err.rpcErrors = errors;
  throw err;
}

async function readAt(address, abi, functionName, blockHex, args = []) {
  const data = encodeFunctionData({ abi, functionName, args });
  const result = await rpcCall('eth_call', [{ to: address, data }, blockHex]);
  return decodeFunctionResult({ abi, functionName, data: result });
}

function toBaseUnits(text, decimals) {
  const f = parseNum(text);
  if (!f) return null;
  const scaled = fMul(f, fr(10n ** BigInt(decimals)));
  return scaled.n % scaled.d === 0n ? scaled.n / scaled.d : null;
}

async function answerV2Swap(text) {
  const blockMatch = text.match(/\bblock\s*(?:number|height|#)?\s*:?\s*#?(\d{6,9})\b/i);
  if (!blockMatch) {
    return notAnswered('block_required', 'A Uniswap V2 quote must be priced at a specific block. The question does not name one, so no quote was computed and current-block data was not used.');
  }
  const block = blockMatch[1];
  const pairMatch = text.match(/\b([A-Za-z]{2,10})\s*\/\s*([A-Za-z]{2,10})\b/);
  const pairSymbols = pairMatch ? [pairMatch[1], pairMatch[2]].map(s => s.toUpperCase()) : [];

  let tokenIn = null;
  let tokenOut = null;
  let amountText = null;
  const forMatch = text.match(new RegExp(`(?<![A-Za-z0-9.])(${NUM})\\s*([A-Za-z]{2,10})\\s+(?:for|into)\\s+([A-Za-z]{2,10})\\b`, 'i'));
  if (forMatch) {
    amountText = forMatch[1];
    tokenIn = forMatch[2].toUpperCase();
    tokenOut = forMatch[3].toUpperCase();
  } else if (pairSymbols.length === 2) {
    for (const m of text.matchAll(new RegExp(`(?<![A-Za-z0-9.])(${NUM})\\s*([A-Za-z]{2,10})\\b`, 'g'))) {
      const sym = m[2].toUpperCase();
      if (pairSymbols.includes(sym)) {
        amountText = m[1];
        tokenIn = sym;
        tokenOut = pairSymbols.find(s => s !== sym);
        break;
      }
    }
  }
  if (!tokenIn || !tokenOut) {
    return notAnswered('insufficient_evidence', 'The question describes a Uniswap V2 swap but the input amount and token pair could not be read.');
  }
  const tIn = V2_TOKENS[tokenIn];
  const tOut = V2_TOKENS[tokenOut];
  if (!tIn || !tOut) {
    return notAnswered('unsupported_token', `Uniswap V2 quotes are configured for WETH, SNX, USDC and DAI only. Requested pair: ${tokenIn}/${tokenOut}.`);
  }
  const amountIn = toBaseUnits(amountText, tIn.decimals);
  if (amountIn === null || amountIn <= 0n) {
    return notAnswered('insufficient_evidence', `The input ${amountText} ${tokenIn} could not be converted to ${tIn.decimals} decimal base units.`);
  }

  const blockHex = `0x${BigInt(block).toString(16)}`;
  const cannotServe = (e) => notAnswered(
    'rpc_cannot_serve_block',
    `The RPC endpoints could not read Ethereum state at block ${block}, so no quote was computed. Errors: ${e.message}. Current-block data was not substituted.`,
    { block_number: block, rpc_endpoints: RPC_URLS, rpc_errors: e.rpcErrors || [e.message] }
  );

  let pair;
  let token0;
  let r0;
  let r1;
  try {
    pair = await readAt(V2_FACTORY, factoryAbi, 'getPair', blockHex, [tIn.address, tOut.address]);
  } catch (e) {
    return cannotServe(e);
  }
  if (pair.toLowerCase() === ZERO_ADDRESS) {
    return notAnswered('pair_not_found', `No Uniswap V2 pair exists for ${tokenIn}/${tokenOut} at block ${block}.`, { block_number: block });
  }
  try {
    token0 = await readAt(pair, pairAbi, 'token0', blockHex);
    [r0, r1] = await readAt(pair, pairAbi, 'getReserves', blockHex);
  } catch (e) {
    return cannotServe(e);
  }

  const inIsToken0 = token0.toLowerCase() === tIn.address.toLowerCase();
  const reserveIn = inIsToken0 ? r0 : r1;
  const reserveOut = inIsToken0 ? r1 : r0;
  if (reserveIn === 0n || reserveOut === 0n) {
    return notAnswered('empty_pair', `The ${tokenIn}/${tokenOut} pair has no reserves at block ${block}.`, { block_number: block, pair_address: pair });
  }
  // Uniswap V2 getAmountOut: 0.3% fee applied to the input.
  const amountInWithFee = amountIn * 997n;
  const amountOut = (amountInWithFee * reserveOut) / (reserveIn * 1000n + amountInWithFee);
  if (amountOut <= 0n) {
    return notAnswered('zero_output', `The swap of ${amountText} ${tokenIn} returns zero ${tokenOut} at block ${block}.`, { block_number: block, pair_address: pair });
  }

  const inH = fr(amountIn, 10n ** BigInt(tIn.decimals));
  const outH = fr(amountOut, 10n ** BigInt(tOut.decimals));
  const spotH = fDiv(fr(reserveOut, 10n ** BigInt(tOut.decimals)), fr(reserveIn, 10n ** BigInt(tIn.decimals)));
  const execH = fDiv(outH, inH);
  const impactPct = fMul(fSub(fr(1n), fDiv(execH, spotH)), fr(100n));

  const sentences = [
    `Swapping ${display(inH)} ${tokenIn} through the ${tokenIn}/${tokenOut} Uniswap V2 pair at block ${block} returns ${display(outH)} ${tokenOut}.`,
    `The execution price is ${display(execH, 8)} ${tokenOut} per ${tokenIn}, against a spot price of ${display(spotH, 8)} ${tokenOut} per ${tokenIn} from the pool reserves, so the price impact is ${fFixed(impactPct, 4)}%.`,
    'The 0.3% pool fee is included in the output.'
  ];

  return answered({
    verdict: 'QUOTE_COMPUTED',
    status: 'confirmed',
    summary: sentences.join(' '),
    answer: sentences[0],
    explanation: `Pair address read from the Uniswap V2 factory getPair at block ${block}. Output uses the V2 getAmountOut formula (997/1000 fee) with BigInt reserves read via getReserves at the same block. Price impact is 1 - execution price / spot price.`,
    confidence: 0.95,
    block_number: block,
    pair_address: pair,
    token_in: tokenIn,
    token_out: tokenOut,
    amount_in: display(inH),
    amount_in_base: amountIn.toString(),
    amount_out: display(outH),
    amount_out_base: amountOut.toString(),
    execution_price: fFixed(execH, 8),
    spot_price: fFixed(spotH, 8),
    price_impact_pct: fFixed(impactPct, 4),
    reserves_base: { reserve_in: reserveIn.toString(), reserve_out: reserveOut.toString(), token0 }
  });
}

/**
 * Returns an answer object when the text supplies its own order book, execution, or
 * Uniswap V2 swap at a block. Returns null otherwise.
 */
export async function answerLiquiditySnapshot(questionText) {
  const text = String(questionText ?? '').trim();
  if (!text) return null;
  if (/uniswap\s*v2/i.test(text) && /\b(swap|sell|buy|trade|push|send)\b/i.test(text)) {
    return answerV2Swap(text);
  }
  const levels = parseBook(text);
  if (levels.length > 0) return answerBook(text, levels);
  return answerExecution(text);
}
