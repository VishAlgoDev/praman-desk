/**
 * WASH_TRADING_DETECTION_GENERAL
 *
 * Devnode intent definition: "Query names a token, pool or set of wallets and
 * asks whether its trading volume is artificial: circular transfers,
 * self-dealing loops, round trips between affiliated addresses."
 *
 * Evidence layers, in order of strength:
 *  1. Transfers described in the prompt itself (A -> B -> C -> A loops).
 *  2. Live ERC-20 Transfer-log graph from public RPCs (EVM tokens).
 *  3. Live DEX pool telemetry aggregated across all pools of the token
 *     (DexScreener), with the most churned pool reported separately.
 *  4. Pool metrics stated in the prompt (volume vs TVL in any word order).
 *
 * The answer states which layers were measured. Missing layers are reported
 * as missing, never estimated.
 */
import { analyzeTokenTransferGraph, scoreTransferGraph } from './wash-onchain.mjs';

const INTENT = 'WASH_TRADING_DETECTION_GENERAL';
const EVM_CHAINS = new Set(['ethereum', 'base', 'arbitrum', 'optimism', 'polygon', 'bsc']);
const CHAIN_ALIAS = {
  eth: 'ethereum', ethereum: 'ethereum', mainnet: 'ethereum', sol: 'solana', solana: 'solana', base: 'base',
  bsc: 'bsc', bnb: 'bsc', 'bnb chain': 'bsc', binance: 'bsc', arbitrum: 'arbitrum', arb: 'arbitrum',
  polygon: 'polygon', matic: 'polygon', optimism: 'optimism', op: 'optimism', avalanche: 'avalanche', avax: 'avalanche'
};
// Majors trade far above their pool depth because of concentrated liquidity and
// routing, so high turnover alone is weak evidence for them.
const MAJORS = new Set(['USDC', 'USDT', 'DAI', 'WETH', 'ETH', 'WBTC', 'CBBTC', 'BTC', 'SOL', 'WSOL', 'USDE', 'FDUSD', 'PYUSD', 'USDBC', 'WBNB', 'BNB']);
const TICKER_STOP = new Set([
  'IS', 'THE', 'A', 'AN', 'DEX', 'USD', 'TVL', 'EVM', 'AMM', 'CEX', 'API', 'OFAC', 'NFT', 'DOES', 'SHOW', 'SIGNS', 'OF', 'ANY',
  'WASH', 'TRADING', 'TRADED', 'PAIR', 'TOKEN', 'POOL', 'CHECK', 'THERE', 'ARE', 'FOR', 'ON', 'IN', 'AND', 'OR', 'VOLUME', 'VOL',
  'LIQUIDITY', 'H', 'HR', 'HOUR', 'HOURS', 'DAY', 'DAILY', 'UNISWAP', 'RAYDIUM', 'AERODROME', 'PANCAKESWAP', 'SUSHISWAP', 'CURVE',
  'BASE', 'ETHEREUM', 'SOLANA', 'ARBITRUM', 'POLYGON', 'BSC', 'OPTIMISM', 'CHAIN', 'NETWORK', 'WALLET', 'WALLETS', 'ADDRESS',
  'CIRCULAR', 'TRANSFERS', 'AFFILIATED', 'ROUND', 'TRIP', 'TRIPS', 'SELF', 'DEALING', 'SUSPICIOUS', 'ARTIFICIAL', 'FAKE', 'REAL',
  'ORGANIC', 'VERIFY', 'DETECT', 'ANALYZE', 'ANALYSE', 'ASSESS', 'EVALUATE', 'AUDIT', 'WHETHER', 'IF', 'ITS', 'IT', 'THIS', 'THAT',
  'BETWEEN', 'LOOPS', 'LOOP', 'MANIPULATION', 'MANIPULATED', 'BEING', 'BEEN', 'HAS', 'HAVE', 'WITH', 'ONLY', 'WE', 'I', 'MY', 'OUR',
  'V2', 'V3', 'V4', 'LP', 'TX', 'TXS', 'TXNS', 'UTC', 'ETF', 'DO', 'CAN', 'YOU', 'PLEASE', 'TELL', 'ME', 'WHAT', 'HOW', 'MUCH'
]);

const r2 = (n) => Number(Number(n || 0).toFixed(2));
const fmtUsd = (n) => `$${Math.round(Number(n || 0)).toLocaleString('en-US')}`;
const short = (a) => (a && a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

function parseUsdAmount(num, unit) {
  const base = Number(String(num || '').replace(/,/g, ''));
  if (!Number.isFinite(base)) return NaN;
  const u = String(unit || '').toLowerCase();
  if (u === 'k' || u === 'thousand') return base * 1e3;
  if (u === 'm' || u === 'mm' || u === 'million') return base * 1e6;
  if (u === 'b' || u === 'bn' || u === 'billion') return base * 1e9;
  return base;
}

/** Volume and liquidity figures stated in the prompt, in either word order. */
export function parseStatedPoolMetrics(text) {
  const s = String(text || '');
  const AMT = String.raw`\$?\s*([\d][\d,]*(?:\.\d+)?)\s*(k|m|mm|b|bn|thousand|million|billion)?\b`;
  const VOL = String.raw`(?:24\s*-?\s*h(?:our)?s?\s+|daily\s+|1d\s+)?(?:trading\s+)?(?:vol(?:ume)?|turnover)`;
  const LIQ = String.raw`(?:liquidity|tvl|reserves?|pool\s+depth|locked\s+value)`;
  const grab = (re) => { const m = s.match(new RegExp(re, 'i')); return m ? parseUsdAmount(m[1], m[2]) : NaN; };
  // "$4.2M 24h volume" | "volume of $4.2M" | "vol $500k" | "24h volume: $4.2M"
  let volume = grab(`${AMT}\\s*(?:in\\s+|of\\s+)?${VOL}`);
  if (!Number.isFinite(volume)) volume = grab(`${VOL}\\s*(?:of|is|was|:|=|at|around|about|near|~)?\\s*${AMT}`);
  let liquidity = grab(`${AMT}\\s*(?:in\\s+|of\\s+)?${LIQ}`);
  if (!Number.isFinite(liquidity)) liquidity = grab(`${LIQ}\\s*(?:of|is|was|:|=|at|around|about|near|only|just|~)?\\s*(?:only\\s+|just\\s+)?${AMT}`);
  const ratioM = s.match(/(\d+(?:\.\d+)?)\s*x\s*(?:its\s+)?(?:the\s+)?(?:volume[\s/-]*(?:to[\s-]*)?(?:tvl|liquidity)|turnover|(?:tvl|liquidity)\b)/i)
    || s.match(/(?:volume[\s/-]*(?:to[\s-]*)?(?:tvl|liquidity)|turnover)\s*(?:ratio\s*)?(?:of|is|:|=|at)?\s*(\d+(?:\.\d+)?)\s*x?/i);
  const statedRatio = ratioM ? Number(ratioM[1]) : NaN;
  const out = {};
  if (Number.isFinite(volume) && volume > 0) out.volume_24h_usd = volume;
  if (Number.isFinite(liquidity) && liquidity > 0) out.liquidity_usd = liquidity;
  if (out.volume_24h_usd && out.liquidity_usd) out.turnover = out.volume_24h_usd / out.liquidity_usd;
  else if (Number.isFinite(statedRatio) && statedRatio > 0) out.turnover = statedRatio;
  return out;
}

/** Transfers described in the prompt ("wallet A sends ... to wallet B", "A -> B -> A"). */
export function parseStatedTransfers(text) {
  const s = String(text || '');
  const ID = String.raw`(0x[a-fA-F0-9]{4,40}|[A-Z]\d?|[A-Z][a-z]+)`;
  const edges = [];
  const sendRe = new RegExp(String.raw`(?:[Ww]allet|[Aa]ddress|[Aa]ccount|[Aa]ddr)\s+${ID}\s+(?:then\s+)?(?:sends?|sent|transfers?|transferred|moves?|moved|routes?|routed|pays?|paid|forwards?|forwarded|swaps?|sells?|sold)\b(?:[^.;,]|,(?=\d))*?\bto\s+(?:[Ww]allet|[Aa]ddress|[Aa]ccount|[Aa]ddr)?\s*${ID}`, 'g');
  for (const m of s.matchAll(sendRe)) edges.push([m[1].toLowerCase(), m[2].toLowerCase()]);
  // "back to wallet A" after a sender mentioned earlier in the same sentence.
  const backRe = new RegExp(String.raw`(?:[Ww]allet|[Aa]ddress|[Aa]ccount)\s+${ID}\s+(?:then\s+)?(?:sends?|sent|transfers?|transferred|returns?|returned|moves?|moved)\b(?:[^.;,]|,(?=\d))*?\bback\s+to\s+(?:[Ww]allet|[Aa]ddress|[Aa]ccount)?\s*${ID}`, 'g');
  for (const m of s.matchAll(backRe)) edges.push([m[1].toLowerCase(), m[2].toLowerCase()]);
  const arrowRe = new RegExp(String.raw`${ID}(?:\s*(?:->|→|=>|⇒)\s*${ID})+`, 'g');
  for (const m of s.matchAll(arrowRe)) {
    const nodes = m[0].split(/\s*(?:->|→|=>|⇒)\s*/).map(x => x.trim().toLowerCase()).filter(Boolean);
    for (let i = 0; i + 1 < nodes.length; i++) edges.push([nodes[i], nodes[i + 1]]);
  }
  const uniq = [...new Map(edges.filter(([a, b]) => a && b && a !== b).map(e => [e.join('>'), e])).values()];
  const adj = new Map();
  for (const [a, b] of uniq) { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); }
  // Find any directed cycle (DFS); self loops count too.
  let cycle = null;
  const visit = (node, path, onPath) => {
    if (cycle) return;
    for (const nxt of adj.get(node) || []) {
      if (onPath.has(nxt)) { cycle = [...path.slice(path.indexOf(nxt)), nxt]; return; }
      if (path.length < 8) visit(nxt, [...path, nxt], new Set([...onPath, nxt]));
    }
  };
  for (const start of adj.keys()) { if (!cycle) visit(start, [start], new Set([start])); }
  const repeated = s.match(/\b(?:repeated|repeats|repeating|looped|cycled)\s+(\d+)\s+times?\b|(\d+)\s+(?:times|round\s*trips|cycles|loops)\b/i);
  const qualitative = [
    /\bsame\s+(?:two|2|three|3|few|handful\s+of)?\s*(?:wallets?|addresses|accounts)\b/i,
    /\b(?:funded|seeded|created)\s+by\s+the\s+same\b/i,
    /\bback\s+and\s+forth\b/i,
    /\bround[\s-]?trip/i,
    /\bself[\s-]?(?:trades?|trading|dealing|transfers?)\b/i,
    /\bbuys?\s+and\s+sells?\s+(?:to|from|with)\s+(?:itself|each\s+other|one\s+another)\b/i,
    /\bnet\s+(?:position|balance)\s+(?:change\s+)?(?:of\s+)?(?:zero|0|unchanged)\b/i,
    /\bround[\s-]?robin\b/i,
    /\bcycl(?:e|es|ing|ed)\s+(?:the\s+same|tokens?|funds?|back)\b/i,
    /\b(?:funding|funded|seeded)[^.;]{0,60}?\b(?:single|same|one|common)\s+(?:exchange|cex|hot[\s-]?wallet|withdrawal|source|wallet|deployer|address)/i,
    /\balternating\s+buy\s*\/?\s*(?:and\s+)?sell|\bbuy\s+then\s+(?:\d+\s+)?sell|\bbuys?\s+(?:and|then)\s+(?:immediately\s+)?sells?\b/i,
    /\bidentical\s+(?:\d[\d.,]*\s*)?(?:[A-Z]{2,5}\s+)?(?:size|sizes|amounts?|notional|trades?|orders?|swaps?)|\bsame\s+(?:\d[\d.,]*\s*[A-Z]{2,5}|size|amount|notional)\b/i,
    /\bmatching\s+buys?\s+and\s+sells?\b|\bbuys?\s+and\s+sells?\s+within\s+\d/i,
    /\bsame\s+(?:transaction|block|tx)\b/i,
    /\bknown\s+wash[\s-]?trader\b|\bwash[\s-]?trad(?:er|ing)\s+(?:history|ring|cluster)\b/i,
    /\b(?:sybil|cluster)\s+of\s+wallets\b|\b\d+\s+wallets\b[^.;]{0,40}\b(?:same|identical|single|common)\b/i,
    /\bno\s+(?:net\s+)?change\s+in\s+(?:beneficial\s+)?ownership\b/i
  ].map(re => s.match(re)?.[0]).filter(Boolean).map(x => x.trim());
  return {
    edges: uniq,
    cycle,
    repetitions: repeated ? Number(repeated[1] || repeated[2]) : null,
    qualitative_flags: qualitative
  };
}

export function parseWashSubject(text, params = {}) {
  const s = String(text || '');
  const evm = s.match(/0x[a-fA-F0-9]{40}/);
  const sol = evm ? null : s.match(/(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/);
  const address = evm?.[0] || sol?.[0] || null;
  const chainExplicit = String(params.chain || params.network || '').toLowerCase().trim();
  const chainRe = /\b(?:on|chain|network|via|over)\s+(?:the\s+)?(ethereum|eth|mainnet|solana|sol|base|bsc|bnb\s+chain|bnb|binance|arbitrum|arb|polygon|matic|optimism|avalanche|avax)\b|\b(ethereum|solana|arbitrum|polygon|optimism|avalanche|bsc)\b|\b(base)\s+(?:chain|network|mainnet|pool|pair)\b|\((base|ethereum|solana|arbitrum|polygon|bsc|optimism)\)/i;
  const cm = s.match(chainRe);
  const chainWord = chainExplicit || (cm ? (cm[1] || cm[2] || cm[3] || cm[4]) : '');
  let chain = chainWord ? (CHAIN_ALIAS[chainWord.toLowerCase()] || chainWord.toLowerCase()) : null;
  if (!chain && sol) chain = 'solana';

  const pairM = s.match(/\b\$?([A-Za-z][A-Za-z0-9.]{1,11})\s*\/\s*\$?([A-Za-z][A-Za-z0-9.]{1,11})\b/);
  let base = null;
  let quote = null;
  if (pairM && !/^(?:tvl|liquidity|vol|volume)$/i.test(pairM[1]) && !/^(?:tvl|liquidity|vol|volume)$/i.test(pairM[2])) {
    base = pairM[1].toUpperCase();
    quote = pairM[2].toUpperCase();
  }
  if (!base) {
    const explicit = String(params.token || params.symbol || params.pair || '').trim();
    const dollar = s.match(/\$([A-Za-z][A-Za-z0-9]{1,11})\b(?![\d,.]*\s*(?:k|m|b)\b)/);
    const named = s.match(/\b(?:[Tt]oken|[Cc]oin|[Mm]emecoin|[Tt]icker|[Ss]ymbol)\s+\$?([A-Z][A-Z0-9]{1,11})\b/)
      || s.match(/\b\$?([A-Z][A-Z0-9]{1,11})\s+(?:[Tt]oken|[Cc]oin|[Mm]emecoin)\b/);
    const candidates = [explicit, dollar?.[1], named?.[1]].filter(Boolean).map(x => x.replace(/^\$/, '').toUpperCase());
    base = candidates.find(c => !TICKER_STOP.has(c) && !/^0X/.test(c)) || null;
    if (!base) {
      const caps = (s.match(/\b[A-Z][A-Z0-9]{1,9}\b/g) || []).filter(w => !TICKER_STOP.has(w) && !/^\d/.test(w));
      base = caps[0] || null;
    }
  }
  return { address, chain, base, quote };
}

async function getJson(url, timeoutMs = 4000) {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

const sym = (t) => String(t?.symbol || '').replace(/^\$/, '').toUpperCase();
const pairsOf = (j) => (Array.isArray(j) ? j : Array.isArray(j?.pairs) ? j.pairs : []);
const vol = (p) => Number(p?.volume?.h24 || 0);
const liqOf = (p) => Number(p?.liquidity?.usd || 0);

/** Resolve the token (or pool) the prompt refers to, and all its live pools. */
export async function resolvePools(subject) {
  const { address, chain, base, quote } = subject;
  let pools = [];
  let mode = 'token';
  let token = null;

  if (address) {
    const lower = address.toLowerCase();
    const reqs = [getJson(`https://api.dexscreener.com/latest/dex/tokens/${address}`)];
    if (chain) {
      reqs.push(getJson(`https://api.dexscreener.com/token-pairs/v1/${chain}/${address}`));
      reqs.push(getJson(`https://api.dexscreener.com/latest/dex/pairs/${chain}/${address}`));
    } else {
      reqs.push(getJson(`https://api.dexscreener.com/latest/dex/search?q=${address}`));
    }
    const all = (await Promise.all(reqs)).flatMap(pairsOf);
    const byPair = new Map(all.filter(Boolean).map(p => [`${p.chainId}:${String(p.pairAddress).toLowerCase()}`, p]));
    pools = [...byPair.values()];
    if (chain) {
      const onChain = pools.filter(p => p.chainId === chain);
      if (onChain.length) pools = onChain;
    }
    const exactPool = pools.find(p => String(p.pairAddress || '').toLowerCase() === lower);
    if (exactPool) {
      mode = 'pool';
      pools = [exactPool];
      token = { address: exactPool.baseToken?.address, symbol: exactPool.baseToken?.symbol, chain: exactPool.chainId };
    } else {
      const asBase = pools.filter(p => String(p.baseToken?.address || '').toLowerCase() === lower);
      const asQuote = pools.filter(p => String(p.quoteToken?.address || '').toLowerCase() === lower);
      // A token can be the base on one chain and the quote on another, so both sides are candidates
      // when the caller named no chain; picking a side first hides the canonical deployment.
      const candidates = [...new Map([...asBase, ...asQuote].map(p => [`${p.chainId}:${String(p.pairAddress).toLowerCase()}`, p])).values()];
      const scoped = chain ? candidates.filter(p => p.chainId === chain) : candidates;
      const baseSide = scoped.filter(p => String(p.baseToken?.address || '').toLowerCase() === lower);
      pools = baseSide.length ? baseSide : scoped;
      // A bridged token keeps its contract address on every chain it was copied to, so the first
      // pool in a search sample can be a minor chain. With no chain named, the deepest liquidity
      // picks the deployment the token actually trades on, and a chain the transfer-log reader can
      // query wins over one it cannot, because a graph on an unreadable chain measures nothing.
      const preferred = chain
        ? pools.find(p => p.chainId === chain)
        : [...new Set(pools.map(p => p.chainId))]
            .map(cid => ({
              cid,
              readable: EVM_CHAINS.has(cid) ? 1 : 0,
              liquidity: pools.filter(p => p.chainId === cid).reduce((sum, p) => sum + Number(p.liquidity?.usd || 0), 0)
            }))
            .sort((a, b) => (b.readable - a.readable) || (b.liquidity - a.liquidity))
            .map(c => pools.find(p => p.chainId === c.cid))[0];
      const ref = preferred || pools[0];
      const side = ref && String(ref.baseToken?.address || '').toLowerCase() === lower ? ref.baseToken : ref?.quoteToken;
      token = ref ? { address: side?.address || address, symbol: side?.symbol, chain: ref.chainId } : { address, symbol: null, chain };
    }
    return { pools, mode, token };
  }

  if (!base) return { pools: [], mode, token };
  // Majors with no chain named: use the canonical Ethereum contract instead of a
  // search sample that can return bridged copies on minor chains.
  const CANONICAL_ETH = {
    WETH: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', ETH: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    WBTC: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', USDC: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    USDT: '0xdAC17F958D2ee523a2206206994597C13D831ec7', DAI: '0x6B175474E89094C44Da98b954EedeAC495271d0F'
  };
  if ((!chain || chain === 'ethereum') && CANONICAL_ETH[base]) {
    const addr = CANONICAL_ETH[base];
    let all = pairsOf(await getJson(`https://api.dexscreener.com/token-pairs/v1/ethereum/${addr}`));
    all = all.filter(p => String(p.baseToken?.address || '').toLowerCase() === addr.toLowerCase() || String(p.quoteToken?.address || '').toLowerCase() === addr.toLowerCase());
    if (quote) {
      const q = all.filter(p => [sym(p.baseToken), sym(p.quoteToken)].includes(quote));
      if (q.length) all = q.sort((a, b) => vol(b) - vol(a)).slice(0, 1);
    }
    if (all.length) return { pools: all, mode: quote ? 'pair' : 'token', token: { address: addr, symbol: base, chain: 'ethereum' } };
  }
  const terms = [quote ? `${base}/${quote}` : base];
  if (chain) {
    terms.unshift(quote ? `${base}/${quote} ${chain}` : `${base} ${chain}`, `${base} ${chain}`);
    // DexScreener's "<ticker> <chain>" phrase search is sparse and can miss the canonical
    // token entirely; the bare ticker is queried too and results are filtered by chain below.
    terms.push(base);
  }
  // DexScreener search returns a small, shifting sample; with no chain named, sample the main chains too.
  else terms.push(...['ethereum', 'base', 'solana', 'bsc'].map(c => `${quote ? `${base}/${quote}` : base} ${c}`));
  const found = (await Promise.all(terms.map(t => getJson(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(t)}`)))).flatMap(pairsOf);
  const dedup = [...new Map(found.map(p => [`${p.chainId}:${String(p.pairAddress).toLowerCase()}`, p])).values()];
  let matches = dedup.filter(p => sym(p.baseToken) === base
    && (!quote || sym(p.quoteToken) === quote));
  if (!matches.length && quote) {
    matches = dedup.filter(p => sym(p.baseToken) === quote && sym(p.quoteToken) === base);
  }
  if (!matches.length) matches = dedup.filter(p => sym(p.quoteToken) === base);
  if (chain) {
    // The caller named a chain: never answer about a same-ticker token elsewhere.
    matches = matches.filter(p => p.chainId === chain);
    if (!matches.length) {
      // DexScreener's search returns 30 pairs and can omit the named pool while listing the same
      // token in another one: WETH/USDC on Base is missing while cbBTC/WETH on Base is not, so a
      // liquid pair answered inconclusive. Take the address the sample did give for this chain and
      // ask for every pool of that token directly.
      const wanted = [base, quote].filter(Boolean);
      for (const leg of wanted) {
        const anchor = dedup.find(p => p.chainId === chain && (sym(p.baseToken) === leg || sym(p.quoteToken) === leg));
        const anchorAddress = anchor ? (sym(anchor.baseToken) === leg ? anchor.baseToken?.address : anchor.quoteToken?.address) : null;
        if (!anchorAddress) continue;
        const all = pairsOf(await getJson(`https://api.dexscreener.com/token-pairs/v1/${chain}/${anchorAddress}`));
        const onChain = all.filter(p => p.chainId === chain && wanted.every(w => [sym(p.baseToken), sym(p.quoteToken)].includes(w)));
        if (onChain.length) {
          matches = onChain;
          mode = quote ? 'pair' : 'token';
          break;
        }
      }
    }
  } else if (['WETH', 'WBTC', 'ETH', 'CBBTC'].includes(base)) {
    const evm = matches.filter(p => EVM_CHAINS.has(p.chainId));
    if (evm.length) matches = evm;
  }
  if (!matches.length) return { pools: [], mode, token };
  // Copycat tokens share tickers. Pick the contract with the most total volume + liquidity.
  const byToken = new Map();
  for (const p of matches) {
    const side = sym(p.baseToken) === base ? p.baseToken : p.quoteToken;
    const key = `${p.chainId}:${String(side?.address || '').toLowerCase()}`;
    const g = byToken.get(key) || { chain: p.chainId, address: side?.address, symbol: side?.symbol, pools: [], weight: 0 };
    g.pools.push(p);
    // Volume and trade count dominate: copycat tokens can post huge unbacked 'liquidity'
    // with a single trade, so liquidity is only a tiebreaker here.
    g.weight += vol(p) + 50 * Number((p?.txns?.h24?.buys || 0) + (p?.txns?.h24?.sells || 0)) + 0.001 * liqOf(p);
    byToken.set(key, g);
  }
  const best = [...byToken.values()].sort((a, b) => b.weight - a.weight)[0];
  token = { address: best.address, symbol: best.symbol, chain: best.chain };
  pools = best.pools;
  if (quote) mode = 'pair';
  // Fill in pools the search did not return.
  if (!quote && best.address) {
    const more = pairsOf(await getJson(`https://api.dexscreener.com/token-pairs/v1/${best.chain}/${best.address}`));
    const merged = new Map(pools.map(p => [String(p.pairAddress).toLowerCase(), p]));
    for (const p of more) if (String(p.baseToken?.address || '').toLowerCase() === String(best.address).toLowerCase()) merged.set(String(p.pairAddress).toLowerCase(), p);
    pools = [...merged.values()];
  }
  return { pools, mode, token };
}

function poolTelemetryScore(pools, symbol) {
  const active = pools.filter(p => vol(p) > 0 || liqOf(p) > 0);
  const totalVol = active.reduce((s, p) => s + vol(p), 0);
  const totalLiq = active.reduce((s, p) => s + liqOf(p), 0);
  const buys = active.reduce((s, p) => s + Number(p?.txns?.h24?.buys || 0), 0);
  const sells = active.reduce((s, p) => s + Number(p?.txns?.h24?.sells || 0), 0);
  const txns = buys + sells;
  const turnover = totalLiq > 0 ? totalVol / totalLiq : 0;
  const isMajor = MAJORS.has(String(symbol || '').toUpperCase());
  const k = isMajor ? 3 : 1;
  // The single most churned pool with material volume (where wash flow hides).
  const ranked = active.filter(p => vol(p) >= 10000 && liqOf(p) > 0).map(p => ({ p, t: vol(p) / liqOf(p) })).sort((a, b) => b.t - a.t);
  const worst = ranked[0] || null;
  const largest = [...active].sort((a, b) => (liqOf(b) + vol(b)) - (liqOf(a) + vol(a)))[0] || null;

  const signals = [];
  let points = 0;
  if (turnover > 20 * k) { points += Math.min(50, 30 + (turnover - 20 * k)); signals.push(`EXTREME_TURNOVER:${turnover.toFixed(1)}x_24h_volume_to_liquidity`); }
  else if (turnover > 8 * k) { points += 20; signals.push(`ELEVATED_TURNOVER:${turnover.toFixed(1)}x`); }
  if (worst && worst.t > 50 * k && vol(worst.p) >= 50000 && worst.p !== largest) {
    points += 15;
    signals.push(`CHURNED_POOL:${worst.p.dexId}_${short(worst.p.pairAddress)}_${worst.t.toFixed(0)}x`);
  }
  if (!isMajor && txns >= 200 && Math.abs(buys / txns - 0.5) < 0.015) { points += 10; signals.push(`SYMMETRIC_ORDERFLOW:${buys}_buys_${sells}_sells`); }
  if (txns >= 100 && totalVol / txns < 20) { points += 8; signals.push(`MICRO_TRADE_CHURN:avg_$${(totalVol / txns).toFixed(2)}`); }
  if (totalLiq > 0 && totalLiq < 25000 && totalVol > 250000) { points += 20; signals.push(`SHALLOW_POOL_CHURN:tvl_${Math.round(totalLiq)}_vol_${Math.round(totalVol)}`); }
  return {
    points: Math.min(60, points),
    signals,
    metrics: {
      pools_analyzed: active.length,
      volume_24h_usd: r2(totalVol),
      liquidity_usd: r2(totalLiq),
      volume_to_liquidity_ratio: r2(turnover),
      buys_24h: buys,
      sells_24h: sells,
      buy_ratio: txns ? Number((buys / txns).toFixed(4)) : null,
      avg_trade_usd: txns ? r2(totalVol / txns) : null,
      major_asset_threshold_applied: isMajor
    },
    largest,
    worst: worst ? { pair: `${worst.p.baseToken?.symbol}/${worst.p.quoteToken?.symbol}`, dex: worst.p.dexId, pair_address: worst.p.pairAddress, turnover: r2(worst.t), volume_24h_usd: r2(vol(worst.p)), liquidity_usd: r2(liqOf(worst.p)) } : null
  };
}

function verdictFor(score) {
  if (score >= 60) return 'wash_trading';
  if (score >= 35) return 'likely_wash_trading';
  return 'organic';
}

export async function detectWashTrading(params = {}) {
  const text = [params.subject, params.pool, params.token, params.pair, params.query, params.question, params.prompt, params.text]
    .filter(Boolean).map(String).join(' ').replace(/\s+/g, ' ').trim();
  const asOf = new Date().toISOString();
  if (!text) {
    return { ok: false, intent: INTENT, verdict: 'inconclusive', wash_trading_detected: false, risk_score: 0, confidence: 0,
      summary: 'No token, pool, pair or wallet set supplied for wash trading analysis.', as_of: asOf };
  }

  const described = parseStatedTransfers(text);
  const stated = parseStatedPoolMetrics(text);
  const subject = parseWashSubject(text, params);
  const signals = [];
  let score = 4;
  const layers = [];

  // Words such as "round trips" or "self-dealing" in a question about a live
  // token are the thing being asked, not evidence. Only count them when the
  // prompt describes a scenario with no live token or pool to measure.
  // Keep stated facts, drop the ask. "Evaluate pair X where 14 wallets ..." keeps the where-clause;
  // "Is there wash trading?" and "check for round trips" contribute nothing.
  const IMPERATIVE = /^(?:is|are|does|do|did|check|look|verify|detect|analy[sz]e|assess|evaluate|determine|find|identify|scan|search|tell|can|could|has|have|was|were|please|confirm|investigate|review|screen|examine|explain|how|what|why|should|count|compute|calculate|estimate|quantify|classify|list|report|give|state|return|flag|measure|identify|show|describe)\b/i;
  const asserted = text.split(/(?<=[.!?;])\s+/).map(sentence => {
    const q = sentence.trim();
    const clause = q.match(/\b(?:where|in\s+which|showing|that\s+shows|whose|with)\s+(.{12,})$/i);
    if (IMPERATIVE.test(q)) return clause ? clause[1] : '';
    if (/\?\s*$/.test(q) && !/\b(?:i|we)\s+(?:see|observe|noticed?)\b|\bshows?\b|\bobserved\b/i.test(q)) return '';
    return /\b(?:whether|if\s+there|for\s+any|look\s+for|check\s+for)\b/i.test(q) && !clause ? '' : q;
  }).filter(Boolean).join(' ');
  described.qualitative_flags = parseStatedTransfers(asserted).qualitative_flags;

  // Layer 1b: per-maker buy/sell ledger stated in the prompt
  // ("Observed: 8 makers, 364 USD traded. Largest makers: 107 bought / 107 sold; 58.40 bought / 0.00 sold").
  let makerLedger = null;
  {
    const makers = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(?:USD\s*)?bought\s*\/\s*(\d[\d,]*(?:\.\d+)?)\s*(?:USD\s*)?sold/gi)]
      .map(m => ({ b: Number(m[1].replace(/,/g, '')), s: Number(m[2].replace(/,/g, '')) }));
    const totalM = text.match(/(\d[\d,]*(?:\.\d+)?)\s*(?:USD|usd|\$)\s+traded|traded\s+(?:USD\s*|\$)?(\d[\d,]*(?:\.\d+)?)/i);
    if (makers.length) {
      const tolPct = Number((text.match(/within\s+(\d+(?:\.\d+)?)\s*%/i) || [])[1] || 2);
      const traded = totalM ? Number(String(totalM[1] || totalM[2]).replace(/,/g, '')) : makers.reduce((a, m) => a + m.b + m.s, 0);
      const matched = makers.filter(m => m.b > 0 && m.s > 0 && Math.abs(m.b - m.s) / Math.max(m.b, m.s) * 100 <= tolPct);
      const matchedVol = matched.reduce((a, m) => a + m.b + m.s, 0);
      const share = traded > 0 ? Math.min(100, (matchedVol / traded) * 100) : 0;
      const makerCount = Number((text.match(/(\d+)\s+makers?\b/i) || [])[1] || makers.length);
      makerLedger = { makers_listed: makers.length, makers_total: makerCount, tolerance_pct: tolPct, matched_makers: matched.length, matched_volume_usd: Number(matchedVol.toFixed(2)), traded_usd: traded, artificial_share_pct: Number(share.toFixed(1)) };
      layers.push('prompt_maker_ledger');
      if (share >= 50) { score += 60; signals.push(`MATCHED_MAKER_VOLUME:${share.toFixed(1)}%`); }
      else if (share >= 20) { score += 35; signals.push(`MATCHED_MAKER_VOLUME:${share.toFixed(1)}%`); }
      else signals.push(`MATCHED_MAKER_VOLUME_LOW:${share.toFixed(1)}%`);
      described.qualitative_flags = described.qualitative_flags.filter(f => !/matching\s+buys|buys?\s+and\s+sells/i.test(f));
    }
  }

  // Layer 1: transfers described in the prompt.
  if (described.cycle || described.qualitative_flags.length) {
    layers.push('prompt_transfer_graph');
    if (described.cycle) {
      score += 55;
      signals.push(`CIRCULAR_TRANSFER_LOOP:${described.cycle.join('->')}`);
      if (described.repetitions && described.repetitions >= 3) { score += 15; signals.push(`REPEATED_LOOP:${described.repetitions}x`); }
    }
    if (described.qualitative_flags.length) {
      score += Math.min(60, 25 * described.qualitative_flags.length);
      if (!described.cycle && described.repetitions && described.repetitions >= 3) { score += 10; signals.push(`REPEATED_PATTERN:${described.repetitions}x`); }
      signals.push(`SELF_DEALING_PATTERN_DESCRIBED:${described.qualitative_flags.length}`);
    }
  }

  // Layer 4: metrics stated in the prompt.
  if (stated.turnover) {
    layers.push('prompt_pool_metrics');
    const t = stated.turnover;
    if (t >= 20) { score += 50 + Math.min(20, (t - 20) / 5); signals.push(`STATED_TURNOVER:${t.toFixed(1)}x_volume_to_liquidity`); }
    else if (t >= 8) { score += 32; signals.push(`STATED_ELEVATED_TURNOVER:${t.toFixed(1)}x`); }
    else signals.push(`STATED_TURNOVER_NORMAL:${t.toFixed(2)}x`);
    if (stated.liquidity_usd && stated.liquidity_usd < 25000 && stated.volume_24h_usd > 250000) { score += 10; signals.push('STATED_SHALLOW_POOL_CHURN'); }
  }

  // Layers 2 and 3 need a live subject. Skip them for purely hypothetical prompts.
  const hypothetical = Boolean(described.cycle || stated.turnover || described.qualitative_flags.length || makerLedger) && (!subject.address || Boolean(makerLedger));
  let pools = { pools: [], mode: 'token', token: null };
  let isMajorAsset = false;
  let telemetry = null;
  let graph = null;
  let graphSkip = null;
  if (!hypothetical && (subject.address || subject.base)) {
    pools = await resolvePools(subject);
    if (pools.pools.length) {
      layers.push('live_dex_pools');
      telemetry = poolTelemetryScore(pools.pools, pools.token?.symbol);
      isMajorAsset = telemetry.metrics.major_asset_threshold_applied;
      score += telemetry.points;
      signals.push(...telemetry.signals);
    }
    const tokenAddr = pools.token?.address || (subject.address?.startsWith('0x') ? subject.address : null);
    const tokenChain = pools.token?.chain || subject.chain || (tokenAddr ? 'ethereum' : null);
    if (tokenAddr && /^0x/i.test(tokenAddr) && EVM_CHAINS.has(tokenChain)) {
      graph = await analyzeTokenTransferGraph({ chain: tokenChain, token: tokenAddr });
      if (graph.ok) {
        layers.push('live_onchain_transfer_graph');
        const g = scoreTransferGraph(graph.stats, { major: isMajorAsset });
        score += g.points;
        signals.push(...g.signals);
      }
    } else if (tokenAddr && /^0x/i.test(tokenAddr)) {
      graphSkip = `no transfer-log reader for chain "${tokenChain}", so no on-chain graph was read`;
    }
  }

  if (!layers.length) {
    const what = subject.address || subject.base || text.slice(0, 80);
    return {
      ok: true, intent: INTENT, subject: what, verdict: 'inconclusive', wash_trading_detected: false, risk_score: 0, wash_volume_pct: null,
      confidence: 0.2, signals: ['NO_RESOLVABLE_TOKEN_POOL_OR_TRANSFERS'],
      summary: `INCONCLUSIVE: could not resolve "${what}" to a live DEX pool or token contract, and the question describes no transfers or pool metrics to evaluate. No verdict is given without evidence.`,
      as_of: asOf
    };
  }

  // A live market with organic telemetry and a clean transfer graph outweighs weak heuristics.
  const riskScore = Math.max(0, Math.min(98, Math.round(score)));
  let verdict = verdictFor(riskScore);
  // Too little live activity to call it either way, and nothing in the prompt to go on.
  const thinMarket = telemetry && telemetry.metrics.volume_24h_usd < 1000 && (telemetry.metrics.buys_24h + telemetry.metrics.sells_24h) < 20;
  const thinGraph = !graph?.ok || graph.stats.transfers_analyzed < 10;
  // "Organic" is a measurement, so it needs a measurement behind it: either market telemetry or a
  // transfer graph with enough transfers to judge. An address whose window held no transfers at all
  // used to read as organic on 0% wash volume, which is a clean bill of health from no observations.
  if (verdict === 'organic' && (thinMarket || thinGraph) && !layers.some(l => l.startsWith('prompt_'))) {
    verdict = 'inconclusive';
    signals.push('INSUFFICIENT_ACTIVITY');
  }
  const detected = verdict === 'wash_trading' || verdict === 'likely_wash_trading';
  // wash_volume_pct is the scored field ("share of the volume judged to be wash trading"), a number
  // in 0-100. A measured ledger share wins; a described loop covers all of the described volume; a
  // detected graph reports its measured round-trip share; and a judged-organic reading that had
  // enough activity behind it reports 0. An inconclusive verdict, a detected case with no measured
  // share and an unresolved subject all report null, because no share was measured there.
  const washShare = makerLedger
    ? makerLedger.artificial_share_pct
    : described.cycle
      ? 100
      : detected
        ? (graph?.ok && Number.isFinite(graph.stats.eoa_round_trip_volume_share_pct) ? graph.stats.eoa_round_trip_volume_share_pct : null)
        : thinGraph
          ? null
          : 0;
  const onlyPool = layers.length === 1 && layers[0] === 'live_dex_pools';
  const confidence = verdict === 'inconclusive' ? 0.35 : Number((layers.includes('live_onchain_transfer_graph') ? 0.85 : layers.includes('prompt_transfer_graph') ? 0.85 : onlyPool ? 0.65 : 0.75).toFixed(2));

  const tok = pools.token;
  const label = tok?.symbol ? `${tok.symbol}${tok.address ? ` (${short(tok.address)}${tok.chain ? `, ${tok.chain}` : ''})` : ''}` : hypothetical ? (described.cycle ? 'the described wallet loop' : 'the described pool') : (subject.address ? short(subject.address) : subject.base || 'the described activity');
  const parts = [];
  parts.push(verdict === 'inconclusive'
    ? `INCONCLUSIVE for ${label}: too little live trading and transfer activity to judge (risk ${riskScore}/100 on available data).`
    : detected
    ? `YES, ${verdict === 'wash_trading' ? 'wash trading detected' : 'likely wash trading'} for ${label} (risk ${riskScore}/100).`
    : `NO, volume on ${label} does not look wash traded (risk ${riskScore}/100).`);
  if (makerLedger) parts.push(`Stated maker ledger: ${makerLedger.matched_makers} of ${makerLedger.makers_listed} listed makers (of ${makerLedger.makers_total}) bought and sold within ${makerLedger.tolerance_pct}% of each other, carrying ${makerLedger.matched_volume_usd} of ${makerLedger.traded_usd} USD traded, so about ${makerLedger.artificial_share_pct}% of the volume looks artificial (self-matched round trips). Makers that only bought are treated as organic.`);
  if (described.cycle) parts.push(`The described transfers form a closed loop ${described.cycle.map(x => x.toUpperCase()).join(' → ')}${described.repetitions ? `, repeated ${described.repetitions} times` : ''}: value returns to its origin with no change in beneficial ownership, which is the defining pattern of wash trading.`);
  if (described.qualitative_flags.length && !described.cycle) parts.push(`The stated activity shows self-dealing patterns: ${described.qualitative_flags.slice(0, 4).map(f => `"${f}"`).join(', ')}. Trades that recycle the same funds between commonly funded or coordinated wallets create volume without a change in beneficial ownership${/random/i.test(text) ? '; randomised timing or size jitter is an evasion technique and does not make the flow organic' : ''}.`);
  if (stated.turnover) parts.push(`Stated pool metrics give ${stated.turnover.toFixed(1)}x 24h volume to liquidity${stated.volume_24h_usd && stated.liquidity_usd ? ` (${fmtUsd(stated.volume_24h_usd)} volume / ${fmtUsd(stated.liquidity_usd)} liquidity)` : ''}; organic pools usually turn over well under 5x per day.`);
  if (graph?.ok) {
    const g = graph.stats;
    parts.push(`On-chain: ${g.transfers_analyzed} ERC-20 Transfer events in blocks ${graph.from_block}-${graph.to_block} (${graph.rpc}); ${g.eoa_round_trip_pairs} wallet-to-wallet round-trip pairs carrying ${g.eoa_round_trip_volume_share_pct}% of transferred value, ${g.eoa_three_cycles} circular 3-hop loops between non-contract wallets, ${g.self_transfers} self-transfers. Round trips through pools/routers (${g.reciprocal_pairs - g.eoa_round_trip_pairs} pairs) are normal AMM flow and are not counted.${isMajorAsset ? ' For a major/payment asset, wallet-to-wallet reciprocity (exchange, custody and builder payments) is reported but not scored.' : ''}`);
  } else if (graph && !graph.ok) {
    parts.push(`On-chain transfer graph unavailable (${graph.reason}); verdict rests on the other evidence.`);
  } else if (graphSkip) {
    parts.push(`On-chain: ${graphSkip}.`);
  }
  if (telemetry) {
    const m = telemetry.metrics;
    parts.push(`DEX telemetry across ${m.pools_analyzed} pool(s): ${fmtUsd(m.volume_24h_usd)} 24h volume vs ${fmtUsd(m.liquidity_usd)} liquidity (${m.volume_to_liquidity_ratio}x), ${m.buys_24h} buys / ${m.sells_24h} sells${telemetry.worst ? `; most churned pool ${telemetry.worst.pair} on ${telemetry.worst.dex} at ${telemetry.worst.turnover}x` : ''}.`);
  }
  if (!signals.length) signals.push('NO_WASH_SIGNALS');
  const summary = parts.join(' ');

  const largest = telemetry?.largest;
  return {
    ok: true,
    intent: INTENT,
    subject: subject.address || (subject.quote ? `${subject.base}/${subject.quote}` : subject.base) || 'described transfers',
    token: tok ? { symbol: tok.symbol || null, address: tok.address || null, chain: tok.chain || null } : null,
    pair: largest ? `${largest.baseToken?.symbol}/${largest.quoteToken?.symbol}` : (subject.quote ? `${subject.base}/${subject.quote}` : null),
    chain: tok?.chain || subject.chain || null,
    dex: largest?.dexId || null,
    verdict,
    wash_trading_detected: detected,
    is_wash_trading: detected,
    risk_score: riskScore,
    wash_volume_pct: washShare,
    confidence,
    volume_24h_usd: telemetry?.metrics.volume_24h_usd ?? stated.volume_24h_usd ?? null,
    liquidity_usd: telemetry?.metrics.liquidity_usd ?? stated.liquidity_usd ?? null,
    volume_to_liquidity_ratio: telemetry?.metrics.volume_to_liquidity_ratio ?? (stated.turnover ? r2(stated.turnover) : null),
    circular_transfers_detected: Boolean(described.cycle) || (graph?.ok ? graph.stats.eoa_three_cycles > 0 || graph.stats.eoa_round_trip_volume_share_pct >= 5 : false),
    signals,
    evidence_layers: layers,
    metrics: telemetry?.metrics || (stated.turnover ? { volume_24h_usd: stated.volume_24h_usd ?? null, liquidity_usd: stated.liquidity_usd ?? null, turnover_ratio: r2(stated.turnover) } : null),
    most_churned_pool: telemetry?.worst || null,
    onchain_analysis: graph?.ok ? { chain: graph.chain, token: graph.token, from_block: graph.from_block, to_block: graph.to_block, rpc: graph.rpc, ...graph.stats } : (graph ? { available: false, reason: graph.reason } : null),
    maker_ledger: makerLedger,
    artificial_volume_pct: makerLedger ? makerLedger.artificial_share_pct : undefined,
    described_transfers: described.edges.length ? { edges: described.edges, cycle: described.cycle, repetitions: described.repetitions } : null,
    evidence: {
      sources: [
        largest?.url || null,
        telemetry ? 'https://api.dexscreener.com/latest/dex' : null,
        graph?.ok ? `eth_getLogs Transfer @ ${graph.rpc}` : null
      ].filter(Boolean)
    },
    summary,
    explanation: summary,
    answer: summary,
    as_of: asOf
  };
}
