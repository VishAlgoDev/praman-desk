// Scenario-based risk rules for TRANSACTION_RISK_GENERAL questions that describe a
// transaction in words. Returns null when the text holds a real 0x tx hash (the on-chain
// path handles those) or when no scenario cue matches (the caller falls back to the
// existing behavior).

const TX_HASH = /0x[a-fA-F0-9]{64}/;
const BASE_SCORE = 0.05;
const COMBO_FLOOR = 0.9;

// Each rule adds `weight` to the score when `test` matches. Negative weights are mitigating.
// `why` and `next` are written so the top-weighted matched rule can serve as the summary.
const RULES = [
  {
    signal: 'ADDRESS_POISONING_LOOKALIKE',
    weight: 0.6,
    test: (t) => /address[- ]poison|poisoned address|lookalike|look-alike|similar[- ]looking address|\bfirst\s*4\b[^.]{0,80}\blast\s*4\b|middle\s+\d+\s+(?:hex\s+)?characters\s+differ|copied from (?:a |the )?(?:recent )?(?:wallet )?(?:transaction )?history/i.test(t),
    why: 'The destination only resembles the real vendor at its first and last characters, which is the signature of an address-poisoning attack.',
    next: 'Do not copy the address from history; confirm the full address with the vendor out of band before sending.'
  },
  {
    signal: 'DUST_TRANSFERFROM_HISTORY',
    weight: 0.2,
    test: (t) => /\b0[- ]?(?:usdc|usdt|eth|token|dai)?[- ]?transferfrom\b|\bdust\b/i.test(t),
    why: 'The same address previously sent a zero-value or dust transferFrom, a common way to plant a lookalike address in wallet history.',
    next: 'Treat that address as untrusted and verify the recipient before sending.'
  },
  {
    signal: 'UNLIMITED_APPROVAL',
    weight: 0.7,
    test: (t) => /type\(uint256\)\.max|uint256\.max|\bunlimited\b|\binfinite (?:approval|allowance)\b|2\^256\s*-\s*1|2\^256-1|\bf{64}\b/i.test(t),
    why: 'The approval grants unlimited spending power, so the spender can move the whole token balance at any time.',
    next: 'Approve only the exact amount needed, or revoke the allowance after the action.'
  },
  {
    signal: 'EXACT_AMOUNT_APPROVAL',
    weight: -0.25,
    test: (t) => /exact[- ]amount|exact allowance|bounded (?:approval|allowance|amount)|matches the intended/i.test(t),
    why: 'The approval is capped at the exact intended amount, so the spender cannot move more than the transaction needs.',
    next: 'Confirm the amount matches the intended payment before signing.'
  },
  {
    signal: 'APPROVAL_OR_PERMIT_CALL',
    weight: 0.3,
    test: (t) => /\bapprov(?:e|al)\b|setapprovalforall|\bpermit\b|permit2|allowance/i.test(t),
    why: 'An ERC-20 approval or permit lets the named spender move tokens from this wallet up to the approved amount.',
    next: 'Confirm the spender address matches the official contract and approve only the exact amount.'
  },
  {
    signal: 'VERIFIED_SPENDER',
    weight: -0.15,
    test: (t) => /\bverified\b[^.]{0,40}(?:router|contract|spender)|\bimmutable\b/i.test(t),
    why: 'The spender is a verified, immutable contract, which lowers the chance of hidden approval logic.',
    next: 'Confirm the contract address against the protocol\'s official listing.'
  },
  {
    signal: 'APPROVAL_TO_UNVERIFIED_OR_EOA_SPENDER',
    weight: 0.5,
    test: (t) => /(?:spender|operator|recipient|counterparty)[^.]{0,40}(?:\beoa\b|externally owned|unverified|unknown|personal wallet)|(?:unverified|unknown|eoa)[^.]{0,30}(?:spender|operator)/i.test(t),
    why: 'The spender is an unverified contract or a plain externally owned account, which can take the approved tokens with no audit trail.',
    next: 'Do not approve; use a verified spender contract or send the funds directly.'
  },
  {
    signal: 'UNVERIFIED_CONTRACT',
    weight: 0.4,
    test: (t) => /\bunverified\b|not (?:source[- ]verified|verified)|source code (?:is )?not (?:verified|published)/i.test(t),
    why: 'The contract code is not verified, so its behavior cannot be checked against published source.',
    next: 'Do not sign or send until the source is verified and the contract has an independent audit.'
  },
  {
    signal: 'FLASH_LOAN',
    weight: 0.35,
    test: (t) => /flash[- ]?loan/i.test(t),
    why: 'A flash loan lets one transaction borrow large sums without collateral, which attackers use to manipulate prices or state.',
    next: 'Simulate the full transaction and require audited contracts before it runs.'
  },
  {
    signal: 'REENTRANCY_CALLBACK',
    weight: 0.35,
    test: (t) => /re-?entran|callback/i.test(t),
    why: 'A callback that can re-enter the contract before its state is updated is the core mechanism of reentrancy exploits.',
    next: 'Block until the contract shows a reentrancy guard and an audit.'
  },
  {
    signal: 'CALLBACK_BEFORE_REPAYMENT',
    weight: 0.25,
    test: (t) => /before (?:the )?(?:loan )?repay|repayment check/i.test(t),
    why: 'Running external logic before the repayment check lets a caller keep borrowed funds that were never returned.',
    next: 'Block until the repayment check is enforced before any external call.'
  },
  {
    signal: 'FLASH_LOAN_REENTRANCY_COMBO',
    weight: 0.5,
    test: (t) => /flash[- ]?loan/i.test(t) && /re-?entran|callback/i.test(t),
    why: 'A flash loan combined with a reentrant callback before repayment matches the pattern of known lending-protocol exploits.',
    next: 'Block the transaction and do not sign until the contract is verified and audited.'
  },
  {
    signal: 'DRAINER_CLAIM_LURE',
    weight: 0.5,
    test: (t) => /claim\s+(?:your\s+|a\s+|free\s+)?(?:airdrop|reward|nft)|free\s+(?:airdrop|mint|claim)|verify your wallet|connect (?:your )?wallet to claim/i.test(t),
    why: 'Airdrop and claim lures are a common way to trick users into approving a drainer contract.',
    next: 'Do not connect or sign; open the project\'s official site yourself.'
  },
  {
    signal: 'SIGNATURE_REQUEST',
    weight: 0.2,
    test: (t) => /permit2|seaport|typed data|signature request|sign (?:this )?message/i.test(t),
    why: 'A signature request can grant token spending or listing rights without an on-chain transaction the user can easily read.',
    next: 'Read the signed fields and spender before signing.'
  },
  {
    signal: 'UNKNOWN_SITE_ORIGIN',
    weight: 0.3,
    test: (t) => /(?:unknown|unverified|random|suspicious) (?:site|dapp|website|link)/i.test(t),
    why: 'The request comes from an unknown site, which is where drainer signature prompts usually appear.',
    next: 'Close the page and sign only from a wallet connection you started on the official site.'
  },
  {
    signal: 'MIXER_INTERACTION',
    weight: 0.85,
    test: (t) => /tornado\s*cash|\bmixer\b|coin\s*join|sanctioned (?:address|mixer|counterparty)/i.test(t),
    why: 'Interaction with a mixing service such as Tornado Cash is a sanctions and money-laundering red flag.',
    next: 'Block the transaction and escalate to compliance before any funds move.'
  },
  {
    signal: 'BRIDGE_UNKNOWN_CHAIN',
    weight: 0.4,
    test: (t) => /bridge[^.]{0,60}(?:unknown|unsupported|unverified|unfamiliar) chain|(?:unknown|unsupported|unverified) chain[^.]{0,40}bridge/i.test(t),
    why: 'Bridging to an unknown or unsupported chain can strand funds or route them to a contract nobody has checked.',
    next: 'Confirm the destination chain and bridge contract against official docs before bridging.'
  },
  {
    signal: 'BRIDGE_TRANSFER',
    weight: 0.1,
    test: (t) => /\bbridg(?:e|es|ing)\b/i.test(t),
    why: 'Cross-chain bridging adds bridge-contract risk on top of the transfer itself.',
    next: 'Use the bridge\'s official app and check the destination address.'
  },
  {
    signal: 'BENIGN_METADATA_UPDATE',
    weight: -0.02,
    test: (t) => /\b(?:ens|text record|avatar|profile|reverse record|resolver|display name)\b/i.test(t),
    why: 'This updates display metadata such as an ENS text record, so no tokens move and no spending approval is granted.',
    next: 'Proceed, and confirm the update was sent from the expected wallet.'
  },
  {
    signal: 'KNOWN_PROTOCOL_DEPOSIT',
    weight: -0.02,
    test: (t) => /\b(?:deposit|supply|stake)\w*\b[^.]{0,60}\b(?:aave|compound|morpho|lido|uniswap|gauntlet|yearn)\b|\b(?:aave|compound|morpho|lido|uniswap|gauntlet|yearn)\b[^.]{0,60}\b(?:deposit|supply|stake)/i.test(t),
    why: 'A deposit into a well-known lending or vault protocol carries mainly smart-contract risk, not counterparty risk.',
    next: 'Check the vault address against the protocol\'s official listing and size the deposit to what you can afford to lose.'
  },
  {
    signal: 'WHITELISTED_COUNTERPARTY_TRANSFER',
    weight: -0.03,
    test: (t) => /\b(?:whitelist(?:ed)?|allowlist(?:ed)?|known counterparty|known vendor)\b[^.]{0,60}\b(?:transfer|send|pay)|\b(?:transfer|send|pay)\w*\b[^.]{0,80}\b(?:whitelist(?:ed)?|allowlist(?:ed)?|known counterparty|known vendor)\b/i.test(t),
    why: 'The transfer goes to a whitelisted counterparty that was already vetted.',
    next: 'Confirm the address matches the whitelist entry before sending.'
  }
];

const round2 = (n) => Math.round(n * 100) / 100;

function riskLevelFor(score) {
  if (score >= 0.9) return 'CRITICAL';
  if (score >= 0.55) return 'HIGH';
  if (score >= 0.25) return 'MEDIUM';
  return 'LOW';
}

const ACTION_FOR = { CRITICAL: 'BLOCK', HIGH: 'BLOCK', MEDIUM: 'REVIEW', LOW: 'ALLOW' };

export function assessTransactionScenario(text) {
  const t = String(text || '').trim();
  if (!t || TX_HASH.test(t)) return null;

  const matched = RULES.filter((r) => r.test(t));
  if (matched.length === 0) return null;

  let score = BASE_SCORE + matched.reduce((sum, r) => sum + r.weight, 0);
  if (matched.some((r) => r.signal === 'FLASH_LOAN_REENTRANCY_COMBO')) {
    score = Math.max(score, COMBO_FLOOR);
  }
  const riskScore = Math.min(0.99, Math.max(0.02, round2(score)));
  const riskLevel = riskLevelFor(riskScore);

  // The rule with the largest absolute weight explains the result.
  const top = matched.reduce((a, b) => (Math.abs(b.weight) > Math.abs(a.weight) ? b : a));
  const summary = `${top.why} ${top.next}`;

  return {
    ok: true,
    intent: 'TRANSACTION_RISK_GENERAL',
    verdict: riskLevel,
    risk_level: riskLevel,
    risk_score: riskScore,
    action: ACTION_FOR[riskLevel],
    signals: matched.map((r) => r.signal),
    summary,
    answer: summary,
    explanation: summary,
    confidence: 0.85,
    as_of: new Date().toISOString()
  };
}
