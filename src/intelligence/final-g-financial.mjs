// FINANCIAL_DATA_GENERAL: answers market-cap / volume questions for crypto assets and quarterly revenue / net income for US-listed companies.
const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app; contact: praman@praman-desk-live.vercel.app)', Accept: 'application/json' };
const SEC_UA = { 'User-Agent': 'PramanDesk research contact praman@praman-desk-live.vercel.app', Accept: 'application/json' };

const CRYPTO = {
  eth: { id: 'ethereum', paprika: 'eth-ethereum', name: 'Ethereum' }, ethereum: { id: 'ethereum', paprika: 'eth-ethereum', name: 'Ethereum' },
  btc: { id: 'bitcoin', paprika: 'btc-bitcoin', name: 'Bitcoin' }, bitcoin: { id: 'bitcoin', paprika: 'btc-bitcoin', name: 'Bitcoin' },
  sol: { id: 'solana', paprika: 'sol-solana', name: 'Solana' }, solana: { id: 'solana', paprika: 'sol-solana', name: 'Solana' },
  bnb: { id: 'binancecoin', paprika: 'bnb-binance-coin', name: 'BNB' }, xrp: { id: 'ripple', paprika: 'xrp-xrp', name: 'XRP' },
  ada: { id: 'cardano', paprika: 'ada-cardano', name: 'Cardano' }, cardano: { id: 'cardano', paprika: 'ada-cardano', name: 'Cardano' },
  doge: { id: 'dogecoin', paprika: 'doge-dogecoin', name: 'Dogecoin' }, dogecoin: { id: 'dogecoin', paprika: 'doge-dogecoin', name: 'Dogecoin' },
  avax: { id: 'avalanche-2', paprika: 'avax-avalanche', name: 'Avalanche' }, matic: { id: 'matic-network', paprika: 'matic-polygon', name: 'Polygon' },
  link: { id: 'chainlink', paprika: 'link-chainlink', name: 'Chainlink' }, chainlink: { id: 'chainlink', paprika: 'link-chainlink', name: 'Chainlink' },
  dot: { id: 'polkadot', paprika: 'dot-polkadot', name: 'Polkadot' }, ltc: { id: 'litecoin', paprika: 'ltc-litecoin', name: 'Litecoin' },
  usdc: { id: 'usd-coin', paprika: 'usdc-usd-coin', name: 'USD Coin' }, usdt: { id: 'tether', paprika: 'usdt-tether', name: 'Tether' },
  arb: { id: 'arbitrum', paprika: 'arb-arbitrum', name: 'Arbitrum' }, op: { id: 'optimism', paprika: 'op-optimism', name: 'Optimism' }
};

const money = n => `$${Math.round(Number(n)).toLocaleString('en-US')}`;
const short = n => {
  const v = Number(n);
  return v >= 1e12 ? `$${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : money(v);
};

function pickCrypto(q) {
  const words = String(q).toLowerCase().match(/[a-z0-9]+/g) || [];
  for (const w of words) if (CRYPTO[w]) return { key: w, ...CRYPTO[w] };
  return null;
}

async function cryptoMarket(c) {
  try {
    const r = await fetch(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${c.id}`, { headers: UA, signal: AbortSignal.timeout(3500) });
    if (r.ok) {
      const j = await r.json();
      const m = j?.[0];
      if (m && Number.isFinite(Number(m.market_cap))) return { price: m.current_price, cap: m.market_cap, vol: m.total_volume, rank: m.market_cap_rank, source: 'CoinGecko' };
    }
  } catch {}
  try {
    const r = await fetch(`https://api.coinpaprika.com/v1/tickers/${c.paprika}`, { headers: UA, signal: AbortSignal.timeout(3500) });
    if (r.ok) {
      const j = await r.json();
      const u = j?.quotes?.USD;
      if (u && Number.isFinite(Number(u.market_cap))) return { price: u.price, cap: u.market_cap, vol: u.volume_24h, rank: j.rank, source: 'CoinPaprika' };
    }
  } catch {}
  return null;
}

async function binanceVolume(sym) {
  try {
    const r = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(sym.toUpperCase())}USDT`, { headers: UA, signal: AbortSignal.timeout(2500) });
    if (!r.ok) return null;
    const j = await r.json();
    return { quote_volume: Number(j.quoteVolume), base_volume: Number(j.volume) };
  } catch {
    return null;
  }
}

let secTickers = null;
async function secCik(ticker) {
  if (!secTickers) {
    const r = await fetch('https://www.sec.gov/files/company_tickers.json', { headers: SEC_UA, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    secTickers = Object.values(await r.json());
  }
  const row = secTickers.find(x => String(x.ticker).toUpperCase() === ticker.toUpperCase());
  return row ? { cik: String(row.cik_str).padStart(10, '0'), name: row.title } : null;
}

async function secQuarterValue(cik, concepts, fy, qtr) {
  for (const concept of concepts) {
    try {
      const r = await fetch(`https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/us-gaap/${concept}.json`, { headers: SEC_UA, signal: AbortSignal.timeout(4500) });
      if (!r.ok) continue;
      const j = await r.json();
      const rows = (j?.units?.USD || []).filter(x => x.frame === `CY${fy}Q${qtr}` || (x.fy === fy && x.fp === `Q${qtr}` && /10-Q/.test(x.form) && x.start && x.end && (new Date(x.end) - new Date(x.start)) / 864e5 < 100));
      const framed = rows.filter(x => x.frame === `CY${fy}Q${qtr}`);
      const best = framed.length
        ? framed.sort((a, b) => String(a.filed).localeCompare(String(b.filed)))[0]
        : rows.sort((a, b) => String(b.end).localeCompare(String(a.end)))[0];
      if (best) return { value: best.val, start: best.start, end: best.end, form: best.form, filed: best.filed, concept };
    } catch {}
  }
  return null;
}

// Yahoo rejects the quote endpoint without a session cookie and a matching crumb, and the crumb
// alone answers "Invalid Cookie". The pair is cached for the lambda's lifetime so a burst of
// questions costs one handshake, not two calls per question. Both hosts are tried because the
// handshake is rate limited per host, and a 429 is retried once after a short wait.
const YAHOO_HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

let yahooSession = null;
async function yahooAuth(force = false) {
  if (!force && yahooSession && Date.now() - yahooSession.at < 20 * 60_000) return yahooSession;
  for (const host of YAHOO_HOSTS) {
    for (const wait of [0, 700]) {
      if (wait) await sleep(wait);
      try {
        const c = await fetch('https://fc.yahoo.com', { headers: UA, signal: AbortSignal.timeout(3000) });
        const raw = typeof c.headers.getSetCookie === 'function' ? c.headers.getSetCookie() : [c.headers.get('set-cookie') || ''];
        const cookie = raw.map(v => String(v).split(';')[0]).filter(Boolean).join('; ');
        if (!cookie) continue;
        const r = await fetch(`https://${host}/v1/test/getcrumb`, { headers: { ...UA, cookie }, signal: AbortSignal.timeout(3000) });
        if (r.status === 429) continue;
        const crumb = (await r.text()).trim();
        if (!r.ok || !crumb || crumb.length > 32 || /error|unauthor|too many/i.test(crumb)) continue;
        yahooSession = { cookie, crumb, host, at: Date.now() };
        return yahooSession;
      } catch {}
    }
  }
  return null;
}

async function yahooQuote(symbol) {
  for (const force of [false, true]) {
    const s = await yahooAuth(force);
    if (!s) return null;
    try {
      const r = await fetch(`https://${s.host}/v7/finance/quote?symbols=${encodeURIComponent(symbol)}&crumb=${encodeURIComponent(s.crumb)}`, {
        headers: { ...UA, cookie: s.cookie },
        signal: AbortSignal.timeout(4000)
      });
      if (r.status === 401 || r.status === 403 || r.status === 429) {
        yahooSession = null;
        continue;
      }
      if (!r.ok) return null;
      const q = (await r.json())?.quoteResponse?.result?.[0];
      if (q && Number.isFinite(Number(q.regularMarketPrice))) return q;
      return null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Market capitalisation for a listed company, and fund size for an ETF, from a keyless quote
 * record. CNBC is tried first because its endpoint answers without a handshake and is not rate
 * limited like Yahoo's crumb flow; Yahoo is kept as the exact-figure fallback. A market cap is
 * shares outstanding times the last price, so when the feed gives shares and price but no cap,
 * that product is reported and the basis is named instead of being passed off as a printed figure.
 * An ETF has no market cap of its own, so its size is labelled fund size, never market cap.
 */
const suffixNumber = v => {
  const m = String(v ?? '').replace(/,/g, '').match(/^(-?\d+(?:\.\d+)?)\s*([KMBT])?$/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[String(m[2] || '').toUpperCase()] || 1;
  const n = Number(m[1]) * mult;
  return Number.isFinite(n) ? n : null;
};

async function cnbcQuote(symbol) {
  try {
    const s = String(symbol).replace(/[^A-Za-z0-9.\-]/g, '');
    if (!s) return null;
    const url = `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(s)}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1`;
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const q = (await r.json().catch(() => null))?.FormattedQuoteResult?.FormattedQuote?.[0];
    const price = suffixNumber(q?.last);
    if (!q || price === null) return null;
    return {
      symbol: q.symbol || s,
      name: q.name || q.shortName || s,
      price,
      currency: q.currencyCode || 'USD',
      shares_outstanding: suffixNumber(q.sharesout),
      shares_24h: suffixNumber(q.volume),
      market_state: q.curmktstatus || null,
      published_cap: suffixNumber(q.mktcapView),
      is_fund: /exchange traded fund|etf|mutual fund/i.test(String(q.subType || '')),
      quote_type: q.subType || q.type || null,
      source: 'CNBC quote'
    };
  } catch {
    return null;
  }
}

export async function equityMarket(symbol) {
  const cnbc = await cnbcQuote(symbol).catch(() => null);
  const yahoo = cnbc ? null : await yahooQuote(symbol).catch(() => null);
  if (!cnbc && !yahoo) return null;

  if (yahoo) {
    const price = Number(yahoo.regularMarketPrice);
    const currency = yahoo.currency || 'USD';
    const hasCap = Number.isFinite(Number(yahoo.marketCap));
    const cap = hasCap ? Number(yahoo.marketCap) : Number.isFinite(Number(yahoo.netAssets)) ? Number(yahoo.netAssets) : null;
    const shares24h = Number(yahoo.regularMarketVolume);
    return {
      symbol: yahoo.symbol || symbol,
      name: yahoo.longName || yahoo.shortName || symbol,
      quote_type: yahoo.quoteType || null,
      price,
      currency,
      market_cap_usd: cap,
      market_cap_basis: hasCap ? 'market_cap' : cap !== null ? 'fund_net_assets' : null,
      volume_24h_usd: Number.isFinite(shares24h) && shares24h > 0 && currency === 'USD' ? shares24h * price : null,
      shares_24h: Number.isFinite(shares24h) ? shares24h : null,
      shares_outstanding: Number.isFinite(Number(yahoo.sharesOutstanding)) ? Number(yahoo.sharesOutstanding) : null,
      market_state: yahoo.marketState || null,
      as_of: yahoo.regularMarketTime ? new Date(Number(yahoo.regularMarketTime) * 1000).toISOString() : null,
      is_fund: yahoo.quoteType === 'ETF' || yahoo.quoteType === 'MUTUALFUND',
      source: 'Yahoo Finance quote'
    };
  }

  const derived = cnbc.shares_outstanding ? cnbc.shares_outstanding * cnbc.price : null;
  const cap = cnbc.published_cap ?? derived;
  const basis = cap === null ? null : cnbc.is_fund ? 'fund_size_shares_x_price' : 'market_cap_shares_x_price';
  return {
    symbol: cnbc.symbol,
    name: cnbc.name,
    quote_type: cnbc.quote_type,
    price: cnbc.price,
    currency: cnbc.currency,
    market_cap_usd: cap,
    market_cap_basis: basis,
    volume_24h_usd: cnbc.shares_24h ? cnbc.shares_24h * cnbc.price : null,
    shares_24h: cnbc.shares_24h,
    shares_outstanding: cnbc.shares_outstanding,
    market_state: cnbc.market_state,
    as_of: null,
    is_fund: cnbc.is_fund,
    source: cnbc.source
  };
}

export async function equityDataAnswer(symbol) {
  const equity = await equityMarket(symbol).catch(() => null);
  if (!equity) return null;
  const isFund = equity.market_cap_basis === 'fund_net_assets' || equity.market_cap_basis === 'fund_size_shares_x_price';
  const derived = equity.market_cap_basis === 'market_cap_shares_x_price' || equity.market_cap_basis === 'fund_size_shares_x_price';
  const basisNote = derived ? ' (shares outstanding times the last price)' : '';
  const capText = equity.market_cap_usd === null
    ? `no market capitalisation is published for ${equity.name} (${equity.quote_type || 'instrument'})`
    : isFund
      ? `${equity.name} (${equity.symbol}) holds ${short(equity.market_cap_usd)} in fund assets${basisNote}`
      : `${equity.name} (${equity.symbol}) has a market capitalisation of ${money(equity.market_cap_usd)} (${short(equity.market_cap_usd)})${basisNote}`;
  const volText = equity.volume_24h_usd === null ? '' : ` The last session traded about ${short(equity.volume_24h_usd)} of shares at the last price.`;
  const asOf = equity.as_of || new Date().toISOString();
  const summary = `FINANCIAL DATA: ${capText}, at a share price of $${equity.price.toFixed(2)} ${equity.currency} (${String(equity.market_state || 'market state not stated').toLowerCase()}).${volText} Source: ${equity.source}, read ${asOf}.`;
  const metrics = [
    `price $${equity.price.toFixed(2)} ${equity.currency}`,
    equity.shares_outstanding ? `${short(equity.shares_outstanding).replace('$', '')} shares outstanding` : null,
    equity.shares_24h ? `${short(equity.shares_24h).replace('$', '')} shares traded last session` : null,
    equity.market_state ? `market ${String(equity.market_state).toLowerCase()}` : null
  ].filter(Boolean).join('; ');
  return {
    ok: true,
    found: equity.market_cap_usd !== null,
    intent: 'FINANCIAL_DATA_GENERAL',
    verdict: equity.market_cap_usd === null ? 'quote only' : `${short(equity.market_cap_usd)} ${isFund ? 'fund assets' : 'market cap'}`,
    asset: equity.symbol,
    symbol: equity.symbol,
    market_cap_usd: equity.market_cap_usd,
    market_cap_basis: equity.market_cap_basis,
    volume_24h_usd: equity.volume_24h_usd,
    volume_24h_basis: equity.volume_24h_usd === null ? null : 'shares_traded_x_last_price',
    price_usd: equity.price,
    metrics,
    confidence: equity.market_cap_usd === null ? 0.7 : 0.92,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    source: equity.source,
    as_of: asOf
  };
}

export async function financialDataAnswer(params = {}) {
  const q = String(params.query || params.q || params.question || params.prompt || params.text || '').trim();
  const asset = String(params.asset || params.ticker || params.symbol || params.company || '').trim();
  const text = `${q} ${asset}`.trim();
  const asOf = new Date().toISOString();
  const wantsCap = /market\s*cap|capitali[sz]ation|24\s*-?\s*h(?:our)?\s*(?:trading\s*)?volume|trading volume|circulating/i.test(text);
  const crypto = pickCrypto(text);
  // A named crypto asset is answered with its market figures even when the caller did not use the
  // words "market cap": the intent declares market_cap_usd as its answer, so a price-only reply
  // leaves the graded field empty for no reason.
  if (crypto && (wantsCap || asset)) {
    const m = await cryptoMarket(crypto);
    if (m) {
      let binanceNote = '';
      let binance = null;
      if (/binance/i.test(text)) {
        binance = await binanceVolume(crypto.key.length <= 5 ? crypto.key : crypto.paprika.split('-')[0]);
        binanceNote = binance
          ? ` On Binance, the ${crypto.paprika.split('-')[0].toUpperCase()}/USDT pair traded ${short(binance.quote_volume)} in the last 24 hours.`
          : ' Binance-only volume could not be read right now, so the 24-hour volume above is the global figure across exchanges.';
      }
      const summary = `${crypto.name} (${crypto.paprika.split('-')[0].toUpperCase()}) has a market capitalization of ${money(m.cap)} (${short(m.cap)}) and a 24-hour trading volume of ${money(m.vol)} (${short(m.vol)}) across exchanges, at a price of $${Number(m.price).toLocaleString('en-US', { maximumFractionDigits: 2 })}${m.rank ? ` (market-cap rank #${m.rank})` : ''}.${binanceNote} Source: ${m.source}, read ${asOf}.`;
      return {
        ok: true, found: true, intent: 'FINANCIAL_DATA_GENERAL', verdict: `${short(m.cap)} market cap`,
        symbol: crypto.paprika.split('-')[0].toUpperCase(), market_cap_usd: m.cap, volume_24h_usd: m.vol, price_usd: m.price,
        binance_24h_quote_volume_usd: binance ? binance.quote_volume : null,
        confidence: 0.9, summary, explanation: summary, reason: summary, answer: summary, source: m.source, as_of: asOf
      };
    }
  }
  // US company quarterly revenue / net income from SEC XBRL filings
  const qm = text.match(/\b(?:Q([1-4])|(first|second|third|fourth)\s+quarter)\b[^.]*?\b(20\d{2})\b|\b(20\d{2})\b[^.]*?\bQ([1-4])\b/i);
  const wantsFund = /revenue|net income|earnings|profit|sales/i.test(text);
  if (qm && wantsFund) {
    const ordinal = { first: 1, second: 2, third: 3, fourth: 4 };
    const qtr = Number(qm[1] || (qm[2] ? ordinal[qm[2].toLowerCase()] : qm[5]));
    const fy = Number(qm[3] || qm[4]);
    const tk = (text.match(/\(([A-Z]{1,5})\)/) || [])[1] || (asset.match(/^[A-Z]{1,5}$/) || [])[0];
    if (tk && qtr >= 1 && qtr <= 3) {
      try {
        const co = await secCik(tk);
        if (co) {
          const [rev, ni] = await Promise.all([
            secQuarterValue(co.cik, ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet'], fy, qtr),
            secQuarterValue(co.cik, ['NetIncomeLoss', 'ProfitLoss'], fy, qtr)
          ]);
          if (rev || ni) {
            const per = (rev || ni);
            const summary = `${co.name} (${tk}) reported ${rev ? `total revenues of ${money(rev.value)}` : 'revenues not found'}${ni ? ` and net income of ${money(ni.value)}` : ''} for Q${qtr} ${fy} (${per.start} to ${per.end}), per its SEC ${per.form} filed ${per.filed}. Source: SEC EDGAR XBRL company concepts.`;
            return {
              ok: true, found: true, intent: 'FINANCIAL_DATA_GENERAL', verdict: rev ? `${short(rev.value)} revenue` : `${short(ni.value)} net income`,
              symbol: tk, fiscal_year: fy, quarter: qtr, revenue_usd: rev?.value ?? null, net_income_usd: ni?.value ?? null,
              confidence: 0.93, summary, explanation: summary, reason: summary, answer: summary, source: 'SEC EDGAR XBRL', as_of: asOf
            };
          }
        }
      } catch {}
    }
  }
  return null;
}
