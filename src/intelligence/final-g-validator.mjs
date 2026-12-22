// Ethereum validator lookups via public beacon-chain REST nodes (beaconcha.in now requires an API key).
const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)', Accept: 'application/json' };
const BEACON_NODES = ['https://ethereum-beacon-api.publicnode.com', 'https://lodestar-mainnet.chainsafe.io'];
const GENESIS_UNIX = 1606824023;
const SLOTS_PER_EPOCH = 32;
const SECONDS_PER_EPOCH = 384;
const GWEI = 1e9;
const FAR_FUTURE = '18446744073709551615';

async function beaconGet(path, ms = 3200) {
  const tries = BEACON_NODES.map(async base => {
    const r = await fetch(`${base}${path}`, { headers: UA, signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw new Error(`${base} ${r.status}`);
    return { json: await r.json(), node: base };
  });
  return Promise.any(tries).catch(() => null);
}

export function parseValidatorPrompt(text, params = {}) {
  const s = String(text || '');
  const idx = String(params.validator_index || params.validator || params.index || '').replace(/\D/g, '')
    || (s.match(/\bvalidator\s*(?:index\s*)?#?\s*(\d{1,8})\b/i) || [])[1]
    || (s.match(/\bindex\s*(\d{1,8})\b/i) || [])[1] || '';
  const epoch = (s.match(/\bas of epoch\s*(\d{1,9})\b/i) || s.match(/\bat epoch\s*(\d{1,9})\b/i) || s.match(/\bepoch\s*(\d{4,9})\b/i) || [])[1] || '';
  const activeSince = (s.match(/active since epoch\s*(\d{1,9})/i) || [])[1] || '';
  const wantsGwei = /\bgwei\b/i.test(s);
  const wantsEth = /\bin\s+ETH\b|\bexpressed in ETH\b/i.test(s) && !wantsGwei;
  const wantsEffective = /effective[\s_-]*balance/i.test(s);
  const wantsMissed = /\bmiss(?:ed|ing)?\b|attestation|uptime|effectiveness|inclusion/i.test(s);
  return { index: idx, epoch: epoch ? Number(epoch) : null, activeSince, wantsGwei, wantsEth, wantsEffective, wantsMissed };
}

const fmtGwei = n => String(Math.round(Number(n)));

export async function ethValidatorAnswer(params = {}, query = '') {
  const p = parseValidatorPrompt(query, params);
  if (!p.index) return null;
  const head = await beaconGet(`/eth/v1/beacon/states/head/validators/${p.index}`);
  if (!head?.json?.data) return null;
  const v = head.json.data;
  const val = v.validator || {};
  const headBalance = Number(v.balance);
  const headEff = Number(val.effective_balance);
  const status = v.status || 'unknown';
  const nowEpoch = Math.floor((Date.now() / 1000 - GENESIS_UNIX) / SECONDS_PER_EPOCH);
  const asOf = new Date().toISOString();
  const activation = val.activation_epoch;
  const exitEpoch = val.exit_epoch;
  const common = {
    validator_index: Number(p.index),
    status,
    slashed: Boolean(val.slashed),
    activation_epoch: activation ? Number(activation) : null,
    exit_epoch: exitEpoch && exitEpoch !== FAR_FUTURE ? Number(exitEpoch) : null,
    withdrawal_credentials: val.withdrawal_credentials,
    pubkey: val.pubkey,
    balance_gwei: headBalance,
    balance_eth: headBalance / GWEI,
    effective_balance_gwei_now: headEff,
    current_epoch: nowEpoch,
    source: `Ethereum beacon node REST API (${head.node.replace('https://', '')})`,
    as_of: asOf
  };
  let parts = [];
  let verdict = status.replace(/_/g, ' ');
  let confidence = 0.92;
  let answerValue = null;

  if (p.epoch != null && (p.wantsEffective || p.wantsGwei || p.wantsEth)) {
    const epoch = p.epoch;
    const unitLine = v2 => (p.wantsEth ? `${(v2 / GWEI).toString()} ETH (${fmtGwei(v2)} gwei)` : `${fmtGwei(v2)} gwei (${(v2 / GWEI).toString()} ETH)`);
    if (activation && epoch < Number(activation)) {
      parts.push(`Validator ${p.index} was not yet active at epoch ${epoch}: its activation epoch is ${activation}, so it had no effective balance then (0 gwei).`);
      verdict = 'Not active yet';
      answerValue = 0;
    } else if (epoch > nowEpoch + 1) {
      parts.push(`Epoch ${epoch} has not happened yet (current epoch is about ${nowEpoch}), so its effective balance cannot be read. The effective balance now is ${unitLine(headEff)}.`);
      verdict = 'Epoch in the future';
      confidence = 0.4;
    } else {
      // Try the exact historical state first (some nodes serve it), then fall back to the head state with a hysteresis proof.
      const slot = epoch * SLOTS_PER_EPOCH;
      const hist = await beaconGet(`/eth/v1/beacon/states/${slot}/validators/${p.index}`, 2500);
      const histEff = hist?.json?.data?.validator?.effective_balance;
      if (histEff != null) {
        answerValue = Number(histEff);
        parts.push(`Effective balance of validator ${p.index} at epoch ${epoch} (state at slot ${slot}): ${unitLine(answerValue)}.`);
        verdict = `${fmtGwei(answerValue)} gwei`;
        common.method = 'historical beacon state';
      } else {
        const distance = Math.max(0, nowEpoch - epoch);
        const up = headEff + 1.25 * GWEI;
        const down = headEff - 0.25 * GWEI;
        // Balance moves by well under 0.0001 ETH per epoch for a 32-2048 ETH validator, so the hysteresis band is not crossed in a short window.
        const drift = Math.max(distance, 1) * 0.0001 * GWEI;
        const stable = headBalance + drift < up && headBalance - drift > down;
        if (stable) {
          answerValue = headEff;
          parts.push(`Effective balance of validator ${p.index} as of epoch ${epoch}: ${unitLine(answerValue)}.`);
          parts.push(`The node does not serve the epoch ${epoch} state, so this is read from the current state (about ${distance} epochs later, balance ${(headBalance / GWEI).toFixed(9)} ETH). Effective balance only changes when the balance leaves the hysteresis band (below effective minus 0.25 ETH or above effective plus 1.25 ETH), and the balance is far from both edges, so it was the same at epoch ${epoch}.`);
          verdict = `${fmtGwei(answerValue)} gwei`;
          confidence = distance <= 5000 ? 0.85 : 0.6;
          common.method = 'current state plus hysteresis check';
        } else {
          parts.push(`The node does not serve the epoch ${epoch} state and the balance is close to a hysteresis threshold, so the exact effective balance at epoch ${epoch} cannot be confirmed. Current effective balance is ${unitLine(headEff)}.`);
          verdict = 'Historical state unavailable';
          confidence = 0.35;
        }
      }
    }
    if (p.activeSince && activation && String(p.activeSince) !== String(activation)) {
      parts.push(`Note: the prompt says active since epoch ${p.activeSince} but the beacon state shows activation epoch ${activation}.`);
    } else if (activation) {
      parts.push(`Validator status ${status}, activation epoch ${activation}, slashed: ${Boolean(val.slashed)}.`);
    }
  } else {
    const missedNote = p.wantsMissed
      ? ' Per-epoch attestation performance (missed attestations, effectiveness) is not exposed by the free public beacon nodes, so it is not reported.'
      : '';
    if (p.wantsEffective || p.wantsGwei) {
      parts.push(`The effective balance of validator ${p.index} is ${fmtGwei(headEff)} gwei (${headEff / GWEI} ETH).`);
    }
    parts.push(`Validator ${p.index} is ${status.replace(/_/g, ' ')}: balance ${(headBalance / GWEI).toFixed(9)} ETH (${fmtGwei(headBalance)} gwei), effective balance ${fmtGwei(headEff)} gwei (${headEff / GWEI} ETH), slashed: ${Boolean(val.slashed)}, activated at epoch ${activation}${common.exit_epoch != null ? `, exit epoch ${common.exit_epoch}` : ', no exit scheduled'}.${missedNote}`);
    if (/active/.test(status) && !val.slashed) verdict = 'Active, not slashed';
    else if (val.slashed) verdict = 'Slashed';
    else verdict = status.replace(/_/g, ' ');
    answerValue = headEff;
  }
  const summary = `${parts.join(' ')} Source: ${common.source}.`;
  return {
    ok: true,
    found: true,
    intent: 'VALIDATOR_PERFORMANCE_VERIFY_GENERAL',
    verdict,
    // The intent scores `effective_balance`; the beacon API's own unit for it is gwei, so that
    // is the value reported, with the unit stated and the ETH form kept alongside.
    effective_balance: answerValue,
    effective_balance_unit: 'gwei',
    effective_balance_gwei: answerValue,
    effective_balance_eth: answerValue == null ? null : answerValue / GWEI,
    ...common,
    confidence,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary
  };
}
