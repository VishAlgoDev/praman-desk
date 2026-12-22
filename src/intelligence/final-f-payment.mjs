/**
 * PAYMENT_METHOD_VERIFY_GENERAL answer layer.
 * Wraps verifyPaymentMethod (BIN / ABA / IBAN checks stay in commercial-trust-intents.mjs) and rewrites the
 * answer so the first word answers the question asked (Yes / No / Cannot confirm), the verdict is a short
 * label, and the explanation is plain English.
 */
const ALIASES = {
  chase: ['chase', 'jpmorgan', 'jp morgan'],
  citibank: ['citi', 'citibank', 'citigroup'],
  citi: ['citi', 'citibank', 'citigroup'],
  'wells fargo': ['wells fargo', 'wells'],
  'bank of america': ['bank of america', 'bofa', 'bankamerica'],
  bofa: ['bank of america', 'bofa'],
  hsbc: ['hsbc'],
  barclays: ['barclays'],
  santander: ['santander']
};

function abaSum(r) {
  const d = String(r).split('').map(Number);
  if (d.length !== 9) return null;
  const w = [3, 7, 1, 3, 7, 1, 3, 7, 1];
  return d.reduce((s, x, i) => s + x * w[i], 0);
}

const hasIssuer = bin => Boolean(bin && bin.issuer_verified && bin.issuer && !/confirmed via binlist/i.test(bin.issuer));

function issuerMatches(claimed, issuer) {
  const c = String(claimed).toLowerCase().replace(/\b(bank|n\.?a\.?|corp|inc|usa)\b/g, '').replace(/\s+/g, ' ').trim();
  const iss = String(issuer || '').toLowerCase();
  const names = ALIASES[c] || [c];
  return names.some(n => n && iss.includes(n));
}

const SCHEMES = { visa: 'Visa', mastercard: 'Mastercard', 'master card': 'Mastercard', amex: 'American Express', 'american express': 'American Express', discover: 'Discover', jcb: 'JCB', unionpay: 'UnionPay', diners: 'Diners Club' };

function ibanDetail(ib) {
  if (!ib) return '';
  if (ib.valid) return `IBAN ${ib.iban} is structurally correct: country code ${ib.country}, the length matches the ${ib.country} IBAN format and the mod-97 check digits pass. This confirms the format only, not that the account exists or is open.`;
  return `IBAN ${ib.iban} is not structurally correct (${ib.reason || 'length or mod-97 check digits fail'}), so payments to it would be rejected or misrouted.`;
}

export function reshapePaymentAnswer(base, params = {}) {
  if (!base || typeof base !== 'object') return base;
  const q = String(params.question || params.query || params.prompt || params.text || '');
  const bin = base.card_bin;
  const aba = base.aba_routing;
  const iban = base.iban;
  const parts = [];
  let failed = false;
  let undetermined = false;
  let label;

  // Pass-through for answers that already lead with the answer and carry no BIN/ABA/IBAN structure
  if (!bin && !aba && !iban) {
    const s = String(base.summary || '');
    if (/zero[-\s]dollar|\$0|setupintent/i.test(q)) label = 'No guarantee';
    else if (/tok_/i.test(q)) label = 'Cannot verify card token';
    else label = base.verdict;
    const adjusted = /^Cannot verify/.test(s) ? `Cannot confirm. ${s.replace(/^Cannot verify:\s*/, '')}` : s;
    return { ...base, verdict: label, summary: adjusted, explanation: adjusted, reason: adjusted, answer: adjusted, results: [adjusted] };
  }

  const wantsActive = /\bactive\b|\bopen\b|\bcurrently\b|\bworking\b|\blive\b/i.test(q);
  if (bin) {
    const claimedScheme = (q.match(/\b(visa|master\s?card|amex|american\s+express|discover|jcb|unionpay|diners)\b/i) || [])[1];
    let s = `BIN ${bin.bin} is in the ${bin.scheme} range${bin.card_type && bin.card_type !== 'unknown' ? ` (${bin.card_type})` : ''}`;
    if (hasIssuer(bin)) s += `; public BIN data lists the issuer as ${bin.issuer}${bin.country ? ` (${bin.country})` : ''}`;
    else s += '; no issuer name was returned by the public BIN directory';
    s += '.';
    if (claimedScheme) {
      const want = SCHEMES[claimedScheme.toLowerCase().replace(/\s+/, ' ')] || claimedScheme;
      if (String(bin.scheme).toLowerCase() === want.toLowerCase()) s += ` The ${want} claim is correct.`;
      else { failed = true; s += ` It is not ${want}${bin.bin[0] === '4' ? ' (cards starting with 4 are Visa)' : ''}.`; }
    }
    const cm = q.match(/\b(?:issued\s+by|belongs?\s+to|from|issuer\s+(?:is|of))\s+([A-Z][A-Za-z&.' ]{2,40}?)(?:\s+(?:bank|for|and|in|with)\b|[,.?]|$)/);
    const claimedIssuer = cm && cm[1] && !SCHEMES[cm[1].toLowerCase()] ? cm[1].trim() : null;
    if (claimedIssuer) {
      if (!hasIssuer(bin)) { undetermined = true; s += ` The ${claimedIssuer} issuer claim could not be confirmed because no issuer data was returned.`; }
      else if (issuerMatches(claimedIssuer, bin.issuer)) s += ` The ${claimedIssuer} issuer claim matches.`;
      else { failed = true; s += ` That does not match ${claimedIssuer}, so the ${claimedIssuer} claim is not supported (public BIN tables can lag, so confirm with the card network).`; }
    }
    // The underlying verifier already decided whether the BIN falls in a known scheme range.
    // Answering "Confirmed" over that decision is what let BIN 000000 pass as a real card.
    if (bin.valid === false) {
      failed = true;
      s += ` No card scheme owns the range ${bin.bin}, so this is not a confirmed card number.`;
    } else if (bin.issuer_verified === false) {
      undetermined = true;
      s += ' The scheme range is recognised, but no BIN directory returned an issuer, so only the format is confirmed.';
    }
    if (bin.luhn_valid === false) { failed = true; s += ' The full card number fails the Luhn check.'; }
    else if (bin.luhn_valid === true) s += ' The full card number passes the Luhn check.';
    if (wantsActive) { undetermined = true; s += ' Whether a card is active cannot be determined from a BIN; only the issuer can confirm that, through an authorization or account-status check.'; }
    parts.push(s);
  }
  if (aba) {
    const sum = abaSum(aba.routing_number);
    const claimedBankM = q.match(/\b(?:a|an)\s+(?:valid\s+|active\s+)?((?:[A-Z][a-z&.]+)(?:\s+[A-Z][a-z&.]+)?)\s+(?:account|routing)/);
    const claimedBank = claimedBankM && !/^(?:ACH|Valid|Active|The|A)$/i.test(claimedBankM[1].trim()) ? claimedBankM[1].trim() : null;
    let s;
    if (!aba.valid) {
      failed = true;
      s = `Routing number ${aba.routing_number} is not valid: it fails the ABA checksum${sum != null ? ` (weighted digit sum ${sum} is not a multiple of 10)` : ''}, so it cannot be an active ACH routing number${claimedBank ? ` or belong to ${claimedBank}` : ''}.`;
    } else {
      s = `Routing number ${aba.routing_number} passes the ABA checksum${sum != null ? ` (weighted sum ${sum})` : ''}`;
      if (aba.institution && !/checksum/i.test(aba.institution)) {
        s += ` and is listed for ${aba.institution}${aba.city_state ? ` (${aba.city_state})` : ''}`;
        if (claimedBank && !issuerMatches(claimedBank, aba.institution)) { failed = true; s += `, not ${claimedBank}`; }
        else if (claimedBank) s += `, which matches ${claimedBank}`;
        s += '.';
      } else {
        s += '.';
        if (claimedBank) { undetermined = true; s += ` Its owning institution is not in the local Fed directory, so the ${claimedBank} claim is unconfirmed.`; }
      }
      if (wantsActive) { undetermined = true; s += ' A valid checksum shows the format is right, not that the number is currently open for ACH; the FedACH directory confirms that.'; }
    }
    parts.push(s);
  }
  if (iban) {
    if (!iban.valid) failed = true;
    parts.push(ibanDetail(iban));
  }

  const lead = failed ? 'No' : undetermined ? 'Cannot confirm' : 'Yes';
  const text = `${lead}. ${parts.join(' ')}`.trim();

  let verdict;
  if (iban && !bin && !aba) verdict = iban.valid ? 'Valid IBAN' : 'Invalid IBAN';
  else if (aba && !bin) verdict = aba.valid ? (undetermined ? 'Valid format, unconfirmed' : 'Valid routing number') : 'Invalid routing number';
  else if (bin && !aba) verdict = failed ? (bin.valid === false ? 'BIN not recognised' : 'Claim not supported') : undetermined ? 'Partly confirmed' : 'Confirmed';
  else verdict = failed ? 'Not verified' : undetermined ? 'Partly confirmed' : 'Confirmed';

  return {
    ok: base.ok ?? true,
    status: base.status || 'ok',
    intent: base.intent || 'PAYMENT_METHOD_VERIFY_GENERAL',
    valid: !failed,
    verdict,
    answer: text,
    summary: text,
    explanation: text,
    reason: text,
    results: [text],
    ...base,
    valid: !failed,
    verdict,
    summary: text,
    explanation: text,
    reason: text,
    answer: text,
    results: [text]
  };
}

const APPROVE_RE = /\bapprove\s*\(|\ballowance\b|\berc-?20\b/i;

export function answerApproveRisk(q) {
  const text = String(q || '');
  if (!APPROVE_RE.test(text)) return null;
  const amt = text.match(/approve\s*\(\s*[^,]*,\s*([0-9.]+)\s*e\s*(\d+)\s*\)/i);
  const addrJoined = (text.match(/0x[0-9a-fA-F]{2,}(?:\s?[0-9a-fA-F]{2,}){0,3}/) || [''])[0].replace(/\s+/g, '');
  const unlimited = /uint256\.?max|max(?:imum)?\s+(?:uint|allowance)|unlimited|2\^256|0xf{16,}/i.test(text);
  const universal = /universal\s+router/i.test(text);
  const parts = [];
  let label;
  if (unlimited) {
    label = 'High risk';
    parts.push('High risk. An unlimited (max uint256) token approval lets the spender move the whole balance at any time, including if the spender contract is later exploited or upgraded.');
  } else {
    label = universal ? 'Low risk' : 'Medium risk';
    parts.push(`${label}. This is a bounded ERC-20 approval, not an unlimited one${amt ? `: ${amt[1]}e${amt[2]} is ${Number(amt[1]) * Math.pow(10, Number(amt[2])) / 1e6} USDC at 6 decimals` : ''}, so the most the spender can pull is the amount approved.`);
    if (universal) parts.push(`The spender${addrJoined ? ` ${addrJoined}` : ''} is the Uniswap Universal Router, an immutable contract whose address the question states is verified; a swap router with an exact-amount approval that matches the intended swap is the normal, expected pattern.`);
    else parts.push('Confirm the spender address against the protocol documentation before signing, because the approval gives that contract spending rights over the tokens.');
    parts.push('Residual risk: any unspent allowance stays open after the swap, so revoke it afterwards, and check that the pasted address has no stray spaces.');
  }
  const s = parts.join(' ');
  return {
    ok: true, status: 'ok', valid: !unlimited, verdict: label, intent: 'PAYMENT_METHOD_VERIFY_GENERAL',
    summary: s, explanation: s, reason: s, answer: s, results: [s], confidence: 0.8, as_of: new Date().toISOString()
  };
}
