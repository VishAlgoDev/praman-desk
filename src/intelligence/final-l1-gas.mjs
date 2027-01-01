// GAS_PRICE_GENERAL: adds USD costs, a Uniswap-swap estimate and an EIP-4844 blob cost to the live fee answer.
// Prices come from DefiLlama's keyless coins API; blob base fee from eth_blobBaseFee.
const COIN_ID = {
  ETH: 'coingecko:ethereum',
  POL: 'coingecko:polygon-ecosystem-token',
  BNB: 'coingecko:binancecoin',
  AVAX: 'coingecko:avalanche-2',
  CELO: 'coingecko:celo',
  SOL: 'coingecko:solana',
  BTC: 'coingecko:bitcoin'
};
const SWAP_GAS = 165000; // Uniswap V3 single-hop swap, typical range 150k-180k gas
const BLOB_GAS = 131072; // gas per blob (EIP-4844)
const BLOB_RPCS = ['https://ethereum-rpc.publicnode.com', 'https://eth.llamarpc.com', 'https://rpc.mevblocker.io'];

async function nativeUsd(symbol) {
  if (symbol === 'xDAI') return 1;
  const id = COIN_ID[symbol];
  if (!id) return null;
  try {
    const r = await fetch(`https://coins.llama.fi/prices/current/${id}`, { signal: AbortSignal.timeout(2200) });
    if (!r.ok) return null;
    const p = (await r.json())?.coins?.[id]?.price;
    return Number.isFinite(p) && p > 0 ? p : null;
  } catch {
    return null;
  }
}

async function blobBaseFeeWei() {
  for (const rpc of BLOB_RPCS) {
    try {
      const r = await fetch(rpc, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blobBaseFee', params: [] }),
        signal: AbortSignal.timeout(2200)
      });
      if (!r.ok) continue;
      const j = await r.json();
      if (j?.result) return BigInt(j.result);
    } catch {}
  }
  return null;
}

const fixed = (x, maxDp = 12) => {
  if (!Number.isFinite(x)) return 'n/a';
  if (x === 0) return '0';
  const dp = Math.min(maxDp, Math.max(2, 2 - Math.floor(Math.log10(Math.abs(x)))));
  return x.toFixed(dp).replace(/0+$/, '').replace(/\.$/, '');
};
const usd = x => (x === null || !Number.isFinite(x) ? 'USD n/a' : x >= 1 ? `$${x.toFixed(2)}` : `$${fixed(x, 10)}`);

export async function enrichGasAnswer(out, q = '') {
  try {
    if (!out || !out.ok || out.found === false) return out;
    const text = String(q || '');
    const wantBlob = /\b(?:blob|4844)\b/i.test(text);
    const wantSwap = /\b(?:swap|uniswap|sushi\w*|pancake\w*|dex)\b/i.test(text);
    const wantErc = /\berc-?20\b|token\s+transfer/i.test(text);

    if (out.chain === 'solana') {
      const px = await nativeUsd('SOL');
      if (px === null) return out;
      const costUsd = out.standard_transfer_sol * px;
      const lead = `A standard Solana transfer costs about ${fixed(out.standard_transfer_sol)} SOL (${usd(costUsd)} at SOL = $${px.toFixed(2)}).`;
      return withLead(out, lead, { native_price_usd: px, standard_transfer_cost_usd: costUsd, transfer_fee_usd: costUsd, average_fee_usd: costUsd });
    }
    if (out.chain === 'bitcoin') {
      const px = await nativeUsd('BTC');
      if (px === null) return out;
      const sat = out.half_hour_fee_sat_vb * 140;
      const costUsd = (sat / 1e8) * px;
      const lead = `A typical ~140 vB Bitcoin transaction at the 30-minute fee (${out.half_hour_fee_sat_vb} sat/vB) costs about ${Math.round(sat).toLocaleString('en-US')} sats (${usd(costUsd)} at BTC = $${Math.round(px).toLocaleString('en-US')}).`;
      return withLead(out, lead, { native_price_usd: px, typical_tx_cost_usd: costUsd, transfer_fee_usd: costUsd, average_fee_usd: costUsd });
    }
    if (!out.gas_gwei || !out.native_symbol) return out;

    const sym = out.native_symbol;
    const [px, blobWei] = await Promise.all([nativeUsd(sym), wantBlob && out.chain === 'ethereum' ? blobBaseFeeWei() : Promise.resolve(null)]);
    const gwei = out.gas_gwei;
    const cost = gas => (gwei * gas) / 1e9;
    const transfer = cost(21000);
    const erc20 = cost(65000);
    const swap = cost(SWAP_GAS);
    const toUsd = n => (px === null ? null : n * px);
    const pxNote = px === null ? '' : ` (${sym} = $${px >= 100 ? px.toFixed(0) : px.toFixed(4)})`;
    const extra = {
      native_price_usd: px,
      transfer_cost_usd: toUsd(transfer),
      transfer_fee_usd: toUsd(transfer),
      erc20_transfer_cost_usd: toUsd(erc20),
      swap_gas_assumed: SWAP_GAS,
      swap_cost_native: Number(swap.toFixed(12)),
      swap_cost_usd: toUsd(swap),
      average_fee_usd: toUsd(transfer)
    };
    let lead;
    if (wantBlob && out.chain === 'ethereum' && blobWei !== null) {
      const blobCostEth = Number(blobWei * BigInt(BLOB_GAS)) / 1e18;
      const execEth = transfer;
      const totalEth = blobCostEth + execEth;
      Object.assign(extra, {
        blob_base_fee_wei: blobWei.toString(),
        blob_gas_per_blob: BLOB_GAS,
        blob_cost_eth: blobCostEth,
        blob_cost_usd: toUsd(blobCostEth),
        blob_tx_total_eth: totalEth,
        blob_tx_total_usd: toUsd(totalEth)
      });
      lead = `A 1-blob (131,072 bytes) EIP-4844 transaction on Ethereum costs about ${fixed(totalEth)} ETH (${usd(toUsd(totalEth))})${pxNote}. The blob itself uses ${BLOB_GAS.toLocaleString('en-US')} blob gas at the current blob base fee of ${blobWei.toString()} wei = ${fixed(blobCostEth)} ETH (${usd(toUsd(blobCostEth))}); the 21,000-gas execution part at ${gwei} gwei adds ${fixed(execEth)} ETH (${usd(toUsd(execEth))}).`;
    } else if (wantSwap) {
      lead = `A Uniswap V3 single-hop swap on ${cap(out.chain)} costs about ${fixed(swap)} ${sym} (${usd(toUsd(swap))})${pxNote}, assuming ~${SWAP_GAS.toLocaleString('en-US')} gas (typical range 150,000-180,000 gas, i.e. ${fixed(cost(150000))}-${fixed(cost(180000))} ${sym}) at ${gwei} gwei.`;
    } else if (wantErc) {
      lead = `An ERC-20 transfer on ${cap(out.chain)} costs about ${fixed(erc20)} ${sym} (${usd(toUsd(erc20))})${pxNote}, assuming ~65,000 gas at ${gwei} gwei.`;
    } else {
      lead = `The typical transaction fee on ${cap(out.chain)} is about ${usd(toUsd(transfer))} (${fixed(transfer)} ${sym}) for a simple 21,000-gas transfer at ${gwei} gwei${pxNote}; an ERC-20 transfer is about ${usd(toUsd(erc20))} and a Uniswap swap about ${usd(toUsd(swap))}.`;
    }
    const L2 = new Set(['arbitrum', 'base', 'optimism', 'linea', 'scroll', 'zksync']);
    if (L2.has(out.chain)) lead += ' (L2 execution gas only; the L1 data-posting fee is added on top by the rollup.)';
    return withLead(out, lead, extra);
  } catch {
    return out;
  }
}

const cap = s => String(s || '').replace(/^./, c => c.toUpperCase());

function withLead(out, lead, extra) {
  const summary = `${lead} ${out.summary}`;
  return { ...out, ...extra, summary, explanation: summary, reason: summary, answer: summary };
}
