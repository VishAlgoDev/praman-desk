// FRAUD_RISK_GENERAL: keep the existing score, add a non-public sign-up IP signal,
// set verdict to High/Medium/Low risk and explain each signal in plain English.

import { extractIp, answerSpecialIp } from './final-a-ipgeo.mjs';

const KNOWN_CONTRACTS = {
  '0xbebc44782c7db0a1a60cb6fe97d0b483032ff1c7': 'the Curve 3pool (DAI/USDC/USDT) liquidity pool on Ethereum, a long-running, audited Curve Finance contract',
  '0xd533a949740bb3306d119cc777fa900ba034cd52': 'the Curve DAO Token (CRV) contract on Ethereum, the governance token of Curve Finance',
  '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359': 'Circle\'s native USDC token contract on Polygon PoS',
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'Circle\'s USDC token contract on Ethereum',
  '0xdac17f958d2ee523a2206206994597c13d831ec7': 'Tether\'s USDT token contract on Ethereum',
  '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': 'the Wrapped Ether (WETH) contract on Ethereum',
  '0x6b175474e89094c44da98b954eedeac495271d0f': 'the MakerDAO DAI stablecoin contract on Ethereum',
  '0x7a250d5630b4cf539739df2c5dacb4c659f2488d': 'the Uniswap V2 Router 02 contract on Ethereum',
  '0xe592427a0aece92de3edee1f18e0157c05861564': 'the Uniswap V3 SwapRouter contract on Ethereum',
  '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45': 'the Uniswap V3 SwapRouter02 contract on Ethereum',
  '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984': 'the Uniswap (UNI) governance token contract on Ethereum',
  '0x514910771af9ca656af840dff83e8264ecf986ca': 'the Chainlink (LINK) token contract on Ethereum',
  '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599': 'the Wrapped Bitcoin (WBTC) contract on Ethereum'
};

function explainSignal(s, ctx = '') {
  const d = String(s.detail || '');
  switch (s.signal) {
    case 'DISPOSABLE_EMAIL_DOMAIN': return `${/\.[a-z]{2,}$/i.test(d) ? d : (ctx.match(/\b((?:[a-z0-9-]+\.)+[a-z]{2,})\b/i)?.[1] || 'the email domain')} hands out throwaway mailboxes (disposable email domain list), so the identity behind the sign-up is low-trust and easy to discard`;
    case 'HEADLESS_AUTOMATION_FINGERPRINT': return 'the browser fingerprint shows a headless or automated browser, which is typical of bots and scripted account creation rather than a person';
    case 'FINGERPRINT_ENTROPY_ANOMALY': return 'the device fingerprint is unusual or inconsistent, which suggests spoofing or an emulator';
    case 'DATACENTER_OR_PROXY_ASN': return `the IP belongs to a datacenter, hosting or proxy network${d ? ` (${d})` : ''} rather than a residential or mobile ISP, a common way to hide the real origin`;
    case 'HIGH_RISK_NETWORK_ORIGIN': return `the network origin is on a high-risk range${d ? ` (${d})` : ''}`;
    case 'MALICIOUS_PHISHING_DOMAIN': return `${d || 'the domain'} is listed as a phishing or malicious site`;
    case 'SUSPICIOUS_DOMAIN': return `${d || 'the domain'} has suspicious characteristics (new, look-alike or poorly reputed)`;
    case 'OFAC_SDN_MATCH': return `the subject matches the US Treasury OFAC SDN sanctions list${d ? ` (${d})` : ''}`;
    case 'KNOWN_EXFILTRATION_WALLET': return `the address is a known drainer / exfiltration wallet${d ? ` (${d})` : ''}`;
    case 'BEHAVIORAL_OR_DRAINER_ANOMALY': return `the behaviour matches drainer or abuse patterns${d ? ` (${d})` : ''}`;
    case 'NON_PUBLIC_SIGNUP_IP': return d;
    default: return d ? `${String(s.signal || '').toLowerCase().replace(/_/g, ' ')}: ${d}` : String(s.signal || '').toLowerCase().replace(/_/g, ' ');
  }
}

const levelOf = (p) => (p >= 0.80 ? 'CRITICAL' : p >= 0.55 ? 'HIGH' : p >= 0.25 ? 'MEDIUM' : 'LOW');

export function explainFraudRisk(out, params = {}) {
  if (!out || typeof out !== 'object' || out.risk_score === undefined) return out;
  const text = [params.question, params.prompt, params.query, params.subject, params.address, params.wallet].filter(Boolean).join(' ');
  const signals = (Array.isArray(out.signals) ? out.signals : []).filter(s => s && s.signal !== 'NO_HIGH_RISK_INDICATORS');
  let score = Number(out.risk_score) || 0;

  // A sign-up IP from a private / documentation / CGNAT range cannot be a real public client address.
  const ipParam = params.ip || params.ip_address || '';
  const ipHit = ipParam ? extractIp({ ip: ipParam }) : null;
  const special = ipHit ? answerSpecialIp({ ip: ipHit.ip }) : null;
  if (special && !signals.some(s => s.signal === 'NON_PUBLIC_SIGNUP_IP')) {
    const detail = `${ipHit.ip} is ${special.special_purpose} (${special.rfc}), which is not publicly routable, so it cannot be a genuine public sign-up IP; it was spoofed, mis-reported or taken from behind a proxy`;
    signals.push({ signal: 'NON_PUBLIC_SIGNUP_IP', weight: 0.25, detail });
    score = Math.min(0.99, Number((score + 0.25).toFixed(2)));
  }
  const level = levelOf(score);
  const label = level === 'LOW' ? 'Low risk' : level === 'MEDIUM' ? 'Medium risk' : 'High risk';
  const addr = (text.match(/0x[a-fA-F0-9]{40}/) || [])[0];
  const known = addr ? KNOWN_CONTRACTS[addr.toLowerCase()] : null;

  let why;
  if (signals.length) {
    const emailCtx = String(params.email || text).replace(/^.*@/, '');
    why = signals.map(s => explainSignal(s, emailCtx)).join('; ') + '.';
    if (level !== 'LOW') why += ' Together these are common in fraudulent or automated sign-ups.';
  } else if (known) {
    why = `${addr} is ${known}. It is not on the OFAC SDN sanctioned-address list or our known drainer list, and no phishing or abuse flags were found.`;
  } else if (addr) {
    why = `${addr} is not on the OFAC SDN sanctioned-address list or our known drainer list, and no phishing, mixer or abuse flags were found in the checks we ran.`;
  } else {
    why = 'None of the checked signals (disposable email, automated browser, datacenter or proxy IP, phishing domain, sanctions) were triggered.';
  }
  const action = level === 'LOW' ? 'Allow with standard monitoring.' : level === 'MEDIUM' ? 'Send to manual review or add step-up verification.' : 'Block or require strong step-up verification (ID document, phone, card 3-D Secure) before allowing.';
  const summary = `${label} (risk score ${score.toFixed(2)} of 1): ${why} ${action}`;
  return {
    ...out,
    risk_score: score,
    fraud_probability: score,
    risk_score_pct: Math.round(score * 100),
    risk_level: level,
    recommend_action: level === 'LOW' ? 'ALLOW_STANDARD_FLOW' : level === 'MEDIUM' ? 'MANUAL_REVIEW_RECOMMENDED' : 'BLOCK_OR_STEP_UP_VERIFICATION',
    signals: signals.length ? signals : out.signals,
    ...(known ? { known_contract: known } : {}),
    verdict: label,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    results: [summary]
  };
}
