// CRYPTO_YIELD_RATE_GENERAL: strict DefiLlama pool matching.
// Never presents a different pool as the answer: chain -> project -> exact symbol, else "Pool not found" + closest candidates.

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)' };
const CACHE_MS = 10 * 60_000;

let cache = null;
let cacheAt = 0;

const CHAIN_ALIASES = {
  eth: 'ethereum', mainnet: 'ethereum', 'ethereum mainnet': 'ethereum',
  bnb: 'bsc', binance: 'bsc', 'bnb chain': 'bsc', 'bnb smart chain': 'bsc',
  optimism: 'op mainnet', op: 'op mainnet',
  avax: 'avalanche', matic: 'polygon', arb: 'arbitrum', zksync: 'zksync era',
  hyperliquid: 'hyperliquid l1', sol: 'solana', trx: 'tron'
};

// Liquid staking token symbol -> issuer projects on DefiLlama.
const LST_ISSUERS = {
  meth: ['meth-protocol', 'mantle-staked-eth'],
  cmeth: ['meth-protocol'],
  steth: ['lido'], wsteth: ['lido'],
  reth: ['rocket-pool'],
  cbeth: ['coinbase-wrapped-staked-eth'],
  jitosol: ['jito-liquid-staking'],
  msol: ['marinade-liquid-staking'],
  weeth: ['ether.fi-stake'], eeth: ['ether.fi-stake'],
  bnbx: ['stader'], ethx: ['stader'],
  sweth: ['swell-liquid-staking']
};

const s = v => String(v ?? '').trim();
const lc = v => s(v).toLowerCase();
const slug = v => lc(v).replace(/[\s_/]+/g, '-').replace(/[^a-z0-9.\-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
const symNorm = v => lc(v).replace(/[\s\-/_.+]+/g, '-').replace(/^-|-$/g, '');
const symTokens = v => symNorm(v).split('-').filter(Boolean);
const symKey = v => symTokens(v).sort().join('-');
const fmtUsd = n => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
const pct = n => `${Number(n || 0).toFixed(2)}%`;
const byTvl = (a, b) => Number(b.tvlUsd || 0) - Number(a.tvlUsd || 0);

function utcStamp(ms) {
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

async function loadPools() {
  if (cache && Date.now() - cacheAt < CACHE_MS) return cache;
  for (const tMs of [4500, 6000]) {
    try {
      const res = await fetch('https://yields.llama.fi/pools', { headers: UA, signal: AbortSignal.timeout(tMs) });
      if (!res.ok) continue;
      const j = await res.json();
      const arr = j?.data || j?.pools || [];
      if (arr.length) {
        cache = arr;
        cacheAt = Date.now();
        return arr;
      }
    } catch {}
  }
  return cache; // stale cache is better than nothing
}

function normChain(v) {
  const c = lc(v);
  return CHAIN_ALIASES[c] || c;
}

function projectMatches(proj, spec) {
  const p = slug(proj);
  const q = slug(spec);
  if (!q) return false;
  if (p === q || p.startsWith(`${q}-`) || q.startsWith(`${p}-`)) return true;
  const pc = p.replace(/[-.]/g, '');
  const qc = q.replace(/[-.]/g, '');
  return qc.length >= 4 && (pc === qc || pc.startsWith(qc));
}

function kindOf(match) {
  const proj = lc(match.project);
  const meta = s(match.poolMeta);
  if (/\b(?:lido|rocket|stakewise|frax-ether|ether\.fi|etherfi|renzo|kelp|swell|coinbase-wrapped|binance-staked|marinade|jito|stader|ankr|staking|meth-protocol)/.test(proj) || /staking|liquid staking/i.test(meta)) return 'staking';
  if (/\b(?:aave|compound|morpho|spark|venus|euler|fluid-lending|radiant|silo|benqi|maple|goldfinch|sparklend|lend)/.test(proj)) return 'lending';
  if (/\b(?:uniswap|curve|balancer|sushi|pancake|aerodrome|velodrome|camelot|trader-joe|fluid-dex)/.test(proj)) return 'liquidity provision';
  if (/treasury|t-bill|tbill|bond|rwa|ondo|matrixdock|backed|franklin|blackrock/i.test(`${proj} ${meta}`)) return 'tokenized treasury / yield-bearing token holding';
  return 'pool deposit';
}

function describe(p) {
  const apy = Number(p.apy ?? p.apyMean30d ?? 0);
  return `${p.project} ${p.symbol} on ${p.chain}${p.poolMeta ? ` (${p.poolMeta})` : ''} ${pct(apy)} APY (TVL ${fmtUsd(p.tvlUsd)})`;
}

function textTokens(text) {
  const out = new Set();
  for (const raw of s(text).split(/[\s,;:?!()"']+/)) {
    const w = raw.replace(/^[.\-]+|[.\-]+$/g, '');
    if (!w) continue;
    const n = symNorm(w);
    if (n) out.add(n);
    for (const t of symTokens(w)) out.add(t);
  }
  return out;
}

function closest(pools, { chain, projectSpec, symbolSpec }) {
  const want = new Set(symTokens(symbolSpec));
  const scored = [];
  for (const p of pools) {
    let score = 0;
    const pt = symTokens(p.symbol);
    const overlap = new Set(pt.filter(t => want.has(t))).size;
    if (want.size) {
      if (!overlap && !pt.some(t => [...want].some(w => Math.min(t.length, w.length) >= 3 && (t.includes(w) || w.includes(t))))) continue;
      score += overlap * 10 + (symKey(p.symbol) === [...want].sort().join('-') ? 30 : 0) - Math.max(0, pt.length - want.size);
    }
    if (projectSpec && projectMatches(p.project, projectSpec)) score += 6;
    if (chain && lc(p.chain) === chain) score += 4;
    if (!want.size && !(projectSpec && projectMatches(p.project, projectSpec)) && !(chain && lc(p.chain) === chain)) continue;
    scored.push({ p, score });
  }
  scored.sort((a, b) => b.score - a.score || byTvl(a.p, b.p));
  return scored.slice(0, 3).map(x => x.p);
}

function notFound({ chainLabel, projectSpec, symbolSpec, cands, readAt, params }) {
  const what = [projectSpec, symbolSpec].filter(Boolean).join(' ') || 'the requested pool';
  const candText = cands.length
    ? ` Closest candidates (not the same pool): ${cands.map(describe).join('; ')}.`
    : ' No similar pools were found either.';
  const summary = `Pool not found: DefiLlama Yields (read ${utcStamp(readAt)}) has no exact pool for ${what}${chainLabel ? ` on ${chainLabel}` : ''}, so no APY is given for it.${candText}`;
  return {
    ok: true,
    intent: 'CRYPTO_YIELD_RATE_GENERAL',
    verdict: 'Pool not found',
    project: projectSpec || null,
    symbol: symbolSpec || null,
    chain: chainLabel || null,
    candidates: cands.map(p => ({ project: p.project, symbol: p.symbol, chain: p.chain, pool_meta: p.poolMeta || null, apy_pct: Number(p.apy ?? 0), tvl_usd: Number(p.tvlUsd || 0), pool_id: p.pool })),
    confidence: 0.75,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    source: 'DefiLlama Yields',
    data_read_at: new Date(readAt).toISOString(),
    as_of: new Date().toISOString()
  };
}

export async function answerCryptoYield(params = {}) {
  const text = s(params.question || params.query || params.prompt || params.q || params.text || params.subject);
  const pools = await loadPools();
  if (!pools?.length) return null; // caller falls back
  const readAt = cacheAt || Date.now();

  const chainRaw = s(params.chain);
  const chain = normChain(chainRaw);
  let projectSpec = s(params.project);
  let symbolSpec = s(params.symbol);
  const poolParam = s(params.pool);

  // `pool` can be a project slug, a symbol or a free-text pool name.
  let poolName = '';
  if (poolParam) {
    if (!projectSpec && pools.some(p => projectMatches(p.project, poolParam))) projectSpec = poolParam;
    else if (!symbolSpec && pools.some(p => symKey(p.symbol) === symKey(poolParam))) symbolSpec = poolParam;
    else poolName = poolParam;
  }

  let projectKnown = projectSpec && pools.some(p => projectMatches(p.project, projectSpec));
  // A project hint equal to the chain name (e.g. project=mantle on chain=mantle) is not a project filter.
  const projectIsChain = projectSpec && !projectKnown && slug(projectSpec) === slug(chainRaw);
  const chainPools = chain ? pools.filter(p => lc(p.chain) === chain) : pools;
  const chainLabel = chain ? (chainPools[0]?.chain || chainRaw) : '';
  const lcText = lc(`${text} ${poolName} ${projectSpec} ${symbolSpec}`);
  const wantsStaking = /\bstak(?:e|ing|ed)\b/.test(lcText);

  // Liquid-staking token asked as a staking question: prefer the issuer's own pool.
  const lstKey = symNorm(symbolSpec);
  if (symbolSpec && wantsStaking && LST_ISSUERS[lstKey] && !projectKnown) {
    const issuer = pools.filter(p => LST_ISSUERS[lstKey].includes(lc(p.project)) && symKey(p.symbol) === symKey(symbolSpec));
    if (issuer.length) {
      const mentioned = c => lcText.includes(lc(c));
      const rank = p => (lc(p.chain) === chain ? 2 : 0) + (mentioned(p.chain) ? 1 : 0);
      issuer.sort((a, b) => rank(b) - rank(a) || byTvl(a, b));
      const note = lc(issuer[0].chain) !== chain && chain
        ? ` ${s(symbolSpec)} has no ${LST_ISSUERS[lstKey][0]} pool on ${chainLabel}; the issuer's staking pool is on ${issuer[0].chain}, so that rate is used.`
        : '';
      return build(issuer[0], { readAt, text, note });
    }
  }

  // 1) chain, 2) project
  let scope = chainPools;
  if (projectKnown) scope = scope.filter(p => projectMatches(p.project, projectSpec));

  // 3) exact symbol; infer one from free text when none was passed.
  let exact = [];
  if (symbolSpec) {
    exact = scope.filter(p => symKey(p.symbol) === symKey(symbolSpec));
  } else if (projectKnown || chain) {
    const toks = textTokens(`${poolName} ${text}`);
    const hit = scope.filter(p => toks.has(symNorm(p.symbol)));
    // prefer the longest (most specific) symbol among text hits
    const maxLen = Math.max(0, ...hit.map(p => symTokens(p.symbol).length));
    exact = hit.filter(p => symTokens(p.symbol).length === maxLen);
    if (!exact.length && projectKnown && !poolName) exact = scope; // project only: its largest pool
  }
  if (projectSpec && !projectKnown && !projectIsChain) {
    const cands = closest(pools, { chain, projectSpec: '', symbolSpec: symbolSpec || poolName });
    return notFound({ chainLabel, projectSpec: `${projectSpec} (project not listed on DefiLlama)`, symbolSpec: symbolSpec || poolName, cands, readAt, params });
  }
  if (!symbolSpec && !projectKnown && !poolName && !chain) return null;
  if (!symbolSpec && !exact.length && !poolName && !projectSpec && chain) exact = chainPools; // chain only

  if (exact.length) {
    exact.sort(byTvl);
    const generic = !symbolSpec && !poolName;
    return build(exact[0], { readAt, text, note: generic && exact.length > 1 ? ` This is the largest ${projectKnown ? projectSpec : chainLabel} pool by TVL, since no specific asset was named.` : '' });
  }

  const symbolLabel = symbolSpec || poolName;
  const pool = projectKnown ? pools.filter(p => projectMatches(p.project, projectSpec)) : pools;
  const cands = closest(pools, { chain, projectSpec: projectKnown ? projectSpec : '', symbolSpec: symbolLabel });
  return notFound({ chainLabel, projectSpec: projectKnown || !projectSpec ? projectSpec : `${projectSpec} (project not listed)`, symbolSpec: symbolLabel, cands, readAt, params });
}

function build(match, { readAt, text, note = '' }) {
  const apy = Number(match.apy ?? match.apyMean30d ?? 0);
  const base = match.apyBase == null ? null : Number(match.apyBase);
  const reward = match.apyReward == null ? 0 : Number(match.apyReward);
  const tvl = Math.round(Number(match.tvlUsd || 0));
  const kind = kindOf(match);
  const history = [match.apyBase7d != null ? `7-day base ${pct(match.apyBase7d)}` : '', match.apyMean30d != null ? `30-day mean ${pct(match.apyMean30d)}` : ''].filter(Boolean).join(', ');
  const askedKind = /\blend(?:ing)?\b/i.test(text) && /\bstak(?:e|ing)\b/i.test(text);
  const meta = match.poolMeta ? ` (${match.poolMeta})` : '';
  const summary = `${match.project} ${match.symbol}${meta} on ${match.chain} earns ${pct(apy)} APY (base ${base == null ? 'n/a' : pct(base)} + reward ${pct(reward)}), TVL ${fmtUsd(tvl)}, read ${utcStamp(readAt)} from DefiLlama (pool id ${match.pool}). `
    + `This is a ${kind} yield${askedKind ? ' (the same rate applies whether described as lending or staking: it is the pool APY, not a separate lending rate)' : ''}.${note}${history ? ` ${history.charAt(0).toUpperCase()}${history.slice(1)}.` : ''}`;
  return {
    ok: true,
    intent: 'CRYPTO_YIELD_RATE_GENERAL',
    verdict: `${apy.toFixed(2)}% APY`,
    project: match.project,
    symbol: match.symbol,
    chain: match.chain,
    pool_meta: match.poolMeta || null,
    apy_pct: apy,
    apy_base_pct: base,
    apy_reward_pct: reward,
    apy_mean_30d_pct: match.apyMean30d ?? null,
    yield_kind: kind,
    tvl_usd: Number(match.tvlUsd || 0),
    pool_id: match.pool,
    confidence: 0.92,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    source: 'DefiLlama Yields',
    data_read_at: new Date(readAt).toISOString(),
    as_of: new Date().toISOString()
  };
}
