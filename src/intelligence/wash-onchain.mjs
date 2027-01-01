/**
 * On-chain transfer-graph analysis for WASH_TRADING_DETECTION_GENERAL.
 *
 * The Devnode intent asks about circular transfers, self-dealing loops and
 * round trips between affiliated wallets. Pool-level volume/TVL ratios only
 * hint at that, so for EVM tokens we read the token's recent ERC-20 Transfer
 * logs from public JSON-RPC nodes and measure the graph directly:
 *
 *  - reciprocal edges (A -> B and B -> A inside the window)
 *  - EOA <-> EOA round trips (both ends have no bytecode, so not a pool/router)
 *  - self transfers (A -> A)
 *  - 3-cycles (A -> B -> C -> A) among the most active addresses
 *
 * Every figure is computed from logs fetched in this request. If the RPCs
 * cannot serve the logs the function returns { ok: false } and the caller
 * falls back to pool telemetry only; nothing is estimated or invented.
 */

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const ZERO = '0x0000000000000000000000000000000000000000';

export const WASH_RPCS = {
  ethereum: ['https://ethereum-rpc.publicnode.com', 'https://1rpc.io/eth', 'https://eth.llamarpc.com'],
  base: ['https://base-rpc.publicnode.com', 'https://1rpc.io/base', 'https://mainnet.base.org'],
  arbitrum: ['https://arbitrum-one-rpc.publicnode.com', 'https://arb1.arbitrum.io/rpc', 'https://1rpc.io/arb'],
  optimism: ['https://optimism-rpc.publicnode.com', 'https://mainnet.optimism.io', 'https://1rpc.io/op'],
  polygon: ['https://polygon-bor-rpc.publicnode.com', 'https://1rpc.io/matic'],
  bsc: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.binance.org']
};

// Block windows sized to roughly 5-10 minutes of activity per chain.
const BLOCK_SPAN = { ethereum: 40, base: 200, arbitrum: 1500, optimism: 200, polygon: 200, bsc: 150 };

async function rpcCall(url, method, params, timeoutMs = 4000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || 'rpc error');
  return j.result;
}

async function rpcBatch(url, calls, timeoutMs = 4000) {
  const body = calls.map((c, i) => ({ jsonrpc: '2.0', id: i, method: c.method, params: c.params }));
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (!Array.isArray(j)) throw new Error('batch unsupported');
  const out = new Array(calls.length).fill(null);
  for (const r of j) if (typeof r?.id === 'number') out[r.id] = r.error ? null : r.result;
  return out;
}

const topicToAddr = (t) => (typeof t === 'string' && t.length >= 42 ? `0x${t.slice(-40)}`.toLowerCase() : null);

/**
 * Pure graph statistics over decoded transfers. Exported for unit tests.
 * @param {{from:string,to:string,value:bigint}[]} transfers
 * @param {Set<string>} [contracts] addresses known to hold bytecode
 */
export function transferGraphStats(transfers, contracts = new Set()) {
  const edges = new Map();
  const degree = new Map();
  let total = 0n;
  let selfCount = 0;
  let selfValue = 0n;
  for (const t of transfers) {
    if (!t.from || !t.to || t.from === ZERO || t.to === ZERO) continue;
    total += t.value;
    degree.set(t.from, (degree.get(t.from) || 0) + 1);
    degree.set(t.to, (degree.get(t.to) || 0) + 1);
    if (t.from === t.to) { selfCount++; selfValue += t.value; continue; }
    const k = `${t.from}>${t.to}`;
    const e = edges.get(k) || { from: t.from, to: t.to, count: 0, value: 0n };
    e.count++; e.value += t.value;
    edges.set(k, e);
  }

  const reciprocal = [];
  const seen = new Set();
  for (const e of edges.values()) {
    const back = edges.get(`${e.to}>${e.from}`);
    if (!back) continue;
    const key = [e.from, e.to].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const matched = e.value < back.value ? e.value : back.value;
    reciprocal.push({ a: e.from, b: e.to, legs: e.count + back.count, matchedValue: matched * 2n });
  }
  reciprocal.sort((x, y) => (y.matchedValue > x.matchedValue ? 1 : y.matchedValue < x.matchedValue ? -1 : 0));

  const isEoa = (a) => !contracts.has(a);
  const eoaPairs = reciprocal.filter(r => isEoa(r.a) && isEoa(r.b));
  const sum = (arr) => arr.reduce((s, r) => s + r.matchedValue, 0n);
  const share = (v) => (total > 0n ? Number((v * 10000n) / total) / 100 : 0);

  // 3-cycles among the 40 most active addresses.
  const hubs = [...degree.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([a]) => a);
  const hubSet = new Set(hubs);
  const out = new Map();
  for (const e of edges.values()) {
    if (!hubSet.has(e.from) || !hubSet.has(e.to)) continue;
    if (!out.has(e.from)) out.set(e.from, new Set());
    out.get(e.from).add(e.to);
  }
  const cycles = [];
  for (const a of hubs) {
    for (const b of out.get(a) || []) {
      if (b <= a) continue;
      for (const c of out.get(b) || []) {
        if (c <= a || c === b) continue;
        if (out.get(c)?.has(a)) cycles.push([a, b, c]);
      }
    }
  }
  const eoaCycles = cycles.filter(cy => cy.every(isEoa));
  const edgeVal = (x, y) => edges.get(`${x}>${y}`)?.value || 0n;
  let cycleValue = 0n;
  for (const [a, b, c] of eoaCycles) {
    let m = edgeVal(a, b); const v2 = edgeVal(b, c); const v3 = edgeVal(c, a);
    if (v2 < m) m = v2; if (v3 < m) m = v3;
    cycleValue += m * 3n;
  }

  const transferCount = transfers.length;
  const topTwo = [...degree.values()].sort((a, b) => b - a).slice(0, 2).reduce((s, n) => s + n, 0);

  return {
    transfers_analyzed: transferCount,
    unique_addresses: degree.size,
    reciprocal_pairs: reciprocal.length,
    reciprocal_volume_share_pct: share(sum(reciprocal)),
    eoa_round_trip_pairs: eoaPairs.length,
    eoa_round_trip_volume_share_pct: share(sum(eoaPairs)),
    eoa_round_trip_transfer_share_pct: transfers.length ? Math.round((eoaPairs.reduce((s, r) => s + r.legs, 0) / transfers.length) * 10000) / 100 : 0,
    self_transfers: selfCount,
    self_transfer_volume_share_pct: share(selfValue),
    three_cycles: cycles.length,
    eoa_three_cycles: eoaCycles.length,
    eoa_cycle_volume_share_pct: share(cycleValue),
    top2_address_activity_share_pct: transferCount ? Math.round((topTwo / (2 * transferCount)) * 10000) / 100 : 0,
    top_round_trips: eoaPairs.slice(0, 3).map(r => ({ wallet_a: r.a, wallet_b: r.b, legs: r.legs })),
    example_cycles: eoaCycles.slice(0, 2)
  };
}

/** Score contribution (0-60) and signal labels from graph stats. */
export function scoreTransferGraph(g, { major = false } = {}) {
  const signals = [];
  let points = 0;
  if (!g || g.transfers_analyzed < 10) return { points, signals };
  // Payment tokens (USDC, WETH...) move between exchange and custody wallets all
  // day, so wallet-to-wallet reciprocity is common and needs a higher bar.
  const strong = major ? Infinity : 20;
  const moderate = major ? Infinity : 5;
  const legShare = g.eoa_round_trip_transfer_share_pct || 0;
  if (g.eoa_round_trip_volume_share_pct >= strong && legShare >= 10 && g.eoa_round_trip_pairs >= 2) {
    points += 45;
    signals.push(`EOA_ROUND_TRIP_VOLUME:${g.eoa_round_trip_volume_share_pct}%_across_${g.eoa_round_trip_pairs}_wallet_pairs`);
  } else if (g.eoa_round_trip_volume_share_pct >= moderate && legShare >= 3) {
    points += 22;
    signals.push(`EOA_ROUND_TRIPS:${g.eoa_round_trip_volume_share_pct}%_volume`);
  }
  if (!major && g.eoa_three_cycles >= 1 && (g.eoa_cycle_volume_share_pct || 0) >= 20) {
    points += 35;
    signals.push(`CIRCULAR_3_HOP_LOOPS:${g.eoa_three_cycles}_carrying_${g.eoa_cycle_volume_share_pct}%`);
  } else if (!major && g.eoa_three_cycles >= 2) {
    points += 15;
    signals.push(`CIRCULAR_3_HOP_LOOPS:${g.eoa_three_cycles}`);
  }
  if (g.self_transfer_volume_share_pct >= 5) {
    points += 10;
    signals.push(`SELF_TRANSFERS:${g.self_transfers}`);
  }
  if (g.top2_address_activity_share_pct >= 60 && g.transfers_analyzed >= 30) {
    points += 10;
    signals.push(`CONCENTRATED_COUNTERPARTIES:top2_${g.top2_address_activity_share_pct}%`);
  }
  return { points: Math.min(60, points), signals };
}

/**
 * Fetch recent Transfer logs for an ERC-20 and compute graph statistics.
 * @returns {Promise<{ok:boolean, chain?:string, token?:string, from_block?:number, to_block?:number, rpc?:string, stats?:object, reason?:string}>}
 */
export async function analyzeTokenTransferGraph({ chain, token, deadlineMs = 6000 }) {
  const rpcs = WASH_RPCS[chain];
  if (!rpcs || !/^0x[a-fA-F0-9]{40}$/.test(String(token || ''))) {
    return { ok: false, reason: 'unsupported_chain_or_token' };
  }
  const started = Date.now();
  let span = BLOCK_SPAN[chain] || 100;
  let lastErr = 'no rpc reachable';
  for (const url of rpcs) {
    if (Date.now() - started > deadlineMs) break;
    try {
      const head = parseInt(await rpcCall(url, 'eth_blockNumber', [], 2500), 16);
      let logs = null;
      for (let attempt = 0; attempt < 3 && !logs; attempt++) {
        try {
          logs = await rpcCall(url, 'eth_getLogs', [{
            address: token,
            topics: [TRANSFER_TOPIC],
            fromBlock: `0x${(head - span).toString(16)}`,
            toBlock: `0x${head.toString(16)}`
          }], 4000);
        } catch (e) {
          lastErr = e.message;
          if (/limit|too many|range|exceed|10000/i.test(e.message)) span = Math.max(5, Math.floor(span / 4));
          else throw e;
        }
      }
      if (!Array.isArray(logs)) continue;
      // A quiet token needs a wider window or the sample says nothing: one Transfer event in six
      // minutes cannot tell a wallet loop from normal flow. Widen in steps while the deadline
      // allows, keeping the widest range that returned more events. A node that refuses the range
      // leaves the previous sample in place rather than failing the whole read.
      if (logs.length < 20) {
        for (const mult of [20, 100, 400]) {
          if (Date.now() - started > deadlineMs / 2) break;
          const wider = (BLOCK_SPAN[chain] || 100) * mult;
          try {
            const more = await rpcCall(url, 'eth_getLogs', [{
              address: token, topics: [TRANSFER_TOPIC],
              fromBlock: `0x${(head - Math.round(wider)).toString(16)}`, toBlock: `0x${head.toString(16)}`
            }], 4000);
            if (Array.isArray(more) && more.length > logs.length) {
              logs = more;
              span = Math.round(wider);
              if (logs.length >= 20) break;
            }
          } catch { /* the node refused this range: keep the sample we have */ }
        }
      }
      const capped = logs.slice(-4000);
      const transfers = [];
      for (const l of capped) {
        const from = topicToAddr(l.topics?.[1]);
        const to = topicToAddr(l.topics?.[2]);
        if (!from || !to || !l.data || l.data === '0x') continue;
        let value;
        try { value = BigInt(l.data.slice(0, 66)); } catch { continue; }
        transfers.push({ from, to, value });
      }

      // Classify the busiest addresses as contract vs EOA (pools/routers are contracts).
      const pre = transferGraphStats(transfers);
      const candidates = new Set();
      const recips = [];
      const edgeSet = new Set(transfers.map(t => `${t.from}>${t.to}`));
      for (const t of transfers) if (edgeSet.has(`${t.to}>${t.from}`) && t.from !== t.to) recips.push(t.from, t.to);
      for (const a of recips) { candidates.add(a); if (candidates.size >= 40) break; }
      const contracts = new Set();
      if (candidates.size && Date.now() - started < deadlineMs) {
        const list = [...candidates];
        try {
          const codes = await rpcBatch(url, list.map(a => ({ method: 'eth_getCode', params: [a, 'latest'] })), 3500);
          codes.forEach((c, i) => { if (c === null || (typeof c === 'string' && c !== '0x' && c.length > 2)) contracts.add(list[i]); });
        } catch {
          // Batch not supported: treat unknown as contract so no EOA round trip is claimed without proof.
          list.forEach(a => contracts.add(a));
        }
      }
      const stats = pre.transfers_analyzed ? transferGraphStats(transfers, contracts) : pre;
      return {
        ok: true,
        chain,
        token: token.toLowerCase(),
        from_block: head - span,
        to_block: head,
        rpc: new URL(url).host,
        stats
      };
    } catch (e) {
      lastErr = e.message;
    }
  }
  return { ok: false, reason: lastErr };
}
