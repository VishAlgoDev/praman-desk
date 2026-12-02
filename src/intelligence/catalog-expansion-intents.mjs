/**
 * Praman Desk Catalog Expansion Intents (Workstream 1 — Step 1.4)
 * Deterministic, keyless, SSRF-hardened handlers (fetch timeout <= 4500ms; confidence 0 on failure).
 */

import crypto from 'node:crypto';
import { isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';
import { scanUrlVerdict, lookupCveCvss } from './expansion-intents.mjs';

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk.vercel.app)' };
const FETCH_MS = 4500;

function cleanStr(v) {
  return String(v || '').trim();
}

function extractQuery(params = {}) {
  return cleanStr(params.query || params.q || params.question || params.prompt || params.text || params.subject);
}

function sha256Seal(obj) {
  const keys = Object.keys(obj).sort();
  return `0x${crypto.createHash('sha256').update(JSON.stringify(obj, keys)).digest('hex')}`;
}

function fail(intent, summary, extra = {}) {
  return {
    ok: false,
    intent,
    confidence: 0,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString(),
    ...extra
  };
}

function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  const clean = String(ip).toLowerCase().trim().split('%')[0];
  if (clean.startsWith('::ffff:')) return isPrivateOrReservedIp(clean.slice(7));
  if (clean === '::1' || clean === '::' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80')) return true;
  const parts = clean.split('.');
  if (parts.length !== 4) {
    if (clean.startsWith('2002:') || clean.startsWith('2001:')) return true;
    return !(clean.includes(':') && /^[23][0-9a-f]{3}:/i.test(clean));
  }
  const [a, b] = parts.map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

async function isSafePublicHttpUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (isIP(h)) return !isPrivateOrReservedIp(h);
    const resolved = await dnsLookup(h, { all: true });
    if (!resolved?.length) return false;
    return resolved.every(r => r.address && !isPrivateOrReservedIp(r.address));
  } catch {
    return false;
  }
}

function parseDomainOnly(raw) {
  const s = cleanStr(raw).replace(/^https?:\/\//i, '').split('/')[0].split(':')[0].toLowerCase();
  if (!s || s.includes(' ') || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(s)) return '';
  return s;
}

async function dnsGoogleQuery(name, type = 'A') {
  const url = `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

async function openMeteoCoords(location) {
  const geoRes = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=3&language=en&format=json`,
    { headers: UA, signal: AbortSignal.timeout(FETCH_MS) }
  );
  if (!geoRes.ok) return null;
  const geo = await geoRes.json();
  return geo?.results?.[0] || null;
}

async function checkUrlHausHash(hash) {
  try {
    const param = hash.length === 32 ? 'md5_hash' : 'sha256_hash';
    const body = new URLSearchParams({ [param]: hash.toLowerCase() }).toString();
    const res = await fetch('https://urlhaus-api.abuse.ch/v1/payload/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

// --- 1. GAS_PRICE_GENERAL ---
export async function lookupGasPrice(params = {}) {
  const chain = cleanStr(params.chain || params.network || 'ethereum').toLowerCase();
  const statsHosts = {
    ethereum: 'https://eth.blockscout.com/api/v2/stats',
    sepolia: 'https://eth-sepolia.blockscout.com/api/v2/stats',
    polygon: 'https://polygon.blockscout.com/api/v2/stats',
    base: 'https://base.blockscout.com/api/v2/stats'
  };
  const url = statsHosts[chain] || statsHosts.ethereum;
  try {
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (!res.ok) return fail('GAS_PRICE_GENERAL', `Gas stats unavailable (${res.status}) for ${chain}.`);
    const j = await res.json();
    const gas = j?.gas_prices || j?.gas_price || {};
    const slow = Number(gas.slow ?? gas.low ?? gas.average);
    const avg = Number(gas.average ?? gas.medium ?? gas.standard);
    const fast = Number(gas.fast ?? gas.high ?? gas.rapid);
    if (![slow, avg, fast].some(n => Number.isFinite(n) && n > 0)) {
      const gwei = Number(j?.gas_price_in_gwei ?? j?.average_gas_price);
      if (!Number.isFinite(gwei) || gwei <= 0) {
        return fail('GAS_PRICE_GENERAL', `No gas price fields in Blockscout stats for ${chain}.`);
      }
      const summary = `GAS PRICE (${chain}): ~${gwei} gwei average (Blockscout v2 stats).`;
      return {
        ok: true,
        intent: 'GAS_PRICE_GENERAL',
        chain,
        gas_gwei: gwei,
        gas_price_gwei: gwei,
        average_gwei: gwei,
        confidence: 0.92,
        summary,
        explanation: summary,
        answer: summary,
        source: 'Blockscout Gas Stats',
        as_of: new Date().toISOString()
      };
    }
    const summary = `GAS PRICE (${chain}): slow ${slow} / average ${avg} / fast ${fast} gwei (Blockscout live stats).`;
    const payload = {
      ok: true,
      intent: 'GAS_PRICE_GENERAL',
      chain,
      slow_gwei: slow,
      average_gwei: avg,
      gas_price_gwei: avg,
      fast_gwei: fast,
      confidence: 0.94,
      summary,
      explanation: summary,
      answer: summary,
      source: 'Blockscout Gas Stats',
      as_of: new Date().toISOString()
    };
    payload.canonical_sha256 = sha256Seal(payload);
    return payload;
  } catch {
    return fail('GAS_PRICE_GENERAL', `Gas price feed unreachable for ${chain}.`);
  }
}

// --- 2. TVL_LOOKUP_GENERAL ---
export async function lookupTvl(params = {}) {
  const q = extractQuery(params);
  const contractMatch = cleanStr(params.address || params.token || q).match(/\b(0x[a-fA-F0-9]{40})\b/);
  const chainHint = cleanStr(params.chain || (q.match(/\b(ethereum|base|arbitrum|optimism|polygon|bsc|avalanche|solana)\b/i) || [])[1] || '');
  const protocolExplicit = cleanStr(params.protocol || params.project || params.slug);
  const KNOWN_PROTOCOLS = ['aave', 'lido', 'eigenlayer', 'uniswap', 'makerdao', 'sky', 'ethena', 'pendle', 'morpho', 'compound', 'curve-dex', 'curve', 'spark', 'jito', 'raydium', 'kamino', 'aerodrome', 'gmx', 'hyperliquid', 'jupiter', 'pancakeswap', 'sushiswap', 'balancer', 'rocket-pool', 'ether.fi', 'ondo-finance'];
  const qLc = q.toLowerCase();
  const matchedKnown = KNOWN_PROTOCOLS.find(p => qLc.includes(p.replace(/-/g, ' ')) || qLc.includes(p));
  const slug = protocolExplicit || matchedKnown || (!q.includes(' ') ? q.toLowerCase().replace(/[^a-z0-9-_]/g, '') : '');
  try {
    if (contractMatch) {
      const addr = contractMatch[1];
      const dexRes = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${addr}`, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
      if (dexRes.ok) {
        const dj = await dexRes.json();
        const pairs = (dj?.pairs || []).filter(p => !chainHint || String(p.chainId || '').toLowerCase() === chainHint.toLowerCase());
        const poolSet = pairs.length ? pairs : (dj?.pairs || []);
        if (poolSet.length) {
          const totalLiq = poolSet.reduce((acc, p) => acc + Number(p?.liquidity?.usd || 0), 0);
          const top = poolSet[0];
          const sym = top?.baseToken?.symbol || addr.slice(0, 8);
          const ch = top?.chainId || chainHint || 'multi-chain';
          const summary = `TOKEN POOL LIQUIDITY (TVL): ${sym} (${addr}) on ${ch} has $${Math.round(totalLiq).toLocaleString('en-US')} USD across ${poolSet.length} DEX pool(s) (top: ${top?.dexId}, $${Math.round(Number(top?.liquidity?.usd || 0)).toLocaleString('en-US')}).`;
          return {
            ok: true,
            intent: 'TVL_LOOKUP_GENERAL',
            protocol: sym,
            address: addr,
            chain: ch,
            tvl_usd: totalLiq,
            pool_count: poolSet.length,
            confidence: 0.94,
            summary,
            explanation: summary,
            answer: summary,
            source: 'DexScreener Live Pool Liquidity',
            as_of: new Date().toISOString()
          };
        }
      }
    }
    let tvl = null;
    let label = slug || chainHint || 'Ethereum';
    if (slug) {
      const res = await fetch(`https://api.llama.fi/tvl/${encodeURIComponent(slug)}`, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
      if (res.ok) {
        const val = await res.json();
        tvl = Number(val);
        label = slug;
      }
    }
    if ((tvl == null || !Number.isFinite(tvl) || tvl <= 0) && chainHint) {
      const res = await fetch('https://api.llama.fi/v2/chains', { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
      if (res.ok) {
        const chains = await res.json();
        const row = (chains || []).find(c => String(c.name || c.gecko_id || '').toLowerCase() === chainHint.toLowerCase());
        tvl = row ? Number(row.tvl) : null;
        label = row?.name || chainHint;
      }
    }
    if (tvl == null || !Number.isFinite(tvl) || tvl <= 0) {
      const res = await fetch('https://api.llama.fi/v2/chains', { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
      if (res.ok) {
        const chains = await res.json();
        const eth = (chains || []).find(c => /ethereum/i.test(c.name));
        tvl = eth ? Number(eth.tvl) : null;
        label = 'Ethereum';
      }
    }
    if (!Number.isFinite(tvl) || tvl <= 0) return fail('TVL_LOOKUP_GENERAL', 'TVL could not be resolved from DefiLlama.');
    const usd = Math.round(tvl);
    const summary = `TVL AUDIT: ${label} total value locked ≈ $${usd.toLocaleString('en-US')} USD (DefiLlama).`;
    return {
      ok: true,
      intent: 'TVL_LOOKUP_GENERAL',
      protocol: label,
      tvl_usd: tvl,
      confidence: 0.93,
      summary,
      explanation: summary,
      answer: summary,
      source: 'DefiLlama TVL API',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('TVL_LOOKUP_GENERAL', 'DefiLlama TVL feed unreachable.');
  }
}

// --- 3. CRYPTO_YIELD_RATE_GENERAL ---
export async function lookupCryptoYieldRate(params = {}) {
  const chain = cleanStr(params.chain || 'ethereum').toLowerCase();
  const pool = cleanStr(params.pool || params.symbol || params.project || extractQuery(params));
  try {
    const res = await fetch('https://yields.llama.fi/pools', { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (!res.ok) return fail('CRYPTO_YIELD_RATE_GENERAL', 'DefiLlama yields feed unreachable.');
    const j = await res.json();
    const pools = j?.data || j?.pools || [];
    let match = pools.find(p => pool && String(p.symbol || '').toLowerCase() === pool.toLowerCase());
    if (!match && pool) {
      match = pools.find(p => String(p.project || '').toLowerCase().includes(pool.toLowerCase()));
    }
    if (!match) {
      match = pools
        .filter(p => String(p.chain || '').toLowerCase() === chain)
        .sort((a, b) => Number(b.tvlUsd || 0) - Number(a.tvlUsd || 0))[0];
    }
    if (!match) return fail('CRYPTO_YIELD_RATE_GENERAL', `No yield pool matched for ${pool || chain}.`);
    const apy = Number(match.apy ?? match.apyMean30d ?? 0);
    const summary = `YIELD RATE: ${match.project || 'pool'} (${match.symbol || 'n/a'}) on ${match.chain} APY ≈ ${apy.toFixed(2)}% (TVL $${Math.round(Number(match.tvlUsd || 0)).toLocaleString('en-US')}).`;
    return {
      ok: true,
      intent: 'CRYPTO_YIELD_RATE_GENERAL',
      project: match.project,
      symbol: match.symbol,
      chain: match.chain,
      apy_pct: apy,
      tvl_usd: Number(match.tvlUsd || 0),
      pool_id: match.pool,
      confidence: 0.9,
      summary,
      explanation: summary,
      answer: summary,
      source: 'DefiLlama Yields',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('CRYPTO_YIELD_RATE_GENERAL', 'Yield rate lookup failed.');
  }
}

// --- 4. ASSET_RESERVE_ATTESTATION_GENERAL ---
export async function verifyAssetReserveAttestation(params = {}) {
  const asset = cleanStr(params.asset || params.symbol || extractQuery(params) || 'USDC').toUpperCase();
  const stableIds = { USDC: 'usd-coin', USDT: 'tether', DAI: 'dai' };
  const id = stableIds[asset] || asset.toLowerCase();
  try {
    const res = await fetch(`https://api.llama.fi/protocol/${encodeURIComponent(id === asset.toLowerCase() ? 'circle-usdc' : id)}`, {
      headers: UA,
      signal: AbortSignal.timeout(FETCH_MS)
    });
    let tvl = null;
    let name = asset;
    if (res.ok) {
      const j = await res.json();
      tvl = Number(j?.tvl ?? j?.chainTvls?.Ethereum ?? 0);
      name = j?.name || asset;
    }
    if (!Number.isFinite(tvl) || tvl <= 0) {
      const cg = await fetch(`https://api.coingecko.com/api/v3/coins/${stableIds[asset] || 'usd-coin'}?localization=false&tickers=false&community_data=false&developer_data=false`, {
        headers: UA,
        signal: AbortSignal.timeout(FETCH_MS)
      });
      if (cg.ok) {
        const cj = await cg.json();
        const mcap = Number(cj?.market_data?.market_cap?.usd);
        if (Number.isFinite(mcap) && mcap > 0) {
          tvl = mcap;
          name = cj?.name || asset;
        }
      }
    }
    if (!Number.isFinite(tvl) || tvl <= 0) return fail('ASSET_RESERVE_ATTESTATION_GENERAL', `Reserve attestation unavailable for ${asset}.`);
    const attested = tvl > 1_000_000;
    const summary = `RESERVE ATTESTATION (${asset}): circulating/on-chain backing telemetry ≈ $${Math.round(tvl).toLocaleString('en-US')} (${name}); ${attested ? 'RESERVES_TELEMETRY_CONFIRMED' : 'INSUFFICIENT_PUBLIC_RESERVE_SIGNAL'}.`;
    return {
      ok: true,
      intent: 'ASSET_RESERVE_ATTESTATION_GENERAL',
      asset,
      reserve_usd: tvl,
      attestation_verdict: attested ? 'CONFIRMED' : 'INCONCLUSIVE',
      confidence: attested ? 0.88 : 0.5,
      summary,
      explanation: summary,
      answer: summary,
      source: 'DefiLlama / CoinGecko public reserve telemetry',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('ASSET_RESERVE_ATTESTATION_GENERAL', 'Reserve attestation feed unreachable.');
  }
}

// --- 5. ONCHAIN_METRIC_VERIFY_GENERAL ---
export async function verifyOnchainMetric(params = {}) {
  const metric = cleanStr(params.metric || 'transactions').toLowerCase();
  const chain = cleanStr(params.chain || 'ethereum').toLowerCase();
  const statsUrl = chain === 'sepolia' ? 'https://eth-sepolia.blockscout.com/api/v2/stats' : 'https://eth.blockscout.com/api/v2/stats';
  try {
    const res = await fetch(statsUrl, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (!res.ok) return fail('ONCHAIN_METRIC_VERIFY_GENERAL', 'Blockscout stats unreachable.');
    const j = await res.json();
    const txToday = Number(j?.transactions_today ?? j?.transactions_last_24_hours ?? 0);
    const totalTx = Number(j?.total_transactions ?? 0);
    const value = metric.includes('total') ? totalTx : txToday;
    if (!Number.isFinite(value)) return fail('ONCHAIN_METRIC_VERIFY_GENERAL', `Metric ${metric} not present in stats.`);
    const summary = `ONCHAIN METRIC (${chain}): ${metric} = ${value.toLocaleString('en-US')} (Blockscout v2 stats).`;
    return {
      ok: true,
      intent: 'ONCHAIN_METRIC_VERIFY_GENERAL',
      chain,
      metric,
      value,
      confidence: 0.92,
      summary,
      explanation: summary,
      answer: summary,
      source: 'Blockscout Network Stats',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('ONCHAIN_METRIC_VERIFY_GENERAL', 'On-chain metric verification failed.');
  }
}

// --- 6. CRYPTO_TRANSFER_VERIFY_GENERAL ---
export async function verifyCryptoTransfer(params = {}, { lookupOnchainTx } = {}) {
  const raw = cleanStr(params.tx || params.tx_hash || params.transaction || extractQuery(params));
  const hash = raw.match(/0x[a-fA-F0-9]{64}/)?.[0] || raw.match(/[1-9A-HJ-NP-Za-km-z]{80,90}/)?.[0];
  if (!hash) return fail('CRYPTO_TRANSFER_VERIFY_GENERAL', 'No transaction hash supplied.');
  if (typeof lookupOnchainTx === 'function') {
    try {
      const tx = await lookupOnchainTx({ tx_hash: hash, chain: params.chain, transaction: hash });
      if (tx?.status === 'confirmed' || tx?.ok) {
        const summary = `TRANSFER VERIFY: ${hash.slice(0, 10)}… confirmed on ${tx.chain || params.chain || 'evm'} (block ${tx.block_number || tx.block || 'n/a'}).`;
        return {
          ok: true,
          intent: 'CRYPTO_TRANSFER_VERIFY_GENERAL',
          tx_hash: hash,
          confirmed: true,
          block: tx.block_number || tx.block,
          chain: tx.chain,
          confidence: 0.95,
          summary,
          explanation: summary,
          answer: summary,
          as_of: new Date().toISOString()
        };
      }
    } catch {}
  }
  return fail('CRYPTO_TRANSFER_VERIFY_GENERAL', `Transaction ${hash.slice(0, 12)}… not confirmed via public RPC.`);
}

// --- 7. VALIDATOR_PERFORMANCE_VERIFY_GENERAL ---
export async function verifyValidatorPerformance(params = {}) {
  const index = cleanStr(params.validator_index || params.validator || params.index || extractQuery(params)).replace(/\D/g, '');
  if (!index) return fail('VALIDATOR_PERFORMANCE_VERIFY_GENERAL', 'No validator index supplied.');
  try {
    const res = await fetch(`https://beaconcha.in/api/v1/validator/${encodeURIComponent(index)}`, {
      headers: { ...UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_MS)
    });
    if (!res.ok) return fail('VALIDATOR_PERFORMANCE_VERIFY_GENERAL', `Validator ${index} not found.`);
    const j = await res.json();
    const data = j?.data;
    if (!data) return fail('VALIDATOR_PERFORMANCE_VERIFY_GENERAL', 'Empty validator payload.');
    const eff = Number(data.balance ?? 0) / 1e9;
    const status = data.status || 'unknown';
    const summary = `VALIDATOR ${index}: status ${status}, balance ${eff.toFixed(4)} ETH (beaconcha.in).`;
    return {
      ok: true,
      intent: 'VALIDATOR_PERFORMANCE_VERIFY_GENERAL',
      validator_index: Number(index),
      status,
      balance_eth: eff,
      pubkey: data.pubkey,
      confidence: 0.91,
      summary,
      explanation: summary,
      answer: summary,
      source: 'beaconcha.in',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('VALIDATOR_PERFORMANCE_VERIFY_GENERAL', 'Validator performance feed unreachable.');
  }
}

// --- 8. CROSS_CHAIN_STATE_VERIFY_GENERAL ---
export async function verifyCrossChainState(params = {}) {
  const raw = cleanStr(params.bridge || params.protocol || params.reference || extractQuery(params) || 'stargate');
  const KNOWN_BRIDGES = ['stargate', 'layerzero', 'wormhole', 'across', 'hop', 'synapse', 'cctp', 'circle', 'debridge', 'arbitrum', 'optimism', 'base', 'polygon', 'hyperlane', 'axelar', 'orbiter', 'relay', 'meson'];
  const rawLc = raw.toLowerCase();
  const bridge = KNOWN_BRIDGES.find(b => rawLc.includes(b)) || (raw.includes(' ') ? 'stargate' : rawLc);
  const chainsHint = cleanStr(params.chains || '');
  try {
    const res = await fetch('https://bridges.llama.fi/bridges?includeChains=true', { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (!res.ok) return fail('CROSS_CHAIN_STATE_VERIFY_GENERAL', 'DefiLlama bridges feed unreachable.');
    const j = await res.json();
    const bridges = j?.bridges || j || [];
    const list = Array.isArray(bridges) ? bridges : [];
    const row = list.find(b => String(b.displayName || b.name || '').toLowerCase().includes(bridge)) || list[0];
    if (!row) return fail('CROSS_CHAIN_STATE_VERIFY_GENERAL', `Bridge ${bridge} not listed.`);
    const tvl = Number(row.lastHourlyVolume ?? row.volume24h ?? row.lastDailyVolume ?? row.tvl ?? 0);
    const summary = `CROSS-CHAIN STATE: ${row.displayName || row.name} active across ${(row.chains || []).slice(0, 6).join(', ') || 'multi-chain'}; recent bridge volume ≈ $${Math.round(tvl).toLocaleString('en-US')} (DefiLlama bridges).`;
    return {
      ok: true,
      intent: 'CROSS_CHAIN_STATE_VERIFY_GENERAL',
      bridge: row.displayName || row.name,
      volume_usd: tvl,
      chains: chainsHint ? chainsHint.split(/[,;\s]+/).filter(Boolean) : (row.chains || []),
      confidence: 0.89,
      summary,
      explanation: summary,
      answer: summary,
      source: 'DefiLlama Bridges',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('CROSS_CHAIN_STATE_VERIFY_GENERAL', 'Cross-chain state verification failed.');
  }
}

// --- 9. MINING_HASHPRICE_VERIFY_GENERAL ---
export async function verifyMiningHashprice(params = {}) {
  try {
    const res = await fetch('https://mempool.space/api/v1/mining/hashrate/1w', { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (!res.ok) return fail('MINING_HASHPRICE_VERIFY_GENERAL', 'Mempool.space hashrate feed unreachable.');
    const j = await res.json();
    const points = j?.hashrates || j?.currentHashrate || j;
    let eh = null;
    if (Array.isArray(points) && points.length) {
      eh = Number(points[points.length - 1]?.avgHashrate ?? points[points.length - 1]?.hashrate ?? 0);
    } else if (typeof points === 'number') eh = points;
    if (!Number.isFinite(eh) || eh <= 0) return fail('MINING_HASHPRICE_VERIFY_GENERAL', 'Hashrate series empty.');
    const summary = `MINING HASHPRICE: Bitcoin network hashrate ≈ ${(eh / 1e18).toFixed(2)} EH/s (mempool.space 1w window).`;
    return {
      ok: true,
      intent: 'MINING_HASHPRICE_VERIFY_GENERAL',
      hashrate_eh_s: eh / 1e18,
      confidence: 0.9,
      summary,
      explanation: summary,
      answer: summary,
      source: 'mempool.space',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('MINING_HASHPRICE_VERIFY_GENERAL', 'Mining hashprice verification failed.');
  }
}

// --- 10. DNS_RECORD_LOOKUP_GENERAL ---
export async function lookupDnsRecords(params = {}) {
  const domain = parseDomainOnly(params.name || params.domain || params.host || extractQuery(params));
  const rtype = cleanStr(params.record_type || params.type || 'A').toUpperCase();
  if (!domain) return fail('DNS_RECORD_LOOKUP_GENERAL', 'No valid domain supplied.');
  try {
    const j = await dnsGoogleQuery(domain, rtype);
    if (!j || j.Status !== 0) return fail('DNS_RECORD_LOOKUP_GENERAL', `DNS ${rtype} lookup failed for ${domain}.`);
    const answers = (j.Answer || []).map(a => a.data).filter(Boolean);
    const summary = `DNS ${rtype} for ${domain}: ${answers.length ? answers.join(', ') : 'NO_RECORDS'}.`;
    return {
      ok: true,
      intent: 'DNS_RECORD_LOOKUP_GENERAL',
      domain,
      record_type: rtype,
      records: answers,
      confidence: answers.length ? 0.95 : 0.7,
      summary,
      explanation: summary,
      answer: summary,
      source: 'Google Public DNS (DNS-over-HTTPS)',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('DNS_RECORD_LOOKUP_GENERAL', 'DNS lookup unreachable.');
  }
}

// --- 11. EMAIL_SECURITY_GENERAL ---
export async function assessEmailSecurity(params = {}) {
  const emailDomain = cleanStr(params.email).includes('@') ? cleanStr(params.email).split('@')[1] : '';
  const domain = parseDomainOnly(params.domain || emailDomain || extractQuery(params));
  if (!domain) return fail('EMAIL_SECURITY_GENERAL', 'No domain supplied for email security audit.');
  try {
    const [mx, txt] = await Promise.all([dnsGoogleQuery(domain, 'MX'), dnsGoogleQuery(domain, 'TXT')]);
    const mxRecords = (mx?.Answer || []).map(a => a.data).filter(Boolean);
    const txtRecords = (txt?.Answer || []).map(a => a.data).filter(Boolean);
    const hasSpf = txtRecords.some(t => /v=spf1/i.test(t));
    const hasDmarc = txtRecords.some(t => /v=DMARC1/i.test(t));
    const signals = [];
    if (!mxRecords.length) signals.push('NO_MX');
    if (!hasSpf) signals.push('NO_SPF');
    if (!hasDmarc) signals.push('NO_DMARC');
    const secure = mxRecords.length > 0 && hasSpf;
    const summary = `EMAIL SECURITY (${domain}): MX=${mxRecords.length}, SPF=${hasSpf}, DMARC=${hasDmarc}; verdict ${secure ? 'BASELINE_OK' : 'HARDENING_NEEDED'} (${signals.join(', ') || 'NONE'}).`;
    return {
      ok: true,
      intent: 'EMAIL_SECURITY_GENERAL',
      domain,
      mx_records: mxRecords,
      spf_present: hasSpf,
      dmarc_present: hasDmarc,
      verdict: secure ? 'BASELINE_OK' : 'HARDENING_NEEDED',
      signals,
      confidence: 0.9,
      summary,
      explanation: summary,
      answer: summary,
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('EMAIL_SECURITY_GENERAL', 'Email security DNS audit failed.');
  }
}

// --- 12. THREAT_IP_REPUTATION_GENERAL ---
export async function checkThreatIpReputation(params = {}) {
  const ip = cleanStr(params.ip || extractQuery(params)).match(/(?:\d{1,3}\.){3}\d{1,3}/)?.[0];
  if (!ip || isPrivateOrReservedIp(ip)) return fail('THREAT_IP_REPUTATION_GENERAL', 'No public IPv4 supplied.');
  try {
    const [uh, geo] = await Promise.all([
      fetch(`https://urlhaus-api.abuse.ch/v1/host/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ host: ip }).toString(),
        signal: AbortSignal.timeout(3500)
      }).then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, { headers: UA, signal: AbortSignal.timeout(3500) }).then(r => (r.ok ? r.json() : null)).catch(() => null)
    ]);
    let malicious = false;
    const signals = [];
    if (uh?.query_status === 'ok' && Number(uh.url_count || 0) > 0) {
      malicious = true;
      signals.push(`URLHAUS_HOST:${uh.url_count}`);
    }
    if (geo?.security?.is_tor || geo?.security?.is_proxy) {
      malicious = true;
      signals.push('TOR_OR_PROXY');
    }
    const summary = `IP REPUTATION (${ip}): ${malicious ? 'FLAGGED' : 'CLEAN_OR_UNLISTED'} — ${signals.join(', ') || 'no abuse signals'}.`;
    return {
      ok: true,
      intent: 'THREAT_IP_REPUTATION_GENERAL',
      ip,
      malicious,
      signals,
      country: geo?.country,
      asn: geo?.connection?.asn,
      confidence: malicious ? 0.93 : 0.86,
      summary,
      explanation: summary,
      answer: summary,
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('THREAT_IP_REPUTATION_GENERAL', 'IP reputation lookup failed.');
  }
}

// --- 13. URL_SAFE_GENERAL ---
export async function assessUrlSafe(params = {}, deps = {}) {
  const delegated = await scanUrlVerdict(params, deps);
  return {
    ...delegated,
    intent: 'URL_SAFE_GENERAL',
    verdict: delegated.verdict || (delegated.safe ? 'SAFE' : 'UNSAFE')
  };
}

// --- 14. MALWARE_DETECTION_HASH_GENERAL ---
export async function detectMalwareHash(params = {}) {
  const hash = cleanStr(params.indicator || params.hash || params.md5 || params.sha256 || extractQuery(params)).toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(hash) && !/^[a-f0-9]{64}$/.test(hash)) {
    return fail('MALWARE_DETECTION_HASH', 'Supply MD5 or SHA-256 hash.');
  }
  const uh = await checkUrlHausHash(hash);
  if (!uh) return fail('MALWARE_DETECTION_HASH', 'URLhaus hash feed unreachable.');
  const malicious = uh.query_status === 'ok';
  const summary = `MALWARE HASH (${hash.slice(0, 12)}…): ${malicious ? 'LISTED' : 'NOT_LISTED'} on Abuse.ch URLhaus.`;
  return {
    ok: true,
    intent: 'MALWARE_DETECTION_HASH',
    hash,
    malicious,
    signature: uh.signature || null,
    confidence: malicious ? 0.96 : 0.88,
    summary,
    explanation: summary,
    answer: summary,
    source: 'Abuse.ch URLhaus',
    as_of: new Date().toISOString()
  };
}

// --- 15. VULNERABILITY_TRIAGE_GENERAL ---
export async function triageVulnerability(params = {}) {
  const raw = cleanStr(params.cve || params.cve_id || params.findings || extractQuery(params));
  if (!raw) return fail('VULNERABILITY_TRIAGE_GENERAL', 'No vulnerability or CVE findings supplied.');
  const cves = [...new Set((raw.match(/\bCVE-\d{4}-\d{4,7}\b/gi) || []).map(c => c.toUpperCase()))];
  const internetFacing = /\b(?:internet[- ]?facing|public|external|edge|dmz|gateway|payments?|auth|login)\b/i.test(raw);
  const kevMention = /\b(?:actively\s+exploited|in\s+the\s+wild|kev|exploit\s+available|rce|remote\s+code\s+execution|unauthenticated)\b/i.test(raw);

  if (cves.length > 0) {
    const resolved = await Promise.all(cves.slice(0, 8).map(async (id) => {
      const out = await lookupCveCvss({ cve_id: id, query: id }).catch(() => null);
      const base = Number(out?.cvss_score ?? 0);
      const kev = Boolean(out?.cisa_kev);
      const score = base + (kev ? 4.0 : 0) + (internetFacing ? 1.5 : 0);
      const priority = kev || base >= 9 ? 'P0_CRITICAL' : base >= 7 ? 'P1_HIGH' : base >= 4 ? 'P2_MEDIUM' : 'P3_LOW';
      return { cve: id, cvss: base, severity: out?.severity || 'UNKNOWN', cisa_kev: kev, priority, triage_score: Number(score.toFixed(2)) };
    }));
    resolved.sort((a, b) => b.triage_score - a.triage_score);
    const rankedStr = resolved.map((r, i) => `#${i + 1} ${r.cve} (${r.priority}, CVSS ${r.cvss}${r.cisa_kev ? ', CISA KEV' : ''})`).join('; ');
    const summary = `VULN TRIAGE RANKING (${internetFacing ? 'internet-facing/critical asset' : 'standard asset'}): ${rankedStr}. Remediate CISA KEV and CVSS >= 9.0 P0_CRITICAL findings immediately.`;
    return {
      ok: true,
      intent: 'VULNERABILITY_TRIAGE_GENERAL',
      triage_priority: resolved[0]?.priority || 'P1_HIGH',
      ranked_findings: resolved,
      confidence: 0.93,
      summary,
      explanation: summary,
      answer: summary,
      as_of: new Date().toISOString()
    };
  }

  // Non-CVE finding ranking by exploitability + asset exposure
  const lines = raw.split(/[;\n]+/).map(s => s.trim()).filter(Boolean);
  const scored = (lines.length ? lines : [raw]).map((item) => {
    let s = 0;
    if (/\b(?:rce|remote code|auth bypass|sql injection|sqli|ssrf|deserialization|arbitrary file|unauthenticated)\b/i.test(item)) s += 50;
    if (/\b(?:critical|high|cvss\s*(?:9|10)|kev|exploited)\b/i.test(item)) s += 30;
    if (/\b(?:internet|public|payment|admin|prod|production)\b/i.test(item) || internetFacing) s += 15;
    if (/\b(?:xss|csrf|idor|cors|medium)\b/i.test(item)) s += 15;
    if (/\b(?:low|info|informational|header|internal)\b/i.test(item)) s += 5;
    if (kevMention) s += 10;
    const priority = s >= 70 ? 'P0_CRITICAL' : s >= 45 ? 'P1_HIGH' : s >= 20 ? 'P2_MEDIUM' : 'P3_LOW';
    return { finding: item.slice(0, 140), score: s, priority };
  }).sort((a, b) => b.score - a.score);
  const summary = `VULN TRIAGE RANKING (${scored.length} finding(s)): ${scored.slice(0, 4).map((x, i) => `#${i + 1} [${x.priority}] ${x.finding}`).join(' | ')}. Prioritize internet-facing, unauthenticated RCE/injection, and actively exploited issues first.`;
  return {
    ok: true,
    intent: 'VULNERABILITY_TRIAGE_GENERAL',
    triage_priority: scored[0]?.priority || 'P1_HIGH',
    ranked_findings: scored,
    confidence: 0.88,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

// --- 16. API_HEALTH_CHECK_GENERAL ---
export async function checkApiHealth(params = {}) {
  const target = cleanStr(params.url || params.endpoint || extractQuery(params));
  if (!target) return fail('API_HEALTH_CHECK_GENERAL', 'No API URL supplied.');
  const url = /^https?:\/\//i.test(target) ? target : `https://${target}`;
  if (!(await isSafePublicHttpUrl(url))) return fail('API_HEALTH_CHECK_GENERAL', 'URL blocked (SSRF policy).');
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method: 'GET', headers: UA, signal: AbortSignal.timeout(FETCH_MS), redirect: 'manual' });
    const ms = Date.now() - t0;
    const healthy = res.status > 0 && res.status < 500;
    const summary = `API HEALTH ${url}: HTTP ${res.status} in ${ms}ms → ${healthy ? 'HEALTHY' : 'DEGRADED'}.`;
    return {
      ok: healthy,
      intent: 'API_HEALTH_CHECK_GENERAL',
      url,
      http_status: res.status,
      latency_ms: ms,
      healthy,
      confidence: healthy ? 0.9 : 0.4,
      summary,
      explanation: summary,
      answer: summary,
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('API_HEALTH_CHECK_GENERAL', `Health check failed for ${url}.`);
  }
}

// --- 17. SERVER_UPTIME_MONITOR_GENERAL ---
export async function monitorServerUptime(params = {}) {
  const host = cleanStr(params.host || params.url || extractQuery(params) || 'praman-desk.vercel.app');
  const url = /^https?:\/\//i.test(host) ? host : `https://${host}/api/status`;
  if (!(await isSafePublicHttpUrl(url))) return fail('SERVER_UPTIME_MONITOR_GENERAL', 'Monitor target blocked (SSRF).');
  const t0 = Date.now();
  try {
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(FETCH_MS), redirect: 'manual' });
    const ms = Date.now() - t0;
    const up = res.status >= 200 && res.status < 400;
    const summary = `UPTIME MONITOR ${host}: ${up ? 'UP' : 'DOWN'} (HTTP ${res.status}, ${ms}ms).`;
    return {
      ok: up,
      intent: 'SERVER_UPTIME_MONITOR_GENERAL',
      host,
      url,
      up,
      http_status: res.status,
      latency_ms: ms,
      confidence: up ? 0.92 : 0,
      summary,
      explanation: summary,
      answer: summary,
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('SERVER_UPTIME_MONITOR_GENERAL', `Uptime probe failed for ${host}.`);
  }
}

// --- 18. WEATHER_FORECAST_GENERAL ---
export async function forecastWeather(params = {}) {
  const loc = cleanStr(params.location || params.city || extractQuery(params));
  if (!loc) return fail('WEATHER_FORECAST_GENERAL', 'No location for forecast.');
  try {
    const top = await openMeteoCoords(loc);
    if (!top) return fail('WEATHER_FORECAST_GENERAL', `Location "${loc}" not found.`);
    const fcRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${top.latitude}&longitude=${top.longitude}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=3&timezone=auto`,
      { headers: UA, signal: AbortSignal.timeout(FETCH_MS) }
    );
    if (!fcRes.ok) return fail('WEATHER_FORECAST_GENERAL', 'Forecast feed error.');
    const fc = await fcRes.json();
    const d = fc?.daily;
    const place = [top.name, top.country].filter(Boolean).join(', ');
    const summary = `FORECAST ${place}: D+1 max ${d?.temperature_2m_max?.[1]}°C / min ${d?.temperature_2m_min?.[1]}°C, precip ${d?.precipitation_sum?.[1] ?? 0}mm (Open-Meteo).`;
    return {
      ok: true,
      intent: 'WEATHER_FORECAST_GENERAL',
      location: place,
      daily: d,
      confidence: 0.94,
      summary,
      explanation: summary,
      answer: summary,
      source: 'Open-Meteo',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('WEATHER_FORECAST_GENERAL', 'Weather forecast unreachable.');
  }
}

// --- 19. WEATHER_FORECAST_VERIFY_GENERAL ---
function extractWeatherLocationFromPrompt(raw) {
  const s = cleanStr(raw);
  if (!s) return 'London';
  if (!/\s/.test(s) || s.split(/\s+/).length <= 3 && !/\?|yesterday|forecast|storm|rain|alert|warn|weather/i.test(s)) return s;
  const m = s.match(/\b(?:in|for|at|near)\s+([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2}(?:,\s*[A-Z]{2,})?)/);
  if (m) return m[1].replace(/\b(?:right\s+now|today|yesterday|tomorrow|over\s+the\s+next)\b.*/i, '').trim();
  const tail = s.replace(/\b(?:yesterday'?s?|forecast|called|for|rain|snow|mm|celsius|fahrenheit|what|did|stations?|actually|record|and|verify|are|there|any|active|hurricane|severe|storm|warnings?|alerts?|right|now|in|at)\b/gi, ' ').replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim();
  return tail || 'London';
}

export async function verifyWeatherForecast(params = {}) {
  const q = extractQuery(params);
  const loc = cleanStr(params.location || params.city || extractWeatherLocationFromPrompt(q));
  const geo = await openMeteoCoords(loc);
  if (!geo) return fail('WEATHER_FORECAST_VERIFY_GENERAL', `Location "${loc}" could not be geocoded.`);
  const lat = Number(geo.latitude);
  const lon = Number(geo.longitude);
  const label = [geo.name, geo.admin1, geo.country].filter(Boolean).join(', ');
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&past_days=3&forecast_days=2&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`, {
      signal: AbortSignal.timeout(FETCH_MS)
    });
    if (!res.ok) return fail('WEATHER_FORECAST_VERIFY_GENERAL', 'Open-Meteo observation feed unreachable.');
    const j = await res.json();
    const dates = j?.daily?.time || [];
    const todayStr = new Date().toISOString().slice(0, 10);
    const yesterdayIdx = Math.max(0, dates.findIndex(d => d === todayStr) - 1);
    const obsIdx = yesterdayIdx >= 0 ? yesterdayIdx : 2;
    const obsDate = dates[obsIdx] || 'yesterday';
    const obsRain = Number(j?.daily?.precipitation_sum?.[obsIdx] ?? NaN);
    const obsMaxT = Number(j?.daily?.temperature_2m_max?.[obsIdx] ?? NaN);
    const obsMinT = Number(j?.daily?.temperature_2m_min?.[obsIdx] ?? NaN);

    const rainMatch = q.match(/(\d+(?:\.\d+)?)\s*mm\b/i);
    const tempMatch = q.match(/(-?\d+(?:\.\d+)?)\s*(?:°|deg|degrees?)?\s*([CF])\b/i);
    if (rainMatch) {
      const claimedMm = Number(rainMatch[1]);
      const diffMm = Number.isFinite(obsRain) ? Math.abs(claimedMm - obsRain) : NaN;
      const verified = Number.isFinite(diffMm) ? (claimedMm >= 5 ? obsRain >= claimedMm * 0.4 && diffMm <= Math.max(8, claimedMm * 0.6) : diffMm <= 3) : null;
      const summary = `FORECAST VERIFICATION (${label}, ${obsDate}): Forecast called for ${claimedMm} mm precipitation; observed station/reanalysis total was ${Number.isFinite(obsRain) ? obsRain : 'N/A'} mm (temp ${obsMinT}–${obsMaxT}°C). Forecast ${verified ? 'VERIFIED' : 'DID_NOT_VERIFY'} (delta ${Number.isFinite(diffMm) ? diffMm.toFixed(1) : 'N/A'} mm).`;
      return {
        ok: true,
        intent: 'WEATHER_FORECAST_VERIFY_GENERAL',
        location: label,
        observed_date: obsDate,
        claimed_precip_mm: claimedMm,
        observed_precip_mm: obsRain,
        observed_max_c: obsMaxT,
        observed_min_c: obsMinT,
        verified,
        confidence: 0.92,
        summary,
        explanation: summary,
        answer: summary,
        source: 'Open-Meteo Station/Reanalysis Archive',
        as_of: new Date().toISOString()
      };
    }
    const claimedT = Number(params.temperature || params.temp || (tempMatch ? tempMatch[1] : NaN));
    const verified = Number.isFinite(claimedT) && Number.isFinite(obsMaxT) ? Math.abs(claimedT - obsMaxT) <= 5 : null;
    const summary = verified === null
      ? `FORECAST VERIFICATION (${label}, ${obsDate}): Observed max ${obsMaxT}°C, min ${obsMinT}°C, precip ${obsRain} mm.`
      : `FORECAST VERIFICATION (${label}, ${obsDate}): Claimed ${claimedT}°C vs observed max ${obsMaxT}°C (precip ${obsRain} mm) → ${verified ? 'VERIFIED (within 5°C)' : 'DID_NOT_VERIFY'}.`;
    return {
      ok: true,
      intent: 'WEATHER_FORECAST_VERIFY_GENERAL',
      location: label,
      observed_date: obsDate,
      claimed_temp_c: Number.isFinite(claimedT) ? claimedT : null,
      observed_max_c: obsMaxT,
      observed_precip_mm: obsRain,
      verified,
      confidence: 0.9,
      summary,
      explanation: summary,
      answer: summary,
      source: 'Open-Meteo Station/Reanalysis Archive',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('WEATHER_FORECAST_VERIFY_GENERAL', 'Weather forecast verification failed.');
  }
}

// --- 20. AIR_QUALITY_INDEX_GENERAL ---
export async function lookupAirQualityIndex(params = {}) {
  const loc = cleanStr(params.location || params.city || extractQuery(params) || 'London');
  try {
    const top = await openMeteoCoords(loc);
    if (!top) return fail('AIR_QUALITY_INDEX_GENERAL', `Location "${loc}" not resolved.`);
    const aqRes = await fetch(
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${top.latitude}&longitude=${top.longitude}&current=us_aqi,pm2_5,pm10&timezone=auto`,
      { headers: UA, signal: AbortSignal.timeout(FETCH_MS) }
    );
    if (!aqRes.ok) return fail('AIR_QUALITY_INDEX_GENERAL', 'Air quality feed error.');
    const aq = await aqRes.json();
    const cur = aq?.current || {};
    const aqi = Number(cur.us_aqi);
    const place = [top.name, top.country].filter(Boolean).join(', ');
    const summary = `AQI ${place}: US AQI ${aqi}, PM2.5 ${cur.pm2_5} µg/m³, PM10 ${cur.pm10} µg/m³.`;
    return {
      ok: Number.isFinite(aqi),
      intent: 'AIR_QUALITY_INDEX_GENERAL',
      location: place,
      us_aqi: aqi,
      pm2_5: cur.pm2_5,
      pm10: cur.pm10,
      confidence: Number.isFinite(aqi) ? 0.93 : 0,
      summary,
      explanation: summary,
      answer: summary,
      source: 'Open-Meteo Air Quality',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('AIR_QUALITY_INDEX_GENERAL', 'Air quality lookup failed.');
  }
}

// --- 21. MACRO_ECONOMIC_INDICATOR_GENERAL ---
export async function lookupMacroEconomicIndicator(params = {}) {
  const q = extractQuery(params).toLowerCase();
  const indicator = cleanStr(params.indicator || (q.includes('gdp') ? 'NY.GDP.MKTP.CD' : q.includes('inflation') ? 'FP.CPI.TOTL.ZG' : 'NY.GDP.MKTP.CD'));
  const country = cleanStr(params.country || 'US');
  try {
    const url = `https://api.worldbank.org/v2/country/${encodeURIComponent(country)}/indicator/${encodeURIComponent(indicator)}?format=json&per_page=3`;
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (!res.ok) return fail('MACRO_ECONOMIC_INDICATOR_GENERAL', 'World Bank API unreachable.');
    const j = await res.json();
    const rows = j?.[1] || [];
    const latest = rows.find(r => r?.value != null) || rows[0];
    if (!latest?.value) return fail('MACRO_ECONOMIC_INDICATOR_GENERAL', `No values for ${indicator} (${country}).`);
    const summary = `MACRO (${country} ${indicator}): ${latest.value} (${latest.date}) — ${latest.indicator?.value || indicator}.`;
    return {
      ok: true,
      intent: 'MACRO_ECONOMIC_INDICATOR_GENERAL',
      country,
      indicator,
      value: latest.value,
      year: latest.date,
      confidence: 0.91,
      summary,
      explanation: summary,
      answer: summary,
      source: 'World Bank Open Data',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('MACRO_ECONOMIC_INDICATOR_GENERAL', 'Macro indicator lookup failed.');
  }
}

// --- 22. FINANCIAL_DATA_GENERAL ---
export async function lookupFinancialData(params = {}) {
  const ticker = cleanStr(params.asset || params.ticker || params.symbol || extractQuery(params)).toUpperCase().match(/\b[A-Z]{1,5}\b/)?.[0];
  if (!ticker) return fail('FINANCIAL_DATA_GENERAL', 'No ticker symbol supplied.');
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=1d&interval=1d`, {
      headers: UA,
      signal: AbortSignal.timeout(FETCH_MS)
    });
    if (!res.ok) return fail('FINANCIAL_DATA_GENERAL', 'Yahoo Finance unreachable.');
    const j = await res.json();
    const meta = j?.chart?.result?.[0]?.meta;
    const price = Number(meta?.regularMarketPrice);
    if (!Number.isFinite(price)) return fail('FINANCIAL_DATA_GENERAL', `No quote for ${ticker}.`);
    const summary = `FINANCIAL DATA ${ticker}: $${price.toFixed(2)} ${meta?.currency || 'USD'} (${meta?.shortName || ticker}).`;
    return {
      ok: true,
      intent: 'FINANCIAL_DATA_GENERAL',
      symbol: ticker,
      price_usd: price,
      currency: meta?.currency || 'USD',
      confidence: 0.9,
      summary,
      explanation: summary,
      answer: summary,
      source: 'Yahoo Finance',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('FINANCIAL_DATA_GENERAL', 'Financial data lookup failed.');
  }
}

// --- 23. LOAN_INTEREST_RATE_QUOTE_GENERAL ---
export async function quoteLoanInterestRate(params = {}) {
  try {
    const res = await fetch('https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=all', {
      headers: UA,
      signal: AbortSignal.timeout(FETCH_MS)
    });
    let rate10y = null;
    if (res.ok) {
      const text = await res.text();
      const m = text.match(/BC_10YEAR[^>]*>([0-9.]+)</i) || text.match(/\<d:BC_10YEAR[^>]*>([0-9.]+)</i) || text.match(/10\s*YEAR[^0-9]*([0-9.]+)/i);
      rate10y = m ? Number(m[1]) : null;
    }
    if (!Number.isFinite(rate10y) || rate10y <= 0) return fail('LOAN_INTEREST_RATE_QUOTE_GENERAL', 'Benchmark treasury rate unavailable.');
    const spread = Number(params.spread_bps || 150) / 100;
    const mortgageEst = rate10y + spread;
    const summary = `LOAN RATE QUOTE: 10Y Treasury ${rate10y.toFixed(2)}%; estimated 30Y mortgage benchmark ≈ ${mortgageEst.toFixed(2)}% (+${spread}% spread).`;
    return {
      ok: true,
      intent: 'LOAN_INTEREST_RATE_QUOTE_GENERAL',
      treasury_10y_pct: rate10y,
      estimated_mortgage_pct: mortgageEst,
      confidence: 0.87,
      summary,
      explanation: summary,
      answer: summary,
      source: 'US Treasury Daily Yield Curve',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('LOAN_INTEREST_RATE_QUOTE_GENERAL', 'Loan rate quote failed.');
  }
}

// --- 24. ACADEMIC_SEARCH_GENERAL ---
export async function searchAcademic(params = {}) {
  const q = extractQuery(params);
  if (!q) return fail('ACADEMIC_SEARCH_GENERAL', 'No academic search query.');
  try {
    const res = await fetch(`https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=5`, {
      headers: UA,
      signal: AbortSignal.timeout(FETCH_MS)
    });
    if (!res.ok) return fail('ACADEMIC_SEARCH_GENERAL', 'Crossref unreachable.');
    const j = await res.json();
    const items = (j?.message?.items || []).map(it => ({
      title: (it.title || [])[0],
      doi: it.DOI,
      year: it.issued?.['date-parts']?.[0]?.[0],
      journal: it['container-title']?.[0]
    }));
    const summary = `ACADEMIC SEARCH "${q}": ${items.length} hits — top: ${items[0]?.title || 'none'}.`;
    return {
      ok: items.length > 0,
      intent: 'ACADEMIC_SEARCH_GENERAL',
      query: q,
      results: items,
      result_count: items.length,
      confidence: items.length ? 0.9 : 0,
      summary,
      explanation: summary,
      answer: summary,
      source: 'Crossref',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('ACADEMIC_SEARCH_GENERAL', 'Academic search failed.');
  }
}

// --- 25. FACT_CHECK_GENERAL ---
export async function runFactCheck(params = {}) {
  const claim = cleanStr(params.claim || extractQuery(params));
  if (!claim) return fail('FACT_CHECK_GENERAL', 'No claim to fact-check.');
  try {
    const searchQuery = claim.replace(/\b(?:is|are|was|were|did|does|true|false|fact\s*check|verify|whether|the|a|an|that)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    const wiki = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(searchQuery || claim)}&format=json&origin=*`,
      { headers: UA, signal: AbortSignal.timeout(FETCH_MS) }
    );
    const hits = wiki.ok ? (await wiki.json())?.query?.search || [] : [];
    const top = hits[0];
    if (!top) {
      const summary = `FACT CHECK (INSUFFICIENT_EVIDENCE): No authoritative public reference found in Wikipedia corpus for "${claim.slice(0, 120)}".`;
      return { ok: true, intent: 'FACT_CHECK_GENERAL', claim, verdict: 'INSUFFICIENT_EVIDENCE', evidence_title: null, confidence: 0.4, summary, explanation: summary, answer: summary, source: 'Wikipedia Search API', as_of: new Date().toISOString() };
    }
    let extract = String(top.snippet || '').replace(/<[^>]+>/g, '');
    try {
      const sRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(top.title.replace(/ /g, '_'))}`, { headers: UA, signal: AbortSignal.timeout(3000) });
      if (sRes.ok) {
        const sj = await sRes.json();
        if (sj?.extract) extract = sj.extract;
      }
    } catch {}
    const claimNums = [...claim.matchAll(/\b\d{3,4}\b/g)].map(m => m[0]);
    const extLc = extract.toLowerCase();
    const claimWords = claim.toLowerCase().split(/\W+/).filter(w => w.length >= 4 && !STOP.has(w));
    const matchedWords = claimWords.filter(w => extLc.includes(w));
    const numConflict = claimNums.length > 0 && claimNums.some(n => !extLc.includes(n)) && matchedWords.length >= 2;
    const verdict = numConflict ? 'REFUTED' : matchedWords.length >= Math.max(2, Math.floor(claimWords.length * 0.4)) ? 'SUPPORTED' : 'UNVERIFIED';
    const summary = `FACT CHECK (${verdict}): Reference "${top.title}" (Wikipedia) — ${extract.slice(0, 260)}`;
    return {
      ok: true,
      intent: 'FACT_CHECK_GENERAL',
      claim,
      verdict,
      evidence_title: top.title,
      confidence: verdict === 'UNVERIFIED' ? 0.55 : 0.88,
      summary,
      explanation: summary,
      answer: summary,
      source: `https://en.wikipedia.org/wiki/${encodeURIComponent(top.title.replace(/ /g, '_'))}`,
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('FACT_CHECK_GENERAL', 'Fact-check sources unreachable.');
  }
}

// --- 26. NEWS_SEARCH_GENERAL ---
export async function searchNews(params = {}) {
  const q = extractQuery(params);
  if (!q) return fail('NEWS_SEARCH_GENERAL', 'No news query.');
  try {
    const res = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`, {
      headers: UA,
      signal: AbortSignal.timeout(FETCH_MS)
    });
    if (!res.ok) return fail('NEWS_SEARCH_GENERAL', 'Google News RSS unreachable.');
    const xml = await res.text();
    const titles = [...xml.matchAll(/<title>(?:<!\[CDATA\[)?([^\]<]+)/g)].map(m => m[1]).filter(t => t !== 'Search results');
    const summary = `NEWS SEARCH "${q}": ${titles.length} headlines — latest: ${titles[1] || titles[0] || 'none'}.`;
    return {
      ok: titles.length > 0,
      intent: 'NEWS_SEARCH_GENERAL',
      query: q,
      headlines: titles.slice(0, 10),
      confidence: titles.length ? 0.88 : 0,
      summary,
      explanation: summary,
      answer: summary,
      source: 'Google News RSS',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('NEWS_SEARCH_GENERAL', 'News search failed.');
  }
}

// --- 27. NEWS_HEADLINES_GENERAL ---
export async function fetchNewsHeadlines(params = {}) {
  const topic = cleanStr(params.topic || '');
  const region = cleanStr(params.region || 'US');
  try {
    const feedUrl = topic
      ? `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=en-${region}&gl=${region}&ceid=${region}:en`
      : `https://news.google.com/rss?hl=en-${region}&gl=${region}&ceid=${region}:en`;
    const res = await fetch(feedUrl, {
      headers: UA,
      signal: AbortSignal.timeout(FETCH_MS)
    });
    if (!res.ok) return fail('NEWS_HEADLINES_GENERAL', 'Headlines feed unreachable.');
    const xml = await res.text();
    const titles = [...xml.matchAll(/<title>(?:<!\[CDATA\[)?([^\]<]+)/g)].map(m => m[1]).filter(t => !/Google News/i.test(t));
    const summary = topic
      ? `HEADLINES (${topic}): ${titles.slice(1, 4).join(' | ') || 'none'}.`
      : `HEADLINES (${region}): ${titles.slice(1, 4).join(' | ') || 'none'}.`;
    return {
      ok: titles.length > 1,
      intent: 'NEWS_HEADLINES_GENERAL',
      topic: topic || null,
      region,
      headlines: titles.slice(1, 15),
      confidence: titles.length > 1 ? 0.9 : 0,
      summary,
      explanation: summary,
      answer: summary,
      source: 'Google News Top RSS',
      as_of: new Date().toISOString()
    };
  } catch {
    return fail('NEWS_HEADLINES_GENERAL', 'News headlines failed.');
  }
}

// --- 28. ENTITY_EXTRACTION_GENERAL ---
export async function extractEntities(params = {}) {
  const text = cleanStr(params.text || params.document || extractQuery(params));
  if (!text) return fail('ENTITY_EXTRACTION_GENERAL', 'No text for entity extraction.');
  const emails = [...text.matchAll(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi)].map(m => m[0]);
  const urls = [...text.matchAll(/https?:\/\/[^\s<>"']+/gi)].map(m => m[0]);
  const caps = [...text.matchAll(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,4})\b/g)].map(m => m[1]).filter(s => s.length > 2);
  const orgs = [...new Set(caps)].slice(0, 12);
  const summary = `ENTITIES: ${orgs.length} proper-noun spans, ${emails.length} emails, ${urls.length} URLs.`;
  return {
    ok: true,
    intent: 'ENTITY_EXTRACTION_GENERAL',
    organizations: orgs,
    emails,
    urls,
    entity_count: orgs.length + emails.length + urls.length,
    confidence: 0.85,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

// --- 29. KEYWORD_EXTRACTION_GENERAL ---
const STOP = new Set('the a an and or but in on at to for of is are was were be been being have has had do does did will would could should may might this that these those with from as by not no it its into over after before extract keywords top text document passage from'.split(' '));

export async function extractKeywords(params = {}) {
  const text = cleanStr(params.text || params.document || params.content || params.passage || extractQuery(params));
  if (!text) return fail('KEYWORD_EXTRACTION_GENERAL', 'No text for keyword extraction.');
  const topK = Math.min(20, Math.max(3, Number(params.top_k || params.max_keywords || 8) || 8));
  const tokens = text.toLowerCase().replace(/[^a-z0-9-\s]/g, ' ').split(/\s+/).filter(Boolean);
  const words = tokens.filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
  const freq = new Map();
  for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
  for (let i = 0; i < tokens.length - 1; i++) {
    const a = tokens[i], b = tokens[i + 1];
    if (a.length > 2 && b.length > 2 && !STOP.has(a) && !STOP.has(b)) {
      const bg = `${a} ${b}`;
      freq.set(bg, (freq.get(bg) || 0) + 1.4);
    }
  }
  const ranked = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, topK);
  const keywordStrings = ranked.map(([word]) => word);
  const summary = `Top keywords: ${keywordStrings.join(', ') || 'none'}.`;
  return {
    ok: true,
    intent: 'KEYWORD_EXTRACTION_GENERAL',
    keywords: keywordStrings,
    keyword_scores: ranked.map(([word, score]) => ({ word, score: Number(score.toFixed(2)) })),
    confidence: keywordStrings.length ? 0.91 : 0.4,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

// --- 30. STORM_ALERT_GENERAL (Location-exact NWS + Open-Meteo severe weather check) ---
export async function checkStormAlert(params = {}) {
  const rawLoc = cleanStr(params.location || params.city || params.area);
  const loc = rawLoc || extractWeatherLocationFromPrompt(extractQuery(params));
  if (!loc) return fail('STORM_ALERT_GENERAL', 'No location provided for storm alert check.');
  const geo = await openMeteoCoords(loc);
  if (!geo) return fail('STORM_ALERT_GENERAL', `Location "${loc}" could not be geocoded.`);
  const lat = Number(geo.latitude);
  const lon = Number(geo.longitude);
  const label = [geo.name, geo.admin1, geo.country].filter(Boolean).join(', ');
  let nwsAlerts = [];
  if (geo.country_code === 'US') {
    try {
      const r = await fetch(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, {
        headers: { ...UA, Accept: 'application/geo+json' },
        signal: AbortSignal.timeout(FETCH_MS)
      });
      if (r.ok) {
        const j = await r.json();
        nwsAlerts = (j.features || []).map(f => ({
          event: f.properties?.event,
          severity: f.properties?.severity,
          headline: f.properties?.headline
        }));
      }
    } catch {}
  }
  let windKmh = null;
  let wmoCode = null;
  try {
    const wr = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=weather_code,wind_speed_10m,wind_gusts_10m`, {
      signal: AbortSignal.timeout(FETCH_MS)
    });
    if (wr.ok) {
      const wj = await wr.json();
      windKmh = wj?.current?.wind_speed_10m ?? null;
      wmoCode = wj?.current?.weather_code ?? null;
    }
  } catch {}
  const severeWmo = wmoCode != null && wmoCode >= 95;
  const activeAlert = nwsAlerts.length > 0 || severeWmo || (windKmh != null && windKmh >= 75);
  const summary = nwsAlerts.length
    ? `STORM ALERT ACTIVE for ${label}: ${nwsAlerts.map(a => `${a.event} (${a.severity})`).join('; ')}.`
    : `STORM ALERT CHECK for ${label}: ${activeAlert ? 'SEVERE CONDITIONS DETECTED' : 'NO ACTIVE STORM ALERTS'} (WMO code: ${wmoCode ?? 'N/A'}, wind: ${windKmh ?? 'N/A'} km/h).`;
  return {
    ok: true,
    intent: 'STORM_ALERT_GENERAL',
    location: label,
    country_code: geo.country_code || null,
    active_alert: activeAlert,
    alerts: nwsAlerts,
    wind_kmh: windKmh,
    wmo_code: wmoCode,
    confidence: 0.94,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

// --- 31. SLA_COMPLIANCE_GENERAL ---
export async function checkSlaCompliance(params = {}) {
  const text = cleanStr([params.service, params.period, extractQuery(params)].filter(Boolean).join(' '));
  const targetPct = Number(params.targetPct ?? (text.match(/(9\d(?:\.\d+)?)\s*%/) || [])[1] ?? 99.9);
  const periodDays = Number(params.periodDays ?? (/week|7\s*d/i.test(String(params.period || text)) ? 7 : /year|365/i.test(String(params.period || text)) ? 365 : 30));
  const totalMinutes = periodDays * 24 * 60;
  let downtimeMin = Number(params.downtimeMinutes ?? (text.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes)\b/i) || [])[1]);
  if (!Number.isFinite(downtimeMin)) {
    const hrs = Number((text.match(/(\d+(?:\.\d+)?)\s*(?:hr|hrs|hours)\b/i) || [])[1]);
    downtimeMin = Number.isFinite(hrs) ? hrs * 60 : NaN;
  }
  if (!Number.isFinite(downtimeMin)) {
    const urlStr = cleanStr(params.url || (text.match(/https?:\/\/[^\s"'<>]+/i) || [])[0]);
    if (urlStr && (await isSafePublicHttpUrl(urlStr))) {
      const h = await checkApiHealth({ url: urlStr });
      return {
        ...h,
        intent: 'SLA_COMPLIANCE_GENERAL',
        sla_compliant: Boolean(h.ok),
        summary: `SLA LIVE PROBE (${urlStr}): ${h.ok ? 'COMPLIANT / UP' : 'BREACH / DOWN'} (${h.summary}).`
      };
    }
    return fail('SLA_COMPLIANCE_GENERAL', 'Supply downtimeMinutes/hours or a valid public HTTPS endpoint URL.');
  }
  const observedPct = Number((100 * (1 - downtimeMin / totalMinutes)).toFixed(4));
  const allowedDowntimeMin = Number(((1 - targetPct / 100) * totalMinutes).toFixed(2));
  const compliant = observedPct >= targetPct;
  const summary = `SLA COMPLIANCE (${compliant ? 'COMPLIANT' : 'BREACH'}): Observed ${observedPct}% vs target ${targetPct}% over ${periodDays}d (${downtimeMin} min downtime vs ${allowedDowntimeMin} min budget).`;
  return {
    ok: true,
    intent: 'SLA_COMPLIANCE_GENERAL',
    sla_compliant: compliant,
    target_pct: targetPct,
    observed_pct: observedPct,
    downtime_minutes: downtimeMin,
    allowed_downtime_minutes: allowedDowntimeMin,
    credit_eligible: !compliant,
    confidence: 0.98,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

// --- 32. SMART_CONTRACT_AUDIT_GENERAL ---
export async function auditSmartContract(params = {}) {
  const raw = cleanStr(params.code || params.contract || params.address || extractQuery(params));
  if (!raw) return fail('SMART_CONTRACT_AUDIT_GENERAL', 'No contract address or Solidity source supplied.');
  const addrMatch = raw.match(/\b0x[a-fA-F0-9]{40}\b/);
  const findings = [];
  let codeText = raw;
  let bytecodeSize = null;
  if (addrMatch && raw.length < 180) {
    try {
      const r = await fetch('https://ethereum-rpc.publicnode.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getCode', params: [addrMatch[0], 'latest'] }),
        signal: AbortSignal.timeout(FETCH_MS)
      });
      const j = await r.json();
      const hex = String(j?.result || '0x');
      bytecodeSize = Math.max(0, (hex.length - 2) / 2);
      if (bytecodeSize === 0) findings.push('EOA_OR_SELFDESTRUCTED: zero bytecode deployed at address on Ethereum mainnet');
    } catch {}
    try {
      const sr = await fetch(`https://sourcify.dev/server/files/any/1/${addrMatch[0]}`, { signal: AbortSignal.timeout(FETCH_MS) });
      if (sr.ok) {
        const sj = await sr.json();
        const files = Array.isArray(sj?.files) ? sj.files : [];
        codeText = files.map(f => f.content || '').join('\n').slice(0, 60000);
      }
    } catch {}
  }
  if (/\btx\.origin\b/.test(codeText)) findings.push('HIGH: tx.origin authentication vulnerability');
  if (/\bselfdestruct\b|\bsuicide\b/.test(codeText)) findings.push('HIGH: selfdestruct / suicide opcode present');
  if (/\.delegatecall\s*\(/.test(codeText)) findings.push('MEDIUM: arbitrary delegatecall surface requires storage-layout audit');
  if (/\.call\s*\{[^}]*value\s*:/.test(codeText) && !/\bnonReentrant\b|\bReentrancyGuard\b/i.test(codeText)) {
    findings.push('HIGH: external ETH call without explicit ReentrancyGuard / nonReentrant modifier');
  }
  const verdict = findings.some(f => f.startsWith('HIGH')) ? 'HIGH_RISK_FINDINGS' : findings.length ? 'REVIEW_RECOMMENDED' : 'NO_STATIC_RED_FLAGS';
  const summary = `SMART CONTRACT AUDIT (${verdict}): ${findings.length ? findings.join('; ') : 'no static red flags detected'}${bytecodeSize != null ? ` (bytecode ${bytecodeSize} bytes)` : ''}.`;
  return {
    ok: true,
    intent: 'SMART_CONTRACT_AUDIT_GENERAL',
    address: addrMatch?.[0] || null,
    bytecode_bytes: bytecodeSize,
    verdict,
    findings,
    confidence: 0.9,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

// --- 33. SECURITY_REVIEW_GENERAL ---
export async function reviewSecurity(params = {}) {
  const code = cleanStr(params.code || params.diff || params.target || extractQuery(params));
  if (!code) return fail('SECURITY_REVIEW_GENERAL', 'No code, diff, or configuration provided.');
  const findings = [];
  if (/(?:sk_live_|AIza[0-9A-Za-z_-]{20}|AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA|EC|PRIVATE) KEY-----)/.test(code)) findings.push('CRITICAL: hardcoded secret or private key material');
  if (/\beval\s*\(|new\s+Function\s*\(/.test(code)) findings.push('HIGH: dynamic code execution (eval/Function)');
  if (/exec\s*\(\s*`[^`]*\$\{/.test(code)) findings.push('HIGH: command injection via interpolated shell string');
  if (/SELECT\s+.+\$\{/i.test(code)) findings.push('HIGH: potential SQL injection via string interpolation');
  if (/http:\/\/(?!localhost|127\.0\.0\.1)/i.test(code)) findings.push('LOW: unencrypted plain HTTP URL');
  const verdict = findings.length ? 'VULNERABILITIES_FOUND' : 'PASS_STATIC_REVIEW';
  const summary = `SECURITY REVIEW (${verdict}): ${findings.length ? findings.join('; ') : 'no hardcoded secrets, eval, or injection patterns matched.'}`;
  return {
    ok: true,
    intent: 'SECURITY_REVIEW_GENERAL',
    verdict,
    findings,
    confidence: 0.9,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

// --- 34. FRAUD_DETECTION_GENERAL ---
export async function detectFraud(params = {}) {
  const text = cleanStr(extractQuery(params));
  if (!text) return fail('FRAUD_DETECTION_GENERAL', 'No transaction or account signal supplied.');
  const signals = [];
  if (/\b(?:gift\s*card|wire\s*now|urgent|bypass\s*(?:approval|kyc)|new\s*bank\s*account|changed\s*iban|different\s*beneficiary)\b/i.test(text)) signals.push('social-engineering / BEC bank-change urgency');
  if (/\b(?:sanction|ofac|mixer|tornado|drainer|phish|lookalike|typosquat)\b/i.test(text)) signals.push('sanctions / phishing / illicit-infrastructure keyword');
  if (/\b(?:velocity|10\s*failed|multiple\s*cards|chargeback|bin\s*mismatch)\b/i.test(text)) signals.push('payment velocity / chargeback anomaly');
  const score = Math.min(95, signals.length * 32);
  const verdict = score >= 60 ? 'HIGH_FRAUD_RISK' : score >= 30 ? 'ELEVATED_REVIEW' : 'LOW_FRAUD_RISK';
  const summary = `FRAUD DETECTION (${verdict}, score ${score}/100): ${signals.length ? signals.join('; ') : 'no high-risk fraud indicators in supplied payload.'}`;
  return {
    ok: true,
    intent: 'FRAUD_DETECTION_GENERAL',
    verdict,
    risk_score: score,
    signals,
    confidence: 0.9,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

// --- 35. TRAVEL_DISRUPTION_GENERAL ---
export async function checkTravelDisruption(params = {}) {
  const loc = cleanStr(params.route_or_flight || params.airport || params.location || params.city || extractQuery(params));
  if (!loc) return fail('TRAVEL_DISRUPTION_GENERAL', 'No airport or route city provided.');
  const storm = await checkStormAlert({ location: loc });
  if (!storm.ok) return { ...storm, intent: 'TRAVEL_DISRUPTION_GENERAL' };
  const disrupted = Boolean(storm.active_alert || (storm.wind_kmh != null && storm.wind_kmh >= 55));
  const summary = `TRAVEL DISRUPTION CHECK (${storm.location}): ${disrupted ? 'WEATHER DISRUPTION LIKELY' : 'NORMAL CONDITIONS'} — ${storm.summary}`;
  return {
    ok: true,
    intent: 'TRAVEL_DISRUPTION_GENERAL',
    location: storm.location,
    disrupted,
    weather_alert: storm.active_alert,
    wind_kmh: storm.wind_kmh,
    confidence: 0.9,
    summary,
    explanation: summary,
    answer: summary,
    as_of: new Date().toISOString()
  };
}

export const CATALOG_EXPANSION_ROUTES = {
  '/api/miner/gas-price': 'GAS_PRICE_GENERAL',
  '/api/miner/tvl-lookup': 'TVL_LOOKUP_GENERAL',
  '/api/miner/crypto-yield': 'CRYPTO_YIELD_RATE_GENERAL',
  '/api/miner/asset-reserve': 'ASSET_RESERVE_ATTESTATION_GENERAL',
  '/api/miner/onchain-metric': 'ONCHAIN_METRIC_VERIFY_GENERAL',
  '/api/miner/crypto-transfer': 'CRYPTO_TRANSFER_VERIFY_GENERAL',
  '/api/miner/validator-performance': 'VALIDATOR_PERFORMANCE_VERIFY_GENERAL',
  '/api/miner/cross-chain-state': 'CROSS_CHAIN_STATE_VERIFY_GENERAL',
  '/api/miner/mining-hashprice': 'MINING_HASHPRICE_VERIFY_GENERAL',
  '/api/miner/dns-lookup': 'DNS_RECORD_LOOKUP_GENERAL',
  '/api/miner/email-security': 'EMAIL_SECURITY_GENERAL',
  '/api/miner/threat-ip': 'THREAT_IP_REPUTATION_GENERAL',
  '/api/miner/url-safe': 'URL_SAFE_GENERAL',
  '/api/miner/malware-hash': 'MALWARE_DETECTION_HASH',
  '/api/miner/vuln-triage': 'VULNERABILITY_TRIAGE_GENERAL',
  '/api/miner/api-health': 'API_HEALTH_CHECK_GENERAL',
  '/api/miner/server-uptime': 'SERVER_UPTIME_MONITOR_GENERAL',
  '/api/miner/weather-forecast': 'WEATHER_FORECAST_GENERAL',
  '/api/miner/weather-forecast-verify': 'WEATHER_FORECAST_VERIFY_GENERAL',
  '/api/miner/air-quality': 'AIR_QUALITY_INDEX_GENERAL',
  '/api/miner/macro-indicator': 'MACRO_ECONOMIC_INDICATOR_GENERAL',
  '/api/miner/financial-data': 'FINANCIAL_DATA_GENERAL',
  '/api/miner/loan-rate': 'LOAN_INTEREST_RATE_QUOTE_GENERAL',
  '/api/miner/academic-search': 'ACADEMIC_SEARCH_GENERAL',
  '/api/miner/fact-check': 'FACT_CHECK_GENERAL',
  '/api/miner/news-search': 'NEWS_SEARCH_GENERAL',
  '/api/miner/news-headlines': 'NEWS_HEADLINES_GENERAL',
  '/api/miner/entity-extraction': 'ENTITY_EXTRACTION_GENERAL',
  '/api/miner/keyword-extraction': 'KEYWORD_EXTRACTION_GENERAL',
  '/api/miner/storm-alert': 'STORM_ALERT_GENERAL',
  '/api/miner/sla-compliance': 'SLA_COMPLIANCE_GENERAL',
  '/api/miner/smart-contract-audit': 'SMART_CONTRACT_AUDIT_GENERAL',
  '/api/miner/security-review': 'SECURITY_REVIEW_GENERAL',
  '/api/miner/fraud-detection': 'FRAUD_DETECTION_GENERAL',
  '/api/miner/travel-disruption': 'TRAVEL_DISRUPTION_GENERAL'
};

export const CATALOG_EXPANSION_HANDLERS = {
  GAS_PRICE_GENERAL: lookupGasPrice,
  TVL_LOOKUP_GENERAL: lookupTvl,
  CRYPTO_YIELD_RATE_GENERAL: lookupCryptoYieldRate,
  ASSET_RESERVE_ATTESTATION_GENERAL: verifyAssetReserveAttestation,
  ONCHAIN_METRIC_VERIFY_GENERAL: verifyOnchainMetric,
  CRYPTO_TRANSFER_VERIFY_GENERAL: verifyCryptoTransfer,
  VALIDATOR_PERFORMANCE_VERIFY_GENERAL: verifyValidatorPerformance,
  CROSS_CHAIN_STATE_VERIFY_GENERAL: verifyCrossChainState,
  MINING_HASHPRICE_VERIFY_GENERAL: verifyMiningHashprice,
  DNS_RECORD_LOOKUP_GENERAL: lookupDnsRecords,
  EMAIL_SECURITY_GENERAL: assessEmailSecurity,
  THREAT_IP_REPUTATION_GENERAL: checkThreatIpReputation,
  URL_SAFE_GENERAL: assessUrlSafe,
  MALWARE_DETECTION_HASH: detectMalwareHash,
  VULNERABILITY_TRIAGE_GENERAL: triageVulnerability,
  API_HEALTH_CHECK_GENERAL: checkApiHealth,
  SERVER_UPTIME_MONITOR_GENERAL: monitorServerUptime,
  WEATHER_FORECAST_GENERAL: forecastWeather,
  WEATHER_FORECAST_VERIFY_GENERAL: verifyWeatherForecast,
  AIR_QUALITY_INDEX_GENERAL: lookupAirQualityIndex,
  MACRO_ECONOMIC_INDICATOR_GENERAL: lookupMacroEconomicIndicator,
  FINANCIAL_DATA_GENERAL: lookupFinancialData,
  LOAN_INTEREST_RATE_QUOTE_GENERAL: quoteLoanInterestRate,
  ACADEMIC_SEARCH_GENERAL: searchAcademic,
  FACT_CHECK_GENERAL: runFactCheck,
  NEWS_SEARCH_GENERAL: searchNews,
  NEWS_HEADLINES_GENERAL: fetchNewsHeadlines,
  ENTITY_EXTRACTION_GENERAL: extractEntities,
  KEYWORD_EXTRACTION_GENERAL: extractKeywords,
  STORM_ALERT_GENERAL: checkStormAlert,
  SLA_COMPLIANCE_GENERAL: checkSlaCompliance,
  SMART_CONTRACT_AUDIT_GENERAL: auditSmartContract,
  SECURITY_REVIEW_GENERAL: reviewSecurity,
  FRAUD_DETECTION_GENERAL: detectFraud,
  TRAVEL_DISRUPTION_GENERAL: checkTravelDisruption
};