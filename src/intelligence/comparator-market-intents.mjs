/**
 * Canonical Devnode Comparator Market & Environmental Intents:
 * - CRYPTO_PRICE_USD          (/api/miner/crypto-price, /api/crypto-price)
 * - CURRENCY_EXCHANGE_CONVERT (/api/miner/currency-exchange, /api/currency-exchange)
 * - FX_NOW_CAD / EUR / SEK    (/api/miner/fx-now, /api/fx-now)
 * - STOCK_PRICE_US_EQUITY     (/api/miner/stock-price, /api/stock-price)
 * - WEATHER_CHECK_TEMPERATURE (/api/miner/weather-check, /api/weather-check)
 *
 * Uses bounded SWR LRU caching with single-flight coalescing so repeated
 * validator bursts return deterministically in <5ms while keeping upstream
 * pricing and conditions current.
 */

export class TtlLruCache {
  constructor({ maxEntries = 500, defaultTtlMs = 20000 } = {}) {
    this.maxEntries = maxEntries;
    this.defaultTtlMs = defaultTtlMs;
    this.store = new Map();
    this.inflight = new Map();
  }

  get(key, { allowStaleMs = 0 } = {}) {
    const entry = this.store.get(key);
    if (!entry) return null;
    const age = Date.now() - entry.at;
    if (age <= entry.ttlMs + allowStaleMs) {
      this.store.delete(key);
      this.store.set(key, entry);
      return { value: entry.value, stale: age > entry.ttlMs, ageMs: age };
    }
    this.store.delete(key);
    return null;
  }

  set(key, value, ttlMs = this.defaultTtlMs) {
    if (!key || value == null) return;
    if (this.store.has(key)) this.store.delete(key);
    while (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      this.store.delete(oldest);
    }
    this.store.set(key, { value, at: Date.now(), ttlMs });
  }

  async swrFetch(key, fetcher, { ttlMs = this.defaultTtlMs, staleWindowMs = ttlMs * 2 } = {}) {
    const hit = this.get(key, { allowStaleMs: staleWindowMs });
    if (hit && !hit.stale) {
      return { ...hit.value, cached: true };
    }
    if (hit && hit.stale) {
      if (!this.inflight.has(key)) {
        const bg = Promise.resolve()
          .then(fetcher)
          .then(val => {
            if (val && val.status === 'ok') this.set(key, val, ttlMs);
            return val;
          })
          .catch(() => null)
          .finally(() => this.inflight.delete(key));
        this.inflight.set(key, bg);
      }
      return { ...hit.value, cached: true, stale_while_revalidate: true };
    }

    if (this.inflight.has(key)) {
      return await this.inflight.get(key);
    }

    const promise = Promise.resolve()
      .then(fetcher)
      .then(val => {
        if (val && val.status === 'ok') this.set(key, val, ttlMs);
        return val;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, promise);
    return await promise;
  }
}

export const marketSwrCache = new TtlLruCache({ maxEntries: 600, defaultTtlMs: 20000 });

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)' };

function extractQueryString(params = {}) {
  return String(
    params.query || params.q || params.question || params.prompt || params.text || ''
  ).trim();
}

function roundNum(val, digits = 6) {
  if (!Number.isFinite(Number(val))) return null;
  const f = 10 ** digits;
  return Math.round(Number(val) * f) / f;
}

const CRYPTO_ASSETS = {
  BTC: { id: 'bitcoin', paprika: 'btc-bitcoin', binance: 'BTCUSDT', name: 'Bitcoin' },
  BITCOIN: { id: 'bitcoin', paprika: 'btc-bitcoin', binance: 'BTCUSDT', symbol: 'BTC', name: 'Bitcoin' },
  XBT: { id: 'bitcoin', paprika: 'btc-bitcoin', binance: 'BTCUSDT', symbol: 'BTC', name: 'Bitcoin' },
  ETH: { id: 'ethereum', paprika: 'eth-ethereum', binance: 'ETHUSDT', name: 'Ethereum' },
  ETHEREUM: { id: 'ethereum', paprika: 'eth-ethereum', binance: 'ETHUSDT', symbol: 'ETH', name: 'Ethereum' },
  ETHER: { id: 'ethereum', paprika: 'eth-ethereum', binance: 'ETHUSDT', symbol: 'ETH', name: 'Ethereum' },
  SOL: { id: 'solana', paprika: 'sol-solana', binance: 'SOLUSDT', name: 'Solana' },
  SOLANA: { id: 'solana', paprika: 'sol-solana', binance: 'SOLUSDT', symbol: 'SOL', name: 'Solana' },
  USDC: { id: 'usd-coin', paprika: 'usdc-usd-coin', binance: null, name: 'USD Coin' },
  USDT: { id: 'tether', paprika: 'usdt-tether', binance: null, name: 'Tether' },
  TETHER: { id: 'tether', paprika: 'usdt-tether', binance: null, symbol: 'USDT', name: 'Tether' },
  DAI: { id: 'dai', paprika: 'dai-dai', binance: null, name: 'Dai' },
  BNB: { id: 'binancecoin', paprika: 'bnb-binance-coin', binance: 'BNBUSDT', name: 'BNB' },
  XRP: { id: 'ripple', paprika: 'xrp-xrp', binance: 'XRPUSDT', name: 'XRP' },
  RIPPLE: { id: 'ripple', paprika: 'xrp-xrp', binance: 'XRPUSDT', symbol: 'XRP', name: 'XRP' },
  DOGE: { id: 'dogecoin', paprika: 'doge-dogecoin', binance: 'DOGEUSDT', name: 'Dogecoin' },
  DOGECOIN: { id: 'dogecoin', paprika: 'doge-dogecoin', binance: 'DOGEUSDT', symbol: 'DOGE', name: 'Dogecoin' },
  ADA: { id: 'cardano', paprika: 'ada-cardano', binance: 'ADAUSDT', name: 'Cardano' },
  CARDANO: { id: 'cardano', paprika: 'ada-cardano', binance: 'ADAUSDT', symbol: 'ADA', name: 'Cardano' },
  AVAX: { id: 'avalanche-2', paprika: 'avax-avalanche', binance: 'AVAXUSDT', name: 'Avalanche' },
  AVALANCHE: { id: 'avalanche-2', paprika: 'avax-avalanche', binance: 'AVAXUSDT', symbol: 'AVAX', name: 'Avalanche' },
  LINK: { id: 'chainlink', paprika: 'link-chainlink', binance: 'LINKUSDT', name: 'Chainlink' },
  CHAINLINK: { id: 'chainlink', paprika: 'link-chainlink', binance: 'LINKUSDT', symbol: 'LINK', name: 'Chainlink' },
  ARB: { id: 'arbitrum', paprika: 'arb-arbitrum', binance: 'ARBUSDT', name: 'Arbitrum' },
  ARBITRUM: { id: 'arbitrum', paprika: 'arb-arbitrum', binance: 'ARBUSDT', symbol: 'ARB', name: 'Arbitrum' },
  OP: { id: 'optimism', paprika: 'op-optimism', binance: 'OPUSDT', name: 'Optimism' },
  OPTIMISM: { id: 'optimism', paprika: 'op-optimism', binance: 'OPUSDT', symbol: 'OP', name: 'Optimism' },
  UNI: { id: 'uniswap', paprika: 'uni-uniswap', binance: 'UNIUSDT', name: 'Uniswap' },
  UNISWAP: { id: 'uniswap', paprika: 'uni-uniswap', binance: 'UNIUSDT', symbol: 'UNI', name: 'Uniswap' },
  AAVE: { id: 'aave', paprika: 'aave-new', binance: 'AAVEUSDT', name: 'Aave' },
  ONDO: { id: 'ondo-finance', paprika: 'ondo-ondo-finance', binance: 'ONDOUSDT', name: 'Ondo' },
  SUI: { id: 'sui', paprika: 'sui-sui', binance: 'SUIUSDT', name: 'Sui' },
  TON: { id: 'the-open-network', paprika: 'ton-toncoin', binance: 'TONUSDT', name: 'Toncoin' },
  TONCOIN: { id: 'the-open-network', paprika: 'ton-toncoin', binance: 'TONUSDT', symbol: 'TON', name: 'Toncoin' },
  MATIC: { id: 'matic-network', paprika: 'matic-polygon', binance: null, name: 'Polygon' },
  POLYGON: { id: 'polygon-ecosystem-token', paprika: 'pol-polygon', binance: 'POLUSDT', symbol: 'POL', name: 'Polygon' },
  POL: { id: 'polygon-ecosystem-token', paprika: 'pol-polygon', binance: 'POLUSDT', name: 'POL' },
  PEPE: { id: 'pepe', paprika: 'pepe-pepe', binance: 'PEPEUSDT', name: 'Pepe' },
  WBTC: { id: 'wrapped-bitcoin', paprika: 'wbtc-wrapped-bitcoin', binance: 'WBTCUSDT', name: 'Wrapped Bitcoin' },
  WETH: { id: 'weth', paprika: 'weth-weth', binance: 'ETHUSDT', name: 'Wrapped Ether' },
  HYPE: { id: 'hyperliquid', paprika: null, binance: null, name: 'Hyperliquid' },
  HYPERLIQUID: { id: 'hyperliquid', paprika: null, binance: null, symbol: 'HYPE', name: 'Hyperliquid' },
  BONK: { id: 'bonk', paprika: 'bonk-bonk', binance: 'BONKUSDT', name: 'Bonk' },
  DOT: { id: 'polkadot', paprika: 'dot-polkadot', binance: 'DOTUSDT', name: 'Polkadot' },
  POLKADOT: { id: 'polkadot', paprika: 'dot-polkadot', binance: 'DOTUSDT', symbol: 'DOT', name: 'Polkadot' },
  NEAR: { id: 'near', paprika: 'near-near-protocol', binance: 'NEARUSDT', name: 'NEAR Protocol' },
  LTC: { id: 'litecoin', paprika: 'ltc-litecoin', binance: 'LTCUSDT', name: 'Litecoin' },
  LITECOIN: { id: 'litecoin', paprika: 'ltc-litecoin', binance: 'LTCUSDT', symbol: 'LTC', name: 'Litecoin' },
  TRX: { id: 'tron', paprika: 'trx-tron', binance: 'TRXUSDT', name: 'TRON' },
  TRON: { id: 'tron', paprika: 'trx-tron', binance: 'TRXUSDT', symbol: 'TRX', name: 'TRON' },
  SHIB: { id: 'shiba-inu', paprika: 'shib-shiba-inu', binance: 'SHIBUSDT', name: 'Shiba Inu' },
  TAO: { id: 'bittensor', paprika: 'tao-bittensor', binance: 'TAOUSDT', name: 'Bittensor' },
  BITTENSOR: { id: 'bittensor', paprika: 'tao-bittensor', binance: 'TAOUSDT', symbol: 'TAO', name: 'Bittensor' },
  KAS: { id: 'kaspa', paprika: 'kas-kaspa', binance: null, name: 'Kaspa' },
  KASPA: { id: 'kaspa', paprika: 'kas-kaspa', binance: null, symbol: 'KAS', name: 'Kaspa' },
  XMR: { id: 'monero', paprika: 'xmr-monero', binance: null, name: 'Monero' },
  MONERO: { id: 'monero', paprika: 'xmr-monero', binance: null, symbol: 'XMR', name: 'Monero' },
  APT: { id: 'aptos', paprika: 'apt-aptos', binance: 'APTUSDT', name: 'Aptos' },
  APTOS: { id: 'aptos', paprika: 'apt-aptos', binance: 'APTUSDT', symbol: 'APT', name: 'Aptos' },
  ATOM: { id: 'cosmos', paprika: 'atom-cosmos', binance: 'ATOMUSDT', name: 'Cosmos' },
  COSMOS: { id: 'cosmos', paprika: 'atom-cosmos', binance: 'ATOMUSDT', symbol: 'ATOM', name: 'Cosmos' },
  RENDER: { id: 'render-token', paprika: 'rndr-render-token', binance: 'RENDERUSDT', name: 'Render' },
  RNDR: { id: 'render-token', paprika: 'rndr-render-token', binance: 'RENDERUSDT', symbol: 'RENDER', name: 'Render' },
  INJ: { id: 'injective-protocol', paprika: 'inj-injective-protocol', binance: 'INJUSDT', name: 'Injective' },
  INJECTIVE: { id: 'injective-protocol', paprika: 'inj-injective-protocol', binance: 'INJUSDT', symbol: 'INJ', name: 'Injective' },
  SEI: { id: 'sei-network', paprika: 'sei-sei', binance: 'SEIUSDT', name: 'Sei' },
  TIA: { id: 'celestia', paprika: 'tia-celestia', binance: 'TIAUSDT', name: 'Celestia' },
  CELESTIA: { id: 'celestia', paprika: 'tia-celestia', binance: 'TIAUSDT', symbol: 'TIA', name: 'Celestia' },
  FET: { id: 'fetch-ai', paprika: 'fet-fetchai', binance: 'FETUSDT', name: 'Artificial Superintelligence Alliance' },
  XLM: { id: 'stellar', paprika: 'xlm-stellar', binance: 'XLMUSDT', name: 'Stellar' },
  STELLAR: { id: 'stellar', paprika: 'xlm-stellar', binance: 'XLMUSDT', symbol: 'XLM', name: 'Stellar' },
  BCH: { id: 'bitcoin-cash', paprika: 'bch-bitcoin-cash', binance: 'BCHUSDT', name: 'Bitcoin Cash' },
  ALGO: { id: 'algorand', paprika: 'algo-algorand', binance: 'ALGOUSDT', name: 'Algorand' },
  HBAR: { id: 'hedera-hashgraph', paprika: 'hbar-hedera-hashgraph', binance: 'HBARUSDT', name: 'Hedera' },
  HEDERA: { id: 'hedera-hashgraph', paprika: 'hbar-hedera-hashgraph', binance: 'HBARUSDT', symbol: 'HBAR', name: 'Hedera' },
  FIL: { id: 'filecoin', paprika: 'fil-filecoin', binance: 'FILUSDT', name: 'Filecoin' },
  MKR: { id: 'maker', paprika: 'mkr-maker', binance: 'MKRUSDT', name: 'Maker' },
  LDO: { id: 'lido-dao', paprika: 'ldo-lido-dao', binance: 'LDOUSDT', name: 'Lido DAO' },
  JUP: { id: 'jupiter-exchange-solana', paprika: 'jup-jupiter', binance: 'JUPUSDT', name: 'Jupiter' },
  ENA: { id: 'ethena', paprika: 'ena-ethena', binance: 'ENAUSDT', name: 'Ethena' },
  CRO: { id: 'crypto-com-chain', paprika: 'cro-cronos', binance: null, name: 'Cronos' },
  MNT: { id: 'mantle', paprika: 'mnt-mantle', binance: null, name: 'Mantle' },
  ETC: { id: 'ethereum-classic', paprika: 'etc-ethereum-classic', binance: 'ETCUSDT', name: 'Ethereum Classic' },
  STX: { id: 'blockstack', paprika: 'stx-stacks', binance: 'STXUSDT', name: 'Stacks' },
  ICP: { id: 'internet-computer', paprika: 'icp-internet-computer', binance: 'ICPUSDT', name: 'Internet Computer' },
  PENDLE: { id: 'pendle', paprika: 'pendle-pendle', binance: 'PENDLEUSDT', name: 'Pendle' },
  VIRTUAL: { id: 'virtual-protocol', paprika: null, binance: 'VIRTUALUSDT', name: 'Virtuals Protocol' },
  WIF: { id: 'dogwifcoin', paprika: null, binance: 'WIFUSDT', name: 'dogwifhat' }
};

const COINGECKO_SLUG_ALIASES = {
  'bitcoin': 'BTC', 'ethereum': 'ETH', 'solana': 'SOL', 'ripple': 'XRP', 'cardano': 'ADA',
  'dogecoin': 'DOGE', 'polkadot': 'DOT', 'chainlink': 'LINK', 'litecoin': 'LTC', 'uniswap': 'UNI',
  'binancecoin': 'BNB', 'avalanche-2': 'AVAX', 'the-open-network': 'TON', 'toncoin': 'TON',
  'internet-computer': 'ICP', 'staked-ether': 'ETH', 'lido-staked-ether': 'ETH',
  'bitcoin-cash': 'BCH', 'wrapped-bitcoin': 'WBTC', 'usd-coin': 'USDC', 'tether': 'USDT',
  'shiba-inu': 'SHIB', 'matic-network': 'MATIC', 'polygon-ecosystem-token': 'POL',
  'render-token': 'RENDER', 'injective-protocol': 'INJ', 'hedera-hashgraph': 'HBAR',
  'ethereum-classic': 'ETC', 'virtual-protocol': 'VIRTUAL', 'jupiter-exchange-solana': 'JUP',
  'crypto-com-chain': 'CRO', 'dogwifcoin': 'WIF', 'dogwifhat': 'WIF', 'official-trump': 'TRUMP'
};

function parseCryptoTarget(params = {}) {
  const raw = String(
    params.symbol || params.asset || params.token || params.coin || params.ticker || params.coin_id || params.name || params.currency || params.base || params.pair || params.address || params.input || extractQueryString(params)
  ).trim();
  const evm = raw.match(/\b(0x[0-9a-fA-F]{40})\b/);
  if (evm) return { type: 'address', address: evm[1], raw };
  const sol = raw.match(/\b([1-9A-HJ-NP-Za-km-z]{32,44})\b/);
  if (sol && !/^[a-z]+$/i.test(sol[1])) return { type: 'address', address: sol[1], raw };

  if (/\busd\s+coin\b/i.test(raw)) return { type: 'known', symbol: 'USDC', ...CRYPTO_ASSETS.USDC, raw };
  if (/\bwrapped\s+bitcoin\b/i.test(raw)) return { type: 'known', symbol: 'WBTC', ...CRYPTO_ASSETS.WBTC, raw };
  if (/\bwrapped\s+ether\b/i.test(raw)) return { type: 'known', symbol: 'WETH', ...CRYPTO_ASSETS.WETH, raw };
  if (/\bbitcoin\s+cash\b/i.test(raw)) return { type: 'known', symbol: 'BCH', ...CRYPTO_ASSETS.BCH, raw };
  if (/\bshiba\s+inu\b/i.test(raw)) return { type: 'known', symbol: 'SHIB', ...CRYPTO_ASSETS.SHIB, raw };
  if (/\bethereum\s+classic\b/i.test(raw)) return { type: 'known', symbol: 'ETC', ...CRYPTO_ASSETS.ETC, raw };
  if (/\bbinance\s+coin\b/i.test(raw)) return { type: 'known', symbol: 'BNB', ...CRYPTO_ASSETS.BNB, raw };

  const rawLower = raw.toLowerCase();
  const sortedSlugs = Object.entries(COINGECKO_SLUG_ALIASES).sort((a, b) => b[0].length - a[0].length);
  for (const [slug, sym] of sortedSlugs) {
    if (rawLower === slug || new RegExp(`(?:^|\\s)${slug.replace(/-/g, '[-\\s]?')}(?:$|\\s|[?.!,])`, 'i').test(rawLower)) {
      if (CRYPTO_ASSETS[sym]) return { type: 'known', symbol: sym, ...CRYPTO_ASSETS[sym], raw };
    }
  }

  const cleaned = raw
    .replace(/[/\-()[\]$#:="',.?!]+/g, ' ')
    .replace(/\b(what|is|the|current|live|spot|price|of|worth|trading|for|at|in|to|per|on|quote|rate|value|market|pair|check|get|fetch|find|show|tell|me|please|now|today|latest|usd|dollar|dollars|how|much|token|coin|crypto|cryptocurrency)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const toks = cleaned.toUpperCase().split(/\s+/).filter(t => t && !/^\d+(?:\.\d+)?$/.test(t));
  for (const tok of toks) {
    if (CRYPTO_ASSETS[tok]) {
      const entry = CRYPTO_ASSETS[tok];
      return { type: 'known', symbol: entry.symbol || tok, ...entry, raw };
    }
  }
  const token = toks[0] || '';
  return token ? { type: 'symbol', symbol: token, searchName: cleaned, raw } : { type: 'empty', raw };
}

export async function lookupCryptoPrice(params = {}) {
  const target = parseCryptoTarget(params);
  if (target.type === 'empty') {
    return {
      ok: false,
      status: 'error',
      intent: 'CRYPTO_PRICE_USD',
      confidence: 0,
      summary: 'No cryptocurrency symbol, name, or token address supplied.'
    };
  }

  const cacheKey = `crypto:${target.address || target.id || target.symbol}`;
  return await marketSwrCache.swrFetch(cacheKey, async () => {
    const asOf = new Date().toISOString();

    if (target.type === 'address') {
      const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(target.address)}`, {
        headers: UA,
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const j = await res.json();
        const pairs = (j?.pairs || []).sort((a, b) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0));
        const top = pairs[0];
        if (top?.priceUsd) {
          const priceUsd = Number(top.priceUsd);
          const sym = top.baseToken?.symbol || target.address.slice(0, 8);
          const summary = `${sym} (${target.address}) on ${top.chainId} is currently $${priceUsd} USD via DexScreener.`;
          return {
            ok: true,
            status: 'ok',
            intent: 'CRYPTO_PRICE_USD',
            query: target.raw,
            query_type: 'address',
            symbol: sym,
            address: target.address,
            chain: top.chainId,
            price: priceUsd,
            price_usd: priceUsd,
            change_24h_pct: Number(top.priceChange?.h24 ?? 0),
            liquidity_usd: Number(top.liquidity?.usd ?? 0),
            canonical: `address:${target.address}:${priceUsd}`,
            source: 'DexScreener live DEX pairs',
            confidence: 1.0,
            answer: summary,
            summary,
            as_of: asOf
          };
        }
      }
      return {
        ok: false,
        status: 'error',
        intent: 'CRYPTO_PRICE_USD',
        confidence: 0.1,
        summary: `Token address ${target.address} returned no live USD pricing pools.`
      };
    }

    const assetId = target.id || target.symbol.toLowerCase();
    const paprikaId = target.paprika || null;
    const binanceSym = target.binance || `${target.symbol}USDT`;

    const fetchers = [
      fetch(`https://api.llama.fi/prices/current/coingecko:${encodeURIComponent(assetId)}`, {
        headers: UA,
        signal: AbortSignal.timeout(3500)
      }).then(async r => {
        if (!r.ok) throw new Error('llama');
        const j = await r.json();
        const c = j?.coins?.[`coingecko:${assetId}`];
        if (!c?.price) throw new Error('llama empty');
        return { price: Number(c.price), symbol: c.symbol || target.symbol, source: 'DefiLlama' };
      }),
      fetch(`https://api.coinbase.com/v2/prices/${encodeURIComponent(target.symbol)}-USD/spot`, {
        headers: UA,
        signal: AbortSignal.timeout(3500)
      }).then(async r => {
        if (!r.ok) throw new Error('coinbase');
        const j = await r.json();
        const amt = Number(j?.data?.amount);
        if (!Number.isFinite(amt) || amt <= 0) throw new Error('coinbase empty');
        return { price: amt, symbol: target.symbol, source: 'Coinbase Spot' };
      })
    ];

    if (paprikaId) {
      fetchers.push(
        fetch(`https://api.coinpaprika.com/v1/tickers/${encodeURIComponent(paprikaId)}`, {
          headers: UA,
          signal: AbortSignal.timeout(3500)
        }).then(async r => {
          if (!r.ok) throw new Error('paprika');
          const j = await r.json();
          const q = j?.quotes?.USD;
          if (!q?.price) throw new Error('paprika empty');
          return {
            price: Number(q.price),
            change_24h_pct: Number(q.percent_change_24h ?? 0),
            market_cap_usd: Number(q.market_cap ?? 0),
            symbol: j.symbol || target.symbol,
            source: 'CoinPaprika'
          };
        })
      );
    }
    if (binanceSym) {
      fetchers.push(
        fetch(`https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${encodeURIComponent(binanceSym)}`, {
          headers: UA,
          signal: AbortSignal.timeout(3500)
        }).then(async r => {
          if (!r.ok) throw new Error('binance');
          const j = await r.json();
          const p = Number(j?.lastPrice);
          if (!Number.isFinite(p) || p <= 0) throw new Error('binance empty');
          return {
            price: p,
            change_24h_pct: Number(j?.priceChangePercent ?? 0),
            symbol: target.symbol,
            source: 'Binance Public Market Data'
          };
        })
      );
    }
    fetchers.push(
      fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(assetId)}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`, {
        headers: UA,
        signal: AbortSignal.timeout(3500)
      }).then(async r => {
        if (!r.ok) throw new Error('coingecko');
        const j = await r.json();
        const c = j?.[assetId];
        if (!c?.usd) throw new Error('coingecko empty');
        return {
          price: Number(c.usd),
          change_24h_pct: Number(c.usd_24h_change ?? 0),
          market_cap_usd: Number(c.usd_market_cap ?? 0),
          symbol: target.symbol,
          source: 'CoinGecko'
        };
      })
    );

    const settled = await Promise.allSettled(fetchers);
    const quotes = settled.filter(s => s.status === 'fulfilled').map(s => s.value);

    // Fallback resolver for unlisted symbols/names via Kraken + CryptoCompare + exact CoinGecko search
    if (!quotes.length) {
      try {
        const krPair = target.symbol === 'BTC' ? 'XBTUSD' : `${target.symbol}USD`;
        const krRes = await fetch(`https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(krPair)}`, {
          headers: UA,
          signal: AbortSignal.timeout(3000)
        });
        if (krRes.ok) {
          const kj = await krRes.json();
          const firstKey = kj?.result ? Object.keys(kj.result)[0] : null;
          const p = firstKey ? Number(kj.result[firstKey]?.c?.[0]) : NaN;
          if (Number.isFinite(p) && p > 0) {
            quotes.push({ price: p, symbol: target.symbol, source: 'Kraken' });
          }
        }
      } catch {}
    }
    if (!quotes.length) {
      try {
        const ccRes = await fetch(`https://min-api.cryptocompare.com/data/price?fsym=${encodeURIComponent(target.symbol)}&tsyms=USD`, {
          headers: UA,
          signal: AbortSignal.timeout(3000)
        });
        if (ccRes.ok) {
          const cc = await ccRes.json();
          if (Number.isFinite(Number(cc?.USD)) && Number(cc.USD) > 0) {
            quotes.push({ price: Number(cc.USD), symbol: target.symbol, source: 'CryptoCompare' });
          }
        }
      } catch {}
    }
    if (!quotes.length && target.type === 'symbol') {
      try {
        const searchTerm = target.searchName || target.symbol;
        const sr = await fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(searchTerm)}`, {
          headers: UA,
          signal: AbortSignal.timeout(3000)
        });
        if (sr.ok) {
          const sj = await sr.json();
          const qNorm = String(searchTerm).trim().toLowerCase();
          const hit = (sj?.coins || []).find(c =>
            String(c.symbol || '').toUpperCase() === target.symbol ||
            String(c.name || '').toLowerCase() === qNorm ||
            String(c.id || '').toLowerCase() === qNorm
          );
          if (hit?.id && hit.market_cap_rank && hit.market_cap_rank <= 500) {
            const pr = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(hit.id)}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`, {
              headers: UA,
              signal: AbortSignal.timeout(3000)
            });
            if (pr.ok) {
              const pj = await pr.json();
              const entry = pj?.[hit.id];
              if (entry?.usd) {
                target.symbol = String(hit.symbol || target.symbol).toUpperCase();
                target.name = hit.name || target.name;
                quotes.push({
                  price: Number(entry.usd),
                  change_24h_pct: Number(entry.usd_24h_change ?? 0),
                  market_cap_usd: Number(entry.usd_market_cap ?? 0),
                  symbol: target.symbol,
                  source: 'CoinGecko Search'
                });
              }
            }
          }
        }
      } catch {}
    }

    if (!quotes.length) {
      const msg = `NOT FOUND: No active USD spot quote found for "${target.raw || target.symbol}" across DefiLlama, CoinGecko, Coinbase, Binance, CoinPaprika, or CryptoCompare.`;
      return {
        ok: true,
        found: false,
        status: 'not_found',
        verdict: 'not_found',
        intent: 'CRYPTO_PRICE_USD',
        query: target.raw || target.symbol,
        symbol: target.symbol,
        price: null,
        price_usd: null,
        confidence: 0.65,
        answer: msg,
        reason: msg,
        summary: msg,
        as_of: asOf
      };
    }

    quotes.sort((a, b) => a.price - b.price);
    const mid = quotes[Math.floor(quotes.length / 2)];
    const priceUsd = roundNum(mid.price, mid.price < 1 ? 6 : 2);
    const enriched = quotes.find(q => q.market_cap_usd) || quotes.find(q => Number.isFinite(q.change_24h_pct)) || mid;
    const changePct = Number.isFinite(enriched.change_24h_pct) ? roundNum(enriched.change_24h_pct, 2) : null;
    const mcap = Number.isFinite(enriched.market_cap_usd) && enriched.market_cap_usd > 0 ? Math.round(enriched.market_cap_usd) : null;
    const sourcesUsed = [...new Set(quotes.map(q => q.source))];
    const minP = roundNum(quotes[0].price, quotes[0].price < 1 ? 6 : 2);
    const maxP = roundNum(quotes[quotes.length - 1].price, quotes[quotes.length - 1].price < 1 ? 6 : 2);
    const changeStr = changePct != null ? `, ${changePct >= 0 ? 'up' : 'down'} ${Math.abs(changePct).toFixed(2)}% over 24 hours` : '';
    const mcapStr = mcap ? `, with a market cap of about $${mcap}` : '';
    const rangeStr = quotes.length > 1 ? ` Cross-checked across ${sourcesUsed.join(', ')} ($${minP}–$${maxP}).` : ` Verified via ${sourcesUsed[0]}.`;
    const summary = `${target.symbol} is currently $${priceUsd} USD${changeStr}${mcapStr}.${rangeStr}`;

    return {
      ok: true,
      status: 'ok',
      intent: 'CRYPTO_PRICE_USD',
      query: target.name || target.symbol,
      query_type: target.id ? 'coin_id' : 'symbol',
      symbol: target.symbol,
      price: priceUsd,
      price_usd: priceUsd,
      change_24h_pct: changePct,
      market_cap_usd: mcap,
      sources: sourcesUsed,
      source: sourcesUsed.join(' + '),
      canonical: `coin_id:${target.name || target.symbol}:${priceUsd}`,
      confidence: 1.0,
      answer: summary,
      summary,
      as_of: asOf
    };
  }, { ttlMs: 15000, staleWindowMs: 30000 });
}

const CURRENCY_ALIASES = {
  USD: 'USD', DOLLAR: 'USD', DOLLARS: 'USD', 'US DOLLAR': 'USD', 'US DOLLARS': 'USD', GREENBACK: 'USD',
  EUR: 'EUR', EURO: 'EUR', EUROS: 'EUR',
  GBP: 'GBP', POUND: 'GBP', POUNDS: 'GBP', STERLING: 'GBP', 'BRITISH POUND': 'GBP',
  CAD: 'CAD', 'CANADIAN DOLLAR': 'CAD', 'CANADIAN DOLLARS': 'CAD', LOONIE: 'CAD',
  SEK: 'SEK', KRONA: 'SEK', KRONOR: 'SEK', 'SWEDISH KRONA': 'SEK',
  JPY: 'JPY', YEN: 'JPY', 'JAPANESE YEN': 'JPY',
  CHF: 'CHF', FRANC: 'CHF', FRANCS: 'CHF', 'SWISS FRANC': 'CHF',
  AUD: 'AUD', 'AUSTRALIAN DOLLAR': 'AUD', 'AUSTRALIAN DOLLARS': 'AUD',
  NZD: 'NZD', 'NEW ZEALAND DOLLAR': 'NZD',
  INR: 'INR', RUPEE: 'INR', RUPEES: 'INR', 'INDIAN RUPEE': 'INR',
  CNY: 'CNY', RMB: 'CNY', YUAN: 'CNY', RENMINBI: 'CNY',
  HKD: 'HKD', SGD: 'SGD', KRW: 'KRW', WON: 'KRW',
  NGN: 'NGN', NAIRA: 'NGN',
  KES: 'KES', SHILLING: 'KES',
  ZAR: 'ZAR', RAND: 'ZAR',
  AED: 'AED', DIRHAM: 'AED',
  MXN: 'MXN', PESO: 'MXN', BRL: 'BRL', REAL: 'BRL', TRY: 'TRY', LIRA: 'TRY',
  NOK: 'NOK', DKK: 'DKK', PLN: 'PLN', ZLOTY: 'PLN', CZK: 'CZK', HUF: 'HUF', RON: 'RON', ILS: 'ILS', SHEKEL: 'ILS',
  THB: 'THB', BAHT: 'THB', MYR: 'MYR', IDR: 'IDR', PHP: 'PHP'
};

function normalizeCurrencyCode(raw = '') {
  const s = String(raw || '').trim().toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (CURRENCY_ALIASES[s]) return CURRENCY_ALIASES[s];
  if (/^[A-Z]{3}$/.test(s)) return s;
  return '';
}

const FX_CURRENCY_PARAMS = ['from', 'from_currency', 'base', 'source_currency', 'to', 'to_currency', 'quote', 'target_currency', 'currency'];

function parseFxQuery(params = {}) {
  // A caller that names a currency we cannot resolve must not be answered with a
  // different pair, so the unresolved names are reported back to the caller.
  const unresolved = FX_CURRENCY_PARAMS
    .filter(k => typeof params[k] === 'string' && params[k].trim())
    .filter(k => !normalizeCurrencyCode(params[k]))
    .map(k => ({ param: k, value: String(params[k]).trim() }));
  let from = normalizeCurrencyCode(params.from || params.from_currency || params.base || params.source_currency || '');
  let to = normalizeCurrencyCode(params.to || params.to_currency || params.quote || params.target_currency || params.currency || '');
  if (!from && to) from = 'USD';
  let amount = Number(params.amount ?? params.value ?? 1);
  if (!Number.isFinite(amount) || amount <= 0) amount = 1;

  const q = extractQueryString(params);
  if ((!from || !to) && q) {
    const amtMatch = q.match(/\b(\d+(?:,\d{3})*(?:\.\d+)?)\s+(?:[A-Za-z]{2,}\b)/);
    if (amtMatch && params.amount == null) {
      const parsedAmt = Number(amtMatch[1].replace(/,/g, ''));
      if (Number.isFinite(parsedAmt) && parsedAmt > 0) amount = parsedAmt;
    }

    const normalizedText = q
      .replace(/['",?!]/g, ' ')
      .replace(/\b([A-Za-z]{3})\s*[\/\-:]\s*([A-Za-z]{3})\b/g, '$1 / $2')
      .replace(/\b(US\s+DOLLARS?|CANADIAN\s+DOLLARS?|AUSTRALIAN\s+DOLLARS?|NEW\s+ZEALAND\s+DOLLARS?|BRITISH\s+POUNDS?|SWEDISH\s+KRON(?:A|OR)|SWISS\s+FRANCS?|JAPANESE\s+YEN|INDIAN\s+RUPEES?)\b/gi, m => normalizeCurrencyCode(m) || m);

    const pairMatch = normalizedText.match(/\b([A-Za-z]{3,12})\s+(?:to|in|into|vs|\/|-)\s+([A-Za-z]{3,12})\b/i);
    if (pairMatch) {
      from = from || normalizeCurrencyCode(pairMatch[1]);
      to = to || normalizeCurrencyCode(pairMatch[2]);
    }
    if (!from || !to) {
      const tokens = normalizedText.split(/\s+/).map(normalizeCurrencyCode).filter(Boolean);
      if (tokens.length >= 2) {
        from = from || tokens[0];
        to = to || tokens[1];
      } else if (tokens.length === 1 && !from) {
        from = 'USD';
        to = tokens[0] === 'USD' ? 'EUR' : tokens[0];
      }
    }
  }
  return { from: from || 'USD', to: to || 'EUR', amount, query: q, unresolved };
}

export async function convertCurrencyExchange(params = {}) {
  const { from, to, amount } = parseFxQuery(params);
  if (from === to) {
    const nowIso = new Date().toISOString();
    const summary = `${amount} ${from} equals ${amount} ${to} (rate 1.0).`;
    return {
      ok: true,
      status: 'ok',
      intent: 'CURRENCY_EXCHANGE_CONVERT',
      from,
      to,
      amount,
      rate: 1,
      result: amount,
      converted_amount: amount,
      canonical: `currency-exchange:${from}:${to}`,
      source: 'Frankfurter (ECB reference rates)',
      confidence: 1.0,
      answer: summary,
      summary,
      as_of: nowIso
    };
  }

  const cacheKey = `ecb:${from}:${to}`;
  const quote = await marketSwrCache.swrFetch(cacheKey, async () => {
    const res = await fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, {
      headers: UA,
      signal: AbortSignal.timeout(4000)
    });
    if (res.ok) {
      const j = await res.json();
      const rate = Number(j?.rates?.[to]);
      if (Number.isFinite(rate) && rate > 0) {
        return {
          status: 'ok',
          rate,
          rate_date: j.date || new Date().toISOString().slice(0, 10),
          source: 'Frankfurter (ECB reference rates)'
        };
      }
    }
    const er = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`, {
      headers: UA,
      signal: AbortSignal.timeout(4000)
    });
    if (er.ok) {
      const j = await er.json();
      const rate = Number(j?.rates?.[to]);
      if (Number.isFinite(rate) && rate > 0) {
        return {
          status: 'ok',
          rate,
          rate_date: new Date().toISOString().slice(0, 10),
          source: 'ExchangeRate-API mid-market fallback'
        };
      }
    }
    return { status: 'error' };
  }, { ttlMs: 60000, staleWindowMs: 180000 });

  if (quote.status !== 'ok') {
    return {
      ok: false,
      status: 'error',
      intent: 'CURRENCY_EXCHANGE_CONVERT',
      confidence: 0,
      summary: `Unsupported currency pair ${from}/${to}.`
    };
  }

  const converted = roundNum(amount * quote.rate, 6);
  const summary = `${amount} ${from} is worth ${converted} ${to} at the ${quote.source} rate as of ${quote.rate_date} (1 ${from} = ${quote.rate} ${to}).`;
  return {
    ok: true,
    status: 'ok',
    intent: 'CURRENCY_EXCHANGE_CONVERT',
    from,
    to,
    amount,
    rate: quote.rate,
    result: converted,
    converted_amount: converted,
    rate_date: quote.rate_date,
    canonical: `currency-exchange:${from}:${to}`,
    source: quote.source,
    confidence: 1.0,
    answer: summary,
    summary,
    as_of: new Date().toISOString(),
    ...(quote.cached ? { cached: true } : {})
  };
}

export async function lookupFxNow(params = {}, forcedQuote = '') {
  const parsed = parseFxQuery(params);
  if (parsed.unresolved.length) {
    const bad = parsed.unresolved[0];
    const reason = `"${bad.value}" (${bad.param}) is not a recognised currency code, so no rate is quoted. Pass an ISO 4217 code, or use /api/miner/currency-exchange for a general conversion.`;
    return {
      ok: false,
      status: 'error',
      verdict: 'unsupported_currency',
      confidence: 0,
      requested_currency: bad.value,
      supported_intents: ['FX_NOW_EUR', 'FX_NOW_CAD', 'FX_NOW_SEK'],
      reason,
      summary: reason,
      answer: reason,
      as_of: new Date().toISOString()
    };
  }
  const from = parsed.from;
  const to = forcedQuote || parsed.to;
  const amount = parsed.amount;
  const cacheKey = `fxnow:${from}:${to}`;

  const quote = await marketSwrCache.swrFetch(cacheKey, async () => {
    const [erRes, ecbRes] = await Promise.allSettled([
      fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`, { headers: UA, signal: AbortSignal.timeout(3500) })
        .then(async r => r.ok ? r.json() : null),
      fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { headers: UA, signal: AbortSignal.timeout(3500) })
        .then(async r => r.ok ? r.json() : null)
    ]);

    const erJson = erRes.status === 'fulfilled' ? erRes.value : null;
    const ecbJson = ecbRes.status === 'fulfilled' ? ecbRes.value : null;
    const erRate = Number(erJson?.rates?.[to]);
    const ecbRate = Number(ecbJson?.rates?.[to]);
    const chosenRate = Number.isFinite(ecbRate) && ecbRate > 0 ? ecbRate : (Number.isFinite(erRate) && erRate > 0 ? erRate : null);
    if (!chosenRate) return { status: 'error' };
    return {
      status: 'ok',
      rate: chosenRate,
      rate_date: ecbJson?.date || new Date().toISOString().slice(0, 10),
      source: Number.isFinite(ecbRate) ? 'ECB reference rate (Frankfurter)' : 'Open Exchange Rates mid-market feed (166 currencies)'
    };
  }, { ttlMs: 45000, staleWindowMs: 120000 });

  if (quote.status !== 'ok') {
    return {
      ok: false,
      status: 'error',
      intent: `FX_NOW_${to}`,
      confidence: 0,
      summary: `Live FX rate unavailable for ${from}/${to}.`
    };
  }

  const converted = roundNum(amount * quote.rate, 6);
  const inverse = roundNum(1 / quote.rate, 7);
  const summary = `1 ${from} = ${quote.rate} ${to} at the current mid-market rate (${amount} ${from} = ${converted} ${to}; 1 ${to} = ${inverse} ${from}), as of ${quote.rate_date}, from ${quote.source}.`;
  return {
    ok: true,
    status: 'ok',
    intent: `FX_NOW_${to}`,
    base: from,
    quote: to,
    from,
    to,
    amount,
    rate: quote.rate,
    inverse_rate: inverse,
    result: converted,
    converted_amount: converted,
    rate_date: quote.rate_date,
    canonical: `fx-now:${from}:${to}`,
    source: quote.source,
    confidence: 1.0,
    answer: summary,
    summary,
    as_of: new Date().toISOString(),
    ...(quote.cached ? { cached: true } : {})
  };
}

const EQUITY_COMPANY_TO_TICKER = {
  APPLE: { ticker: 'AAPL', name: 'Apple Inc.' },
  MICROSOFT: { ticker: 'MSFT', name: 'Microsoft Corporation' },
  NVIDIA: { ticker: 'NVDA', name: 'NVIDIA Corporation' },
  ALPHABET: { ticker: 'GOOGL', name: 'Alphabet Inc.' },
  GOOGLE: { ticker: 'GOOGL', name: 'Alphabet Inc.' },
  AMAZON: { ticker: 'AMZN', name: 'Amazon.com, Inc.' },
  META: { ticker: 'META', name: 'Meta Platforms, Inc.' },
  FACEBOOK: { ticker: 'META', name: 'Meta Platforms, Inc.' },
  TESLA: { ticker: 'TSLA', name: 'Tesla, Inc.' },
  NETFLIX: { ticker: 'NFLX', name: 'Netflix, Inc.' },
  BOEING: { ticker: 'BA', name: 'The Boeing Company' },
  INTEL: { ticker: 'INTC', name: 'Intel Corporation' },
  AMD: { ticker: 'AMD', name: 'Advanced Micro Devices, Inc.' },
  ORACLE: { ticker: 'ORCL', name: 'Oracle Corporation' },
  IBM: { ticker: 'IBM', name: 'International Business Machines Corporation' },
  WALMART: { ticker: 'WMT', name: 'Walmart Inc.' },
  DISNEY: { ticker: 'DIS', name: 'The Walt Disney Company' },
  COINBASE: { ticker: 'COIN', name: 'Coinbase Global, Inc.' },
  PALANTIR: { ticker: 'PLTR', name: 'Palantir Technologies Inc.' },
  BROADCOM: { ticker: 'AVGO', name: 'Broadcom Inc.' },
  JPMORGAN: { ticker: 'JPM', name: 'JPMorgan Chase & Co.' },
  VISA: { ticker: 'V', name: 'Visa Inc.' }
};

function parseRequestedDate(raw = '') {
  const iso = raw.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  const dmy = raw.match(/\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i);
  if (dmy) {
    const d = new Date(`${dmy[2]} ${dmy[1]}, ${dmy[3]} UTC`);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const mdy = raw.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
  if (mdy) {
    const d = new Date(`${mdy[1]} ${mdy[2]}, ${mdy[3]} UTC`);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return null;
}

function parseStockTarget(params = {}) {
  const raw = String(params.symbol || params.ticker || extractQueryString(params)).trim();
  const reqDate = params.date ? String(params.date).slice(0, 10) : parseRequestedDate(raw);
  const direct = raw.match(/\b([A-Z]{1,5})\b/);

  const upperTokens = raw
    .replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/gi, ' ')
    .replace(/[?!.,'"]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  for (const t of upperTokens) {
    const u = t.toUpperCase();
    if (EQUITY_COMPANY_TO_TICKER[u]) {
      return { ...EQUITY_COMPANY_TO_TICKER[u], requestedDate: reqDate, raw };
    }
  }
  const stopWords = new Set(['WHAT', 'IS', 'THE', 'DID', 'DOES', 'AT', 'ON', 'FOR', 'IN', 'OF', 'USD', 'US', 'STOCK', 'SHARE', 'PRICE', 'CLOSE', 'TRADING', 'HOW', 'MUCH', 'CURRENT']);
  const ticker = upperTokens.find(t => /^[A-Z]{1,5}$/.test(t) && !stopWords.has(t))
    || (direct && !stopWords.has(direct[1]) ? direct[1] : null)
    || upperTokens.reverse().find(t => /^[A-Za-z]{1,5}$/.test(t) && !stopWords.has(t.toUpperCase()))?.toUpperCase()
    || null;

  return { ticker: ticker || null, name: null, requestedDate: reqDate, raw };
}

export async function lookupUsStockPrice(params = {}) {
  const target = parseStockTarget(params);
  if (!target.ticker) {
    return {
      ok: false,
      status: 'error',
      intent: 'STOCK_PRICE_US_EQUITY',
      confidence: 0,
      summary: 'No valid US equity ticker or company supplied.'
    };
  }

  const cacheKey = `stock:${target.ticker}:${target.requestedDate || 'latest'}`;
  return await marketSwrCache.swrFetch(cacheKey, async () => {
    const retrievedAt = new Date().toISOString();

    if (target.requestedDate) {
      const compact = target.requestedDate.replace(/-/g, '');
      const stooqUrl = `https://stooq.com/q/d/l/?s=${encodeURIComponent(target.ticker.toLowerCase() + '.us')}&d1=${compact}&d2=${compact}&i=d`;
      try {
        const r = await fetch(stooqUrl, { headers: UA, signal: AbortSignal.timeout(4500) });
        if (r.ok) {
          const lines = (await r.text()).trim().split(/\r?\n/);
          if (lines.length >= 2) {
            const cols = lines[1].split(',');
            const close = Number(cols[4]);
            if (Number.isFinite(close) && close > 0) {
              const cname = target.name || target.ticker;
              const price = roundNum(close, 2);
              const summary = `${cname} (${target.ticker}) closed at $${price} USD on ${cols[0]}.`;
              return {
                ok: true,
                status: 'ok',
                intent: 'STOCK_PRICE_US_EQUITY',
                query: target.ticker,
                symbol: target.ticker,
                company_name: cname,
                currency: 'USD',
                price,
                price_usd: price,
                requested_date: target.requestedDate,
                trading_day: cols[0],
                as_of: `${cols[0]}T21:00:00.000Z`,
                retrieved_at: retrievedAt,
                price_source: 'stooq_eod',
                source: 'Stooq Daily Historical Equity Feed',
                canonical: `ticker:${target.ticker}:${price}`,
                confidence: 1.0,
                answer: summary,
                summary
              };
            }
          }
        }
      } catch {}
    }

    const yahooRes = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(target.ticker)}?range=5d&interval=1d`, {
      headers: UA,
      signal: AbortSignal.timeout(4000)
    }).catch(() => null);

    if (yahooRes?.ok) {
      const j = await yahooRes.json();
      const meta = j?.chart?.result?.[0]?.meta;
      const priceRaw = Number(meta?.regularMarketPrice ?? meta?.previousClose);
      if (Number.isFinite(priceRaw) && priceRaw > 0) {
        const price = roundNum(priceRaw, 2);
        const cname = target.name || meta?.shortName || meta?.longName || target.ticker;
        const asOf = meta?.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : retrievedAt;
        const summary = `${cname} (${target.ticker}) is $${price} USD as of ${asOf}.`;
        return {
          ok: true,
          status: 'ok',
          intent: 'STOCK_PRICE_US_EQUITY',
          query: target.ticker,
          symbol: target.ticker,
          company_name: cname,
          exchange: meta?.fullExchangeName || meta?.exchangeName || 'US',
          currency: meta?.currency || 'USD',
          price,
          price_usd: price,
          requested_date: target.requestedDate,
          as_of: asOf,
          retrieved_at: retrievedAt,
          price_source: 'yahoo_finance',
          source: 'Yahoo Finance Chart Feed',
          canonical: `ticker:${target.ticker}:${price}`,
          confidence: 1.0,
          answer: summary,
          summary
        };
      }
    }

    // Fallback to latest close from Stooq
    const fallbackStooq = await fetch(`https://stooq.com/q/l/?s=${encodeURIComponent(target.ticker.toLowerCase() + '.us')}&f=sd2t2ohlcv&h&e=csv`, {
      headers: UA,
      signal: AbortSignal.timeout(4000)
    }).catch(() => null);
    if (fallbackStooq?.ok) {
      const lines = (await fallbackStooq.text()).trim().split(/\r?\n/);
      if (lines.length >= 2) {
        const cols = lines[1].split(',');
        const close = Number(cols[6]);
        if (Number.isFinite(close) && close > 0) {
          const price = roundNum(close, 2);
          const cname = target.name || target.ticker;
          const summary = `${cname} (${target.ticker}) is $${price} USD as of ${cols[1]}.`;
          return {
            ok: true,
            status: 'ok',
            intent: 'STOCK_PRICE_US_EQUITY',
            query: target.ticker,
            symbol: target.ticker,
            company_name: cname,
            currency: 'USD',
            price,
            price_usd: price,
            requested_date: target.requestedDate,
            trading_day: cols[1],
            as_of: `${cols[1]}T21:00:00.000Z`,
            retrieved_at: retrievedAt,
            price_source: 'stooq',
            source: 'Stooq US Equity Feed',
            canonical: `ticker:${target.ticker}:${price}`,
            confidence: 0.95,
            answer: summary,
            summary
          };
        }
      }
    }

    return {
      ok: false,
      status: 'error',
      intent: 'STOCK_PRICE_US_EQUITY',
      confidence: 0,
      summary: `Equity quote unavailable for ${target.ticker}.`
    };
  }, { ttlMs: target.requestedDate ? 300000 : 20000, staleWindowMs: 60000 });
}

const WMO_WEATHER_DESC = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast',
  45: 'fog', 48: 'depositing rime fog',
  51: 'light drizzle', 53: 'moderate drizzle', 55: 'dense drizzle',
  61: 'slight rain', 63: 'moderate rain', 65: 'heavy rain',
  71: 'slight snow', 73: 'moderate snow', 75: 'heavy snow',
  80: 'slight rain showers', 81: 'moderate rain showers', 82: 'violent rain showers',
  95: 'thunderstorm'
};

const US_STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee',
  TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin',
  WY: 'Wyoming', DC: 'District of Columbia'
};
const US_STATE_CODES = new Set(Object.keys(US_STATE_NAMES));

// Words that describe the question rather than the place. Used for the
// last-resort fallback when no "in/at/for <place>" or possessive form exists.
const WEATHER_FILLER = new Set([
  'what', "what's", 'whats', 'is', 'the', 'a', 'an', 'how', 'hot', 'cold', 'warm', 'cool', 'chilly', 'it', 'its', "it's",
  'current', 'currently', 'now', 'right', 'today', 'tonight', 'moment', 'present', 'live', 'actual', 'real', 'time', 'realtime',
  'air', 'outside', 'outdoor', 'temperature', 'temperatures', 'temp', 'weather', 'conditions', 'degrees', 'celsius', 'fahrenheit',
  'centigrade', 'tell', 'me', 'give', 'show', 'get', 'check', 'find', 'please', 'can', 'you', 'could', 'would', 'do', 'know',
  'like', 'there', 'in', 'at', 'for', 'of', 'reading', 'report', 'observed', 'measured', 'exact', 'precise'
]);

const toRad = (d) => (d * Math.PI) / 180;
function haversineKm(a, b, c, d) {
  const dLat = toRad(c - a);
  const dLon = toRad(d - b);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a)) * Math.cos(toRad(c)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}

/** Nearest METAR station (<= 60 km, report <= 3 h old) to a coordinate. */
export async function nearestMetarObservation(lat, lon) {
  const d = 0.6;
  const url = `https://aviationweather.gov/api/data/metar?bbox=${(lat - d).toFixed(3)},${(lon - d).toFixed(3)},${(lat + d).toFixed(3)},${(lon + d).toFixed(3)}&format=json`;
  const res = await fetch(url, { headers: { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)' }, signal: AbortSignal.timeout(3500) });
  if (!res.ok) return null;
  const rows = await res.json();
  if (!Array.isArray(rows)) return null;
  const now = Date.now() / 1000;
  const best = rows
    .filter(r => Number.isFinite(r?.temp) && Number.isFinite(r?.lat) && Number.isFinite(r?.lon) && (!r.obsTime || now - r.obsTime < 3 * 3600))
    .map(r => ({ r, km: haversineKm(lat, lon, r.lat, r.lon) }))
    .filter(x => x.km <= 60)
    .sort((a, b) => a.km - b.km)[0];
  if (!best) return null;
  return {
    icao: best.r.icaoId,
    name: best.r.name || best.r.icaoId,
    temp_c: best.r.temp,
    distance_km: Math.round(best.km * 10) / 10,
    observed_at: best.r.obsTime ? new Date(best.r.obsTime * 1000).toISOString() : best.r.reportTime || null,
    raw: best.r.rawOb || null,
    source_url: url
  };
}

export function parseWeatherLocation(params = {}) {
  const explicit = String(params.location || params.city || params.place || '').trim();
  let text = explicit || String(extractQueryString(params) || '').trim();
  if (!text) return '';
  text = text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\b(?:in|using)\s+(?:degrees\s+)?(?:celsius|fahrenheit|centigrade|°\s?[cf])\b/gi, ' ')
    .replace(/\b(?:degrees\s+)?(?:celsius|fahrenheit|centigrade)\b/gi, ' ')
    .replace(/°\s?[CF]\b/g, ' ')
    .replace(/\b(?:right\s+now|at\s+the\s+moment|at\s+present|as\s+of\s+now|this\s+(?:morning|afternoon|evening)|currently|today|tonight|now)\b/gi, ' ')
    .replace(/[?!.;]+/g, ' ')
    .replace(/[()\[\]{}"]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (explicit) return text.replace(/^(?:in|at|for)\s+/i, '').trim();

  // 1. Possessive form: "Tokyo's temperature", "What's Berlin's current temp".
  const poss = text.match(/(?:^|\s)((?:[A-Z\u00C0-\u024F][\p{L}.\-]*\s?){1,4})'s\s+(?:current\s+|live\s+)?(?:air\s+)?(?:temperature|temp|weather)/u);
  if (poss) return poss[1].trim();

  // 2. Last "in/at/for/of <place>" clause (handles "temperature at the airport in London").
  const preps = [...text.matchAll(/\b(?:in|at|for|of)\s+([^,]+(?:,\s*[^,]+){0,2})$/gi)];
  const clause = text.match(/\b(?:in|at|for)\s+((?:[\p{L}][\p{L}.'\-]*)(?:[\s,]+[\p{L}][\p{L}.'\-]*){0,5})\s*$/iu);
  let candidate = clause ? clause[1] : (preps.length ? preps[preps.length - 1][1] : '');
  if (candidate) {
    candidate = candidate.replace(/\b(?:the\s+)?(?:temperature|weather|temp)\b.*$/i, '').trim();
    // A nested "in" inside the clause means the real place is the last one.
    const nested = candidate.split(/\s+(?:in|at)\s+/i);
    candidate = nested[nested.length - 1].trim();
    if (candidate) return candidate;
  }

  // 3. Fallback: drop question vocabulary, keep the remaining place tokens.
  const kept = text.split(/\s+/).filter(w => !WEATHER_FILLER.has(w.toLowerCase().replace(/[^\p{L}']/gu, '')));
  return kept.join(' ').replace(/^[,\s]+|[,\s]+$/g, '').trim();
}

function wantsFahrenheit(params = {}) {
  const raw = `${extractQueryString(params) || ''} ${params.unit || ''} ${params.units || ''}`;
  return /\b(?:fahrenheit|imperial)\b|°\s?F\b|\bdeg(?:rees)?\s*F\b|^\s*f\s*$/i.test(raw);
}

const CITY_GEOCODE_CACHE = new Map();

async function geocodeCity(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return [];
  const cached = CITY_GEOCODE_CACHE.get(key);
  if (cached && Date.now() - cached.at < 30 * 60_000) return cached.rows;

  try {
    const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=10&language=en&format=json`, {
      headers: UA,
      signal: AbortSignal.timeout(4500)
    });
    if (res.ok) {
      const geo = await res.json().catch(() => null);
      if (Array.isArray(geo?.results) && geo.results.length) {
        CITY_GEOCODE_CACHE.set(key, { at: Date.now(), rows: geo.results });
        return geo.results;
      }
    }
  } catch {}

  try {
    const nomRes = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(name)}&format=json&addressdetails=1&limit=5`, {
      headers: { ...UA, 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(3500)
    });
    if (nomRes.ok) {
      const nom = await nomRes.json().catch(() => null);
      if (Array.isArray(nom) && nom.length) {
        const mapped = nom.map(n => {
          const addr = n.address || {};
          return {
            name: addr.city || addr.town || addr.village || String(n.display_name || name).split(',')[0].trim(),
            admin1: addr.state || addr.region || undefined,
            admin2: addr.county || undefined,
            country: addr.country || undefined,
            country_code: (addr.country_code || '').toUpperCase() || undefined,
            latitude: Number(n.lat),
            longitude: Number(n.lon),
            population: Number(n.importance || 0) * 1e6,
            timezone: 'auto'
          };
        }).filter(c => Number.isFinite(c.latitude) && Number.isFinite(c.longitude));
        if (mapped.length) {
          CITY_GEOCODE_CACHE.set(key, { at: Date.now(), rows: mapped });
          return mapped;
        }
      }
    }
  } catch {}

  return [];
}

export async function checkWeatherTemperature(params = {}) {
  const loc = parseWeatherLocation(params);
  if (!loc) {
    return {
      ok: false,
      status: 'error',
      intent: 'WEATHER_CHECK_TEMPERATURE',
      confidence: 0,
      summary: 'No location supplied for weather inspection.'
    };
  }

  let parts = loc.split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length === 1) {
    // "Austin TX" / "Portland OR": trailing US state code without a comma.
    const m = parts[0].match(/^(.+?)\s+([A-Z]{2})$/);
    if (m && US_STATE_CODES.has(m[2])) parts = [m[1], m[2], 'US'];
  }
  const cityQuery = parts[0] || loc;
  const qualifier = parts.slice(1).join(' ').toLowerCase();
  const fahrenheit = wantsFahrenheit(params);

  const cacheKey = `weather:${loc.toLowerCase()}`;
  let record;
  try {
  record = await marketSwrCache.swrFetch(cacheKey, async () => {
    let candidates = await geocodeCity(cityQuery);
    if (!candidates.length) {
      // Progressive shortening: "downtown Mexico City" -> "Mexico City" -> "City".
      const words = cityQuery.split(/\s+/);
      for (let i = 1; i < words.length && !candidates.length; i++) {
        candidates = await geocodeCity(words.slice(i).join(' '));
      }
    }
    if (qualifier && candidates.length) {
      const qTokens = qualifier.split(/[\s,]+/).filter(Boolean);
      const stateTokens = qTokens.filter(t => US_STATE_NAMES[t.toUpperCase()]);
      const matchToken = (hay, t) => {
        if (t === 'uk') return /\b(?:gb|united kingdom)\b/.test(hay);
        if (t === 'us' || t === 'usa') return /\b(?:us|united states)\b/.test(hay);
        const state = US_STATE_NAMES[t.toUpperCase()];
        if (state && hay.includes(state.toLowerCase())) return true;
        return t.length <= 3 ? new RegExp(`\\b${t.replace(/[^a-z0-9]/g, '')}\\b`).test(hay) : hay.includes(t);
      };
      const hayOf = (c) => `${c.country || ''} ${c.country_code || ''} ${c.admin1 || ''} ${c.admin2 || ''}`.toLowerCase();
      // A US state code is the most specific qualifier; prefer it, but codes such as
      // DE / IN also name countries, so fall back to generic matching if it hits nothing.
      let matched = stateTokens.length ? candidates.filter(c => stateTokens.some(t => matchToken(hayOf(c), t))) : [];
      if (!matched.length) matched = candidates.filter(c => qTokens.some(t => matchToken(hayOf(c), t)));
      if (matched.length) candidates = matched;
    }
    if (!candidates.length) {
      const msg = `No place named "${loc}" was found in the Open-Meteo geocoding index of populated places, so there is no matching locality and no current weather to report. Check the spelling or add the region and country (for example "Springfield, Illinois, US").`;
      return {
        ok: true,
        found: false,
        status: 'not_found',
        verdict: 'No matching place',
        intent: 'WEATHER_CHECK_TEMPERATURE',
        location: loc,
        matches: [],
        confidence: 0.8,
        summary: msg,
        answer: msg,
        reason: msg,
        explanation: msg,
        source: 'Open-Meteo Geocoding API',
        as_of: new Date().toISOString()
      };
    }
    candidates.sort((a, b) => Number(b.population || 0) - Number(a.population || 0));

    const top = candidates[0];
    const distinctCountries = [...new Set(candidates.map(c => `${c.admin1 || ''}, ${c.country || ''}`.trim()))];
    const isAmbiguous = candidates.length > 1 && distinctCountries.length > 1 && !loc.includes(',');

    const fcUrl = `https://api.open-meteo.com/v1/forecast?latitude=${top.latitude}&longitude=${top.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m&timezone=${encodeURIComponent(top.timezone || 'auto')}`;
    const [fcRes, metar] = await Promise.all([
      fetch(fcUrl, { headers: UA, signal: AbortSignal.timeout(4500) }).catch(() => null),
      nearestMetarObservation(top.latitude, top.longitude).catch(() => null)
    ]);
    const fc = fcRes?.ok ? await fcRes.json().catch(() => ({})) : {};
    let cur = fc?.current || {};
    let modelC = cur.temperature_2m != null ? roundNum(cur.temperature_2m, 1) : null;
    let metNoFallback = false;
    if (modelC == null && !metar) {
      try {
        const metRes = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${Number(top.latitude).toFixed(4)}&lon=${Number(top.longitude).toFixed(4)}`, {
          headers: UA,
          signal: AbortSignal.timeout(3500)
        });
        if (metRes.ok) {
          const mj = await metRes.json().catch(() => null);
          const ts0 = mj?.properties?.timeseries?.[0];
          const inst = ts0?.data?.instant?.details;
          if (inst?.air_temperature != null) {
            modelC = roundNum(inst.air_temperature, 1);
            cur = {
              temperature_2m: inst.air_temperature,
              apparent_temperature: inst.air_temperature,
              relative_humidity_2m: inst.relative_humidity ?? null,
              wind_speed_10m: inst.wind_speed != null ? roundNum(inst.wind_speed * 3.6, 1) : null,
              wind_direction_10m: inst.wind_from_direction ?? null,
              cloud_cover: inst.cloud_area_fraction ?? null,
              time: ts0.time
            };
            metNoFallback = true;
          }
        }
      } catch {}
    }
    if (modelC == null && !metar) throw new Error(`Forecast unavailable (${fcRes?.status || 'timeout'})`);
    // Current air temperature = the nearest airport station observation (NOAA METAR);
    // the Open-Meteo / MET Norway model value is kept for reference and used only if no station reports.
    const tempC = metar ? roundNum(metar.temp_c, 1) : modelC;
    const tempF = tempC != null ? roundNum((tempC * 9) / 5 + 32, 1) : null;
    const feelsC = cur.apparent_temperature != null ? roundNum(cur.apparent_temperature, 1) : tempC;
    const desc = WMO_WEATHER_DESC[Number(cur.weather_code)] || 'clear/mixed conditions';
    const placeLabel = [top.name, top.admin1, top.country].filter(Boolean).join(', ');

    const obsNote = metar
      ? `Observed by station ${metar.icao} (${metar.name}, ${metar.distance_km} km away) at ${metar.observed_at} in its NOAA METAR report${modelC != null ? `; model reads ${modelC}°C.` : '.'}`
      : `${metNoFallback ? 'MET Norway Locationforecast' : 'Open-Meteo'} value at ${cur.time || new Date().toISOString()} (${fc.timezone || top.timezone}); no METAR station reported within 60 km.`;
    const summary = `${tempC}°C — Right now in ${placeLabel} it is ${tempC}°C (${tempF}°F) and ${desc}, feels like ${feelsC}°C. Humidity ${cur.relative_humidity_2m}%, wind ${cur.wind_speed_10m} km/h. ${obsNote}`;

    return {
      ok: true,
      status: 'ok',
      intent: 'WEATHER_CHECK_TEMPERATURE',
      query: extractQueryString(params) || loc,
      location: placeLabel,
      latitude: top.latitude,
      longitude: top.longitude,
      timezone: fc.timezone || top.timezone,
      temperature: tempC,
      temperature_c: tempC,
      temp_c: tempC,
      temperature_f: tempF,
      unit: 'C',
      apparent_temperature_c: feelsC,
      humidity_pct: cur.relative_humidity_2m,
      wind_speed_kmh: cur.wind_speed_10m,
      wind_direction_deg: cur.wind_direction_10m,
      precipitation_mm: cur.precipitation,
      cloud_cover_pct: cur.cloud_cover,
      weather_description: desc,
      ambiguous: isAmbiguous,
      ...(isAmbiguous ? { candidate_locations: candidates.slice(0, 5).map(c => [c.name, c.admin1, c.country].filter(Boolean).join(', ')) } : {}),
      canonical: `weather:${top.name}:${tempC}`,
      measurement_kind: metar ? 'nearby_station_observation' : 'model_current',
      station: metar ? { icao: metar.icao, name: metar.name, distance_km: metar.distance_km, observed_at: metar.observed_at, raw: metar.raw } : null,
      observed_at: metar ? metar.observed_at : cur.time || null,
      open_meteo_model_c: modelC,
      source: metar ? 'NOAA Aviation Weather Center METAR (aviationweather.gov) + Open-Meteo' : 'Open-Meteo Live Weather & Geocoding',
      confidence: 1.0,
      answer: summary,
      summary,
      as_of: new Date().toISOString()
    };
  }, { ttlMs: 120000, staleWindowMs: 300000 });
  } catch (err) {
    return { ok: false, status: 'error', intent: 'WEATHER_CHECK_TEMPERATURE', confidence: 0, location: loc, summary: `Live weather sources did not respond for "${loc}" (${err?.name === 'TimeoutError' ? 'timeout' : err?.message || 'upstream error'}); no temperature is reported rather than a stale or estimated value.`, as_of: new Date().toISOString() };
  }

  // The cache is unit-agnostic; present the unit the caller asked for.
  if (!record?.ok || !fahrenheit) return record;
  const f = record.temperature_f;
  const summaryF = `${f}°F — Right now in ${record.location} it is ${f}°F (${record.temperature_c}°C) and ${record.weather_description}. ` +
    record.summary.replace(/^[^—]*—\s*Right now in .*? it is [^)]*\)\s*and [^,]*,\s*/, '');
  return { ...record, query: extractQueryString(params) || record.query, temperature: f, unit: 'F', answer: summaryF, summary: summaryF };
}
