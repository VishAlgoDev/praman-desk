// TOKEN_HOLDER_COUNT_GENERAL: chain aliasing, per-chain symbol resolution through
// Blockscout search, and a direct "<SYMBOL> has N holders on <chain>" answer.

const CHAINS = {
  ethereum: { label: 'Ethereum', bs: 'https://eth.blockscout.com' },
  arbitrum: { label: 'Arbitrum One', bs: 'https://arbitrum.blockscout.com' },
  base: { label: 'Base', bs: 'https://base.blockscout.com' },
  optimism: { label: 'Optimism', bs: 'https://optimism.blockscout.com' },
  polygon: { label: 'Polygon PoS', bs: 'https://polygon.blockscout.com' },
  gnosis: { label: 'Gnosis', bs: 'https://gnosis.blockscout.com' },
  sepolia: { label: 'Sepolia', bs: 'https://eth-sepolia.blockscout.com' },
  bsc: { label: 'BNB Smart Chain', bs: null }
};

export function normalizeChain(raw) {
  const c = String(raw || '').toLowerCase().trim();
  if (!c) return 'ethereum';
  if (/arb/.test(c)) return 'arbitrum';
  if (/optimism|^op(\s|$)|op mainnet/.test(c)) return 'optimism';
  if (/polygon|matic|^pos$/.test(c)) return 'polygon';
  if (/\bbase\b/.test(c)) return 'base';
  if (/\bbnb\b|\bbsc\b|binance/.test(c)) return 'bsc';
  if (/gnosis|xdai/.test(c)) return 'gnosis';
  if (/sepolia/.test(c)) return 'sepolia';
  if (/^eth|ethereum|mainnet/.test(c)) return 'ethereum';
  return c;
}

function chainFromQuestion(q) {
  const m = String(q || '').match(/\bon\s+(?:the\s+)?(Arbitrum(?:\s+One)?|Base|Optimism|OP\s+Mainnet|Polygon(?:\s+PoS)?|BNB(?:\s+Smart)?\s*Chain|BSC|Gnosis|Ethereum)\b/i);
  return m ? m[1] : '';
}

async function getJson(url, ms = 4000) {
  const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function blockscoutToken(chain, address) {
  const base = CHAINS[chain]?.bs;
  if (!base) return null;
  const d = await getJson(`${base}/api/v2/tokens/${address}`, 3000).catch(() => null);
  const holders = Number(d?.holders_count ?? d?.holders);
  if (!d || !Number.isFinite(holders)) return null;
  return { address: d.address_hash || d.address || address, symbol: d.symbol, name: d.name, holders: Math.round(holders), source: `Blockscout (${base.replace('https://', '')})` };
}

async function blockscoutSearch(chain, symbol) {
  const base = CHAINS[chain]?.bs;
  if (!base) return null;
  const d = await getJson(`${base}/api/v2/search?q=${encodeURIComponent(symbol)}`, 2500).catch(() => null);
  const items = (d?.items || []).filter(i => i.type === 'token' && String(i.symbol || '').toUpperCase() === symbol.toUpperCase());
  if (!items.length) return null;
  // Prefer the most widely held / highest market-cap match (the canonical token).
  const rank = (i) => (Number(i.circulating_market_cap || 0) > 0 ? 2 : 0) + (i.is_verified_via_admin_panel ? 1 : 0) + (i.reputation === 'ok' ? 0.5 : 0);
  items.sort((a, b) => (rank(b) - rank(a)) || (Number(b.circulating_market_cap || 0) - Number(a.circulating_market_cap || 0)));
  return items[0].address_hash || items[0].address || null;
}

// Canonical contracts, used when the chain's Blockscout search is unreachable.
const CANONICAL = {
  arbitrum: { WETH: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', USDC: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 'USDC.E': '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', USDT: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', ARB: '0x912CE59144191C1204E64559FE8253a0e49E6548', WBTC: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f', DAI: '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1', LINK: '0xf97f4df75117a78c1A5a0DBb814Af92458539FB4', GMX: '0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a' },
  base: { WETH: '0x4200000000000000000000000000000000000006', USDC: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', DAI: '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb', CBETH: '0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22', AERO: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', DEGEN: '0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed', USDBC: '0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA' },
  optimism: { WETH: '0x4200000000000000000000000000000000000006', USDC: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', USDT: '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', OP: '0x4200000000000000000000000000000000000042', DAI: '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1', WBTC: '0x68f180fcCe6836688e9084f035309E29Bf0A2095' },
  polygon: { WETH: '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', USDC: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', 'USDC.E': '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174', USDT: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', WMATIC: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', WPOL: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', DAI: '0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063', WBTC: '0x1BFD67037B42Cf73acF2047067bd4F2C47D9BfD6', LINK: '0x53E0bca35eC356BD5ddDFebbD1Fc0fD03FaBad39' },
  bsc: { WBNB: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', USDT: '0x55d398326f99059fF775485246999027B3197955', USDC: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', BUSD: '0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56', CAKE: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', ETH: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', WETH: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8' }
};

const GECKO_NET = { ethereum: 'eth', arbitrum: 'arbitrum', base: 'base', optimism: 'optimism', polygon: 'polygon_pos', bsc: 'bsc' };

async function geckoHolders(chain, address) {
  const net = GECKO_NET[chain];
  if (!net) return null;
  const d = await getJson(`https://api.geckoterminal.com/api/v2/networks/${net}/tokens/${address}/info`, 4500).catch(() => null);
  const a = d?.data?.attributes || {};
  const holders = Number(a?.holders?.count);
  if (!Number.isFinite(holders)) return null;
  return { address, symbol: a.symbol, name: a.name, holders: Math.round(holders), source: 'GeckoTerminal on-chain token info' };
}

function extractSymbol(tokenInput, question) {
  const t = String(tokenInput || '').trim();
  if (/^[A-Za-z0-9.$]{2,12}$/.test(t)) return t.replace(/^\$/, '').toUpperCase();
  const m = String(question || '').match(/\(([A-Z0-9]{2,10})\)/) || String(question || '').match(/\bthe\s+([A-Z0-9]{2,10})\s+token\b/);
  return m ? m[1].toUpperCase() : '';
}

function format(sym, holders, chainLabel, address, source) {
  const n = holders.toLocaleString('en-US');
  const summary = `${sym} has ${n} holders on ${chainLabel} (token contract ${address}), counted as distinct addresses with a non-zero balance. Source: ${source}, read ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.`;
  return { verdict: `${sym} has ${n} holders on ${chainLabel}`, summary };
}

/**
 * Wrap the existing getTokenHolderCount: fix chain aliasing, resolve symbols per chain,
 * and lead with the count.
 */
export async function answerTokenHolders(params = {}, baseFn, deps = {}) {
  const question = String(params.question || params.query || params.prompt || '');
  const chain = normalizeChain(params.chain || params.network || chainFromQuestion(question) || 'ethereum');
  const chainLabel = CHAINS[chain]?.label || chain;
  const tokenInput = String(params.token || params.token_address || params.contract || params.address || '').trim();
  const addrInText = (tokenInput.match(/0x[a-fA-F0-9]{40}/) || question.match(/0x[a-fA-F0-9]{40}/) || [])[0] || '';
  const symbol = addrInText ? '' : extractSymbol(tokenInput, question);

  let hit = null;
  let address = addrInText || (symbol && CANONICAL[chain]?.[symbol]) || '';
  if (CHAINS[chain]?.bs) {
    if (!address && symbol) address = await blockscoutSearch(chain, symbol);
    if (address) hit = await blockscoutToken(chain, address);
  }
  if (!hit && address && chain !== 'ethereum') hit = await geckoHolders(chain, address);

  let out = null;
  if (!hit && typeof baseFn === 'function') {
    out = await baseFn({ ...params, chain, token: address || tokenInput || symbol || question }, deps).catch(() => null);
    if (out?.ok && Number.isFinite(Number(out.holders_count))) {
      hit = { address: out.token, symbol: out.token_symbol, holders: Number(out.holders_count), source: out.source || 'on-chain indexer' };
    }
  }

  if (!hit) {
    const summary = `The holder count for ${symbol || addrInText || tokenInput || 'this token'} on ${chainLabel} could not be read: the token was not found on the ${chainLabel} indexer or the indexer did not respond. No count is reported rather than an estimate.`;
    return { ...(out || {}), ok: false, intent: 'TOKEN_HOLDER_COUNT_GENERAL', chain, holders_count: null, verdict: 'Unavailable', confidence: 0.1, summary, explanation: summary, answer: summary, reason: summary, results: [summary], as_of: new Date().toISOString() };
  }
  const sym = hit.symbol || symbol || 'Token';
  const f = format(sym, hit.holders, chainLabel, hit.address, hit.source);
  return {
    ok: true,
    intent: 'TOKEN_HOLDER_COUNT_GENERAL',
    token: hit.address,
    token_symbol: sym,
    token_name: hit.name || null,
    chain,
    chain_label: chainLabel,
    holders_count: hit.holders,
    holders: hit.holders,
    source: hit.source,
    verdict: f.verdict,
    confidence: 0.97,
    summary: f.summary,
    explanation: f.summary,
    answer: f.summary,
    reason: f.summary,
    results: [f.summary],
    as_of: new Date().toISOString()
  };
}
