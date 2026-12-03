// Chainlink Proof-of-Reserve feed round reader (answers "read round N of the X Proof of Reserve feed 0x...").
const RPCS = ['https://ethereum-rpc.publicnode.com', 'https://1rpc.io/eth', 'https://eth.llamarpc.com'];

async function ethCall(to, data) {
  for (const rpc of RPCS) {
    try {
      const r = await fetch(rpc, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }),
        signal: AbortSignal.timeout(3500)
      });
      if (!r.ok) continue;
      const j = await r.json();
      if (j.error) return { error: j.error.message || 'call reverted' };
      if (typeof j.result === 'string') return { result: j.result };
    } catch {}
  }
  return null;
}

const word = (hex, i) => hex.slice(2 + i * 64, 2 + (i + 1) * 64);
const toBig = (w, signed = false) => {
  let n = BigInt('0x' + w);
  if (signed && n >= (1n << 255n)) n -= (1n << 256n);
  return n;
};
function decodeString(hex) {
  try {
    const len = Number(toBig(word(hex, 1)));
    const body = hex.slice(2 + 128, 2 + 128 + len * 2);
    return Buffer.from(body, 'hex').toString('utf8');
  } catch { return ''; }
}

export async function porRoundAnswer(params = {}) {
  const q = String(params.query || params.q || params.question || params.prompt || params.text || '').trim();
  const feed = (q.match(/\b0x[a-fA-F0-9]{40}\b/) || [])[0];
  const round = (q.match(/\bround\s*#?\s*(\d{1,30})\b/i) || [])[1];
  if (!feed || !round || !/proof\s*of\s*reserve|\bPoR\b|reserve\s*feed|chainlink/i.test(q)) return null;
  let roundHex;
  try { roundHex = BigInt(round).toString(16).padStart(64, '0'); } catch { return null; }
  const [dec, desc, data] = await Promise.all([
    ethCall(feed, '0x313ce567'),
    ethCall(feed, '0x7284e416'),
    ethCall(feed, '0x9a6fc8f5' + roundHex)
  ]);
  const asOf = new Date().toISOString();
  if (!data) return null;
  if (data.error || !data.result || data.result.length < 2 + 64 * 5) {
    const msg = `Round ${round} of feed ${feed} could not be read: ${data.error || 'empty response'}. No answer value is reported.`;
    return { ok: true, found: false, intent: 'ASSET_RESERVE_ATTESTATION_GENERAL', verdict: 'Round not found', confidence: 0.6, summary: msg, explanation: msg, reason: msg, answer: msg, as_of: asOf };
  }
  const decimals = dec?.result ? Number(toBig(word(dec.result, 0))) : 8;
  const description = desc?.result ? decodeString(desc.result) : '';
  const rid = toBig(word(data.result, 0));
  const answer = toBig(word(data.result, 1), true);
  const startedAt = Number(toBig(word(data.result, 2)));
  const updatedAt = Number(toBig(word(data.result, 3)));
  const scaled = Number(answer) / 10 ** decimals;
  const when = updatedAt ? new Date(updatedAt * 1000).toISOString() : 'unknown time';
  const phase = Number(rid >> 64n);
  const agg = Number(rid & ((1n << 64n) - 1n));
  const fmt = scaled.toLocaleString('en-US', { maximumFractionDigits: Math.min(decimals, 8) });
  const msg = `Round ${round} (phase ${phase}, aggregator round ${agg}) of the ${description || 'Chainlink Proof of Reserve'} feed ${feed} answered ${answer.toString()} raw (${decimals} decimals), which is ${fmt} in feed units. It was updated at ${when}. Source: on-chain getRoundData(${round}) via Ethereum mainnet RPC, read ${asOf}.`;
  return {
    ok: true, found: true, intent: 'ASSET_RESERVE_ATTESTATION_GENERAL', verdict: `Answer ${fmt}`, feed, round_id: round, answer_raw: answer.toString(),
    decimals, answer_scaled: scaled, description, updated_at: when, started_at: startedAt ? new Date(startedAt * 1000).toISOString() : null,
    confidence: 0.96, summary: msg, explanation: msg, reason: msg, source: 'Chainlink feed getRoundData via Ethereum RPC', answer: msg, as_of: asOf
  };
}
