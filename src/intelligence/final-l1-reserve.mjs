// ASSET_RESERVE_ATTESTATION_GENERAL: answers "are the reserves sufficient?" questions.
//  - Tether (USDT): reads Tether's published transparency data (assets vs liabilities).
//  - Chainlink-PoR-backed tokens (FBTC, WBTC, cbBTC, TUSD, stETH): reserve feed vs ERC-20 totalSupply at the requested block.
const ARCHIVE_RPCS = ['https://eth.drpc.org', 'https://eth-mainnet.public.blastapi.io', 'https://rpc.mevblocker.io', 'https://gateway.tenderly.co/public/mainnet', 'https://eth-pokt.nodies.app'];

const POR_TOKENS = {
  FBTC: { token: '0xC96dE26018A54D51c097160568752c4E3BD6C364', feed: '0x75A0d3264a949C2C920d7F25Df174af1FaF73399', tokenDecimals: 8, feedDecimals: 8, name: 'Function FBTC', unit: 'BTC', multiChain: true },
  WBTC: { token: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', feed: '0xa81FE04086865e63E12dD3776978E49DEEa2ea4e', tokenDecimals: 8, feedDecimals: 8, name: 'Wrapped Bitcoin', unit: 'BTC' },
  CBBTC: { token: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', feed: '0xcBe87Dc0Cf9d807848a3E703B01A90B28eCFb2a7', tokenDecimals: 8, feedDecimals: 8, name: 'Coinbase Wrapped BTC', unit: 'BTC', multiChain: true },
  TUSD: { token: '0x0000000000085d4780B73119b644AE5ecd22b376', feed: '0xBE456fd14720C3aCCc30A2013Bffd782c9Cb75D5', tokenDecimals: 18, feedDecimals: 18, name: 'TrueUSD', unit: 'USD', multiChain: true },
  STETH: { token: '0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84', feed: '0xAd410E655C0fE4741F573152592eeb766e686CE7', tokenDecimals: 18, feedDecimals: 18, name: 'Lido stETH', unit: 'ETH' }
};

const ATTESTATION_PAGES = {
  USDC: 'https://www.circle.com/transparency',
  PYUSD: 'https://www.paxos.com/pyusd-transparency',
  FDUSD: 'https://firstdigitallabs.com/transparency',
  DAI: 'https://makerburn.com',
  USDE: 'https://app.ethena.fi/dashboards/transparency',
  TUSD: 'https://real-time-attest.trueusd.com'
};

async function rpcCall(method, params) {
  for (const rpc of ARCHIVE_RPCS) {
    try {
      const r = await fetch(rpc, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(3000)
      });
      if (!r.ok) continue;
      const j = await r.json().catch(() => null);
      if (typeof j?.result === 'string') return j.result;
    } catch {}
  }
  return null;
}

const money = n => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n).toLocaleString('en-US')}`);
const wrap = (fields, summary) => ({
  ok: true,
  intent: 'ASSET_RESERVE_ATTESTATION_GENERAL',
  ...fields,
  summary,
  explanation: summary,
  reason: summary,
  answer: summary,
  as_of: new Date().toISOString()
});

export function wantsSufficiency(q) {
  return /\b(?:sufficient|enough|fully\s+back\w*|backed|backing|back\s+its|cover\w*|collateral\w*|solven\w*|over-?collateral\w*|attest\w*|reserves?\s+(?:vs|against|ratio))\b/i.test(q);
}

async function tetherAnswer(asset, q) {
  let j;
  try {
    const r = await fetch('https://app.tether.to/transparency.json', { signal: AbortSignal.timeout(3500) });
    if (!r.ok) return null;
    j = await r.json();
  } catch {
    return null;
  }
  const fmt = (j.data_formatted || []).find(x => x.iso === 'usdt');
  const raw = j.data?.usdt || {};
  const assets = Number(fmt?.total_assets ?? raw.total_assets);
  const liabilities = Number(fmt?.total_liabilities ?? raw.total_liabilities);
  const equity = Number(fmt?.shareholder_eq ?? raw.shareholder_eq);
  if (!(assets > 0 && liabilities > 0)) return null;
  const asOf = Number(fmt?.id ?? raw.id);
  const asOfIso = Number.isFinite(asOf) && asOf > 1e9 ? new Date(asOf * 1000).toISOString().slice(0, 10) : null;
  const ratio = (assets / liabilities) * 100;
  const sufficient = assets >= liabilities;
  const eth = (fmt?.blockChains || []).find(b => /ethereum/i.test(b.name));
  const ethAuth = Number(eth?.totalAuthorized);
  const ethNotIssued = Number(eth?.notIssued);
  const ethNote = /ethereum|erc-?20|mainnet/i.test(q) && Number.isFinite(ethAuth)
    ? ` Tether reports reserves for all chains combined and does not segregate them per chain; on Ethereum ${ethAuth.toLocaleString('en-US', { maximumFractionDigits: 0 })} USDT is authorized, of which ${ethNotIssued.toLocaleString('en-US', { maximumFractionDigits: 0 })} is not yet issued, so about ${(ethAuth - ethNotIssued).toLocaleString('en-US', { maximumFractionDigits: 0 })} USDT circulates there.`
    : '';
  const dated = /\b(?:19|20)\d{2}\b/.test(q) && /report\s+dated|as\s+of\s+[A-Z][a-z]+\s+\d/i.test(q)
    ? ' The figures are Tether\'s latest published data, not the specific earlier report named in the question.'
    : '';
  const lead = sufficient
    ? `Yes. Tether's published attestation data${asOfIso ? ` (as of ${asOfIso})` : ''} shows total assets of ${money(assets)} against total liabilities (USDT tokens in circulation) of ${money(liabilities)}, an excess of ${money(equity || assets - liabilities)} and a coverage ratio of ${ratio.toFixed(1)}%, so the reserves are sufficient to cover circulating USDT.`
    : `No. Tether's published data${asOfIso ? ` (as of ${asOfIso})` : ''} shows total assets of ${money(assets)} below total liabilities of ${money(liabilities)} (coverage ${ratio.toFixed(1)}%).`;
  const summary = `${lead}${ethNote}${dated} Source: Tether transparency data (app.tether.to/transparency.json); quarterly assurance opinions by BDO are at tether.to/en/transparency.`;
  return wrap({
    asset: 'USDT',
    name: 'Tether',
    verdict: sufficient ? 'Fully backed' : 'Under-collateralised',
    attestation_verdict: sufficient ? 'CONFIRMED' : 'SHORTFALL',
    total_assets_usd: assets,
    total_liabilities_usd: liabilities,
    excess_reserves_usd: assets - liabilities,
    coverage_ratio_pct: Number(ratio.toFixed(2)),
    attestation_as_of: asOfIso,
    reserve_usd: assets,
    confidence: 0.93,
    source: 'https://app.tether.to/transparency.json (Tether transparency data)'
  }, summary);
}

async function porRatioAnswer(sym, q) {
  const cfg = POR_TOKENS[sym];
  const blockM = q.match(/\bblock\s*(?:number|#|no\.?)?\s*[:#]?\s*(\d[\d,_]*)/i);
  const blockNum = blockM ? Number(blockM[1].replace(/[,_]/g, '')) : null;
  const tag = blockNum ? `0x${blockNum.toString(16)}` : 'latest';
  const [supplyHex, reserveHex] = await Promise.all([
    rpcCall('eth_call', [{ to: cfg.token, data: '0x18160ddd' }, tag]),
    rpcCall('eth_call', [{ to: cfg.feed, data: '0x50d25bcd' }, tag])
  ]);
  if (!supplyHex || !reserveHex || supplyHex === '0x' || reserveHex === '0x') return null;
  const supply = Number(BigInt(supplyHex)) / 10 ** cfg.tokenDecimals;
  let rb = BigInt(reserveHex);
  if (rb >= (1n << 255n)) rb -= (1n << 256n);
  const reserve = Number(rb) / 10 ** cfg.feedDecimals;
  if (!(supply > 0)) return null;
  const pct = (reserve / supply) * 100;
  const fmtN = n => n.toLocaleString('en-US', { maximumFractionDigits: cfg.unit === 'BTC' ? 4 : 2 });
  const where = blockNum ? `at Ethereum block ${blockNum.toLocaleString('en-US')}` : 'at the latest block';
  const verdict = cfg.multiChain ? (pct >= 100 ? 'Exceeds Ethereum supply' : 'Below Ethereum supply') : (pct >= 100 ? 'Fully backed' : 'Under-collateralised');
  const chainNote = cfg.multiChain
    ? ` Note: ${sym} also exists on other chains and the Chainlink feed reports reserves for all of them, while this supply is Ethereum-only, so the percentage overstates true coverage; the like-for-like ratio needs ${sym}'s total supply across all chains.`
    : '';
  const summary = `${sym} reserves are ${pct.toFixed(2)}% of the Ethereum token supply ${where}: the Chainlink Proof of Reserve feed reports ${fmtN(reserve)} ${cfg.unit} against an ERC-20 totalSupply of ${fmtN(supply)} ${sym} (${cfg.name}), ${pct >= 100 ? 'so reserves exceed' : 'so reserves are below'} that supply.${chainNote} Sources: totalSupply() of ${cfg.token} and latestAnswer() of PoR feed ${cfg.feed} read at ${blockNum ? `block ${blockNum}` : 'latest'} via Ethereum archive RPC.`;  return wrap({
    asset: sym,
    name: cfg.name,
    verdict,
    attestation_verdict: pct >= 100 ? 'CONFIRMED' : 'SHORTFALL',
    multi_chain_token: Boolean(cfg.multiChain),
    block_number: blockNum,
    token_supply: supply,
    reserve_amount: reserve,
    reserve_ratio_pct: Number(pct.toFixed(4)),
    por_feed: cfg.feed,
    token_contract: cfg.token,
    confidence: 0.93,
    source: `Chainlink PoR feed ${cfg.feed} + ERC-20 totalSupply (Ethereum JSON-RPC)`
  }, summary);
}

export async function reserveSufficiencyAnswer(params, q) {
  const text = String(q || '');
  const explicit = String(params.asset || params.symbol || params.token || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const mention = (text.match(/\b(USDT|Tether|FBTC|WBTC|cbBTC|TUSD|stETH)\b/i) || [])[1] || '';
  const sym = (explicit || mention.toUpperCase());
  if (/^(?:USDT|TETHER)$/.test(sym) && wantsSufficiency(text)) return tetherAnswer('USDT', text);
  if (POR_TOKENS[sym] && /\b(?:reserve|backing|backed|ratio|supply|attest)\w*/i.test(text)) return porRatioAnswer(sym, text);
  return null;
}

// Honest wrapper for other stablecoins: a market-supply number alone cannot confirm sufficiency.
export function sufficiencyDisclaimer(out, q) {
  if (!out || !out.ok || !out.asset || !wantsSufficiency(q) || out.verdict === 'NOT_FOUND') return out;
  const page = ATTESTATION_PAGES[out.asset];
  const lead = `Sufficiency cannot be confirmed from supply data alone: ${out.asset} circulating supply is ${out.reserve_usd ? `about $${Math.round(out.reserve_usd).toLocaleString('en-US')}` : 'not available'}; whether reserves cover it depends on the issuer's latest attestation (total reserve assets vs liabilities)${page ? `, published at ${page}` : ''}.`;
  const eth = Number.isFinite(out.ethereum_supply) ? ` Ethereum ERC-20 totalSupply: ${Math.round(out.ethereum_supply).toLocaleString('en-US')} ${out.asset}.` : '';
  const peg = Number.isFinite(out.peg_price_usd) ? ` Market price: $${out.peg_price_usd.toFixed(4)}.` : '';
  const summary = `${lead}${eth}${peg} Source: ${out.source}.`;
  return { ...out, verdict: 'Attestation needed', attestation_verdict: 'INCONCLUSIVE', confidence: 0.7, summary, explanation: summary, reason: summary, answer: summary };
}
