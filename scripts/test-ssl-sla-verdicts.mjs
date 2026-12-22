#!/usr/bin/env node
/**
 * Regression checks for the two verdict defects:
 *   - ssl-verify returned the constant verdict "ok" for a valid and an expired
 *     certificate alike, because sendJson derives verdict from status and the route
 *     sets status "ok" whenever the inspection ran;
 *   - sla-compliance only bound an observed duration after the word "actual".
 *
 * The classifier is unit tested directly. The live TLS checks need egress: if the
 * network is unreachable they report SKIP rather than passing or failing, because a
 * blocked port 443 says nothing about the classifier.
 */
import { classifySslCertificate, verifySslCertificate } from '../src/intelligence/expansion-intents.mjs';
import { checkSlaCompliance } from '../src/intelligence/catalog-expansion-intents.mjs';

const results = [];
const ok = (cond, label, detail = '') => results.push({ ok: Boolean(cond), label, detail });
const skip = (label, detail = '') => results.push({ ok: true, skipped: true, label, detail });

const ALLOWED = new Set(['VALID', 'INVALID', 'EXPIRED', 'SELF_SIGNED', 'ERROR']);

// --- classifier: every state, decided without a network call ---------------
{
  const now = Date.parse('2026-06-01T00:00:00Z');
  const cases = [
    [{ certificateValid: true, authError: null, validTo: '2027-01-01T00:00:00Z', now }, 'VALID', 'a trusted certificate in window is VALID'],
    [{ certificateValid: false, authError: 'CERT_HAS_EXPIRED', validTo: '2026-01-01T00:00:00Z', now }, 'EXPIRED', 'CERT_HAS_EXPIRED is EXPIRED'],
    [{ certificateValid: false, authError: null, validTo: '2026-01-01T00:00:00Z', now }, 'EXPIRED', 'a past valid_to is EXPIRED even without an error string'],
    [{ certificateValid: false, authError: 'DEPTH_ZERO_SELF_SIGNED_CERT', validTo: '2027-01-01T00:00:00Z', now }, 'SELF_SIGNED', 'a depth-zero self-signed certificate is SELF_SIGNED'],
    [{ certificateValid: false, authError: 'SELF_SIGNED_CERT', validTo: '2027-01-01T00:00:00Z', now }, 'SELF_SIGNED', 'SELF_SIGNED_CERT is SELF_SIGNED'],
    [{ certificateValid: false, authError: 'SELF_SIGNED_CERT_IN_CHAIN', validTo: '2027-01-01T00:00:00Z', now }, 'INVALID', 'an untrusted root in the chain is INVALID, not SELF_SIGNED'],
    [{ certificateValid: false, authError: 'ERR_TLS_CERT_ALTNAME_INVALID', validTo: '2027-01-01T00:00:00Z', now }, 'INVALID', 'a hostname mismatch is INVALID'],
    [{ certificateValid: false, authError: 'CERT_NOT_YET_VALID', validTo: '2027-01-01T00:00:00Z', now }, 'INVALID', 'a not-yet-valid certificate is INVALID, not EXPIRED'],
  ];
  for (const [input, want, label] of cases) {
    const got = classifySslCertificate(input);
    ok(got === want, label, got);
    ok(ALLOWED.has(got), `classifier output is an allowed state: ${want}`, got);
  }
  // The old bug in one line: a completed inspection is not a valid certificate.
  ok(classifySslCertificate({ certificateValid: false, authError: 'CERT_HAS_EXPIRED' }) !== 'ok',
    'the classifier never returns the old constant "ok"');
}

// --- SLA: narrative phrasing binds the observed value ---------------------
const SLA = [
  ['A support ticket promised a 4 hour response; the actual response took 6 hours.', 'BREACH'],
  ['The vendor promised a 2 hour response; the first reply came after 5 hours.', 'BREACH'],
  ['A 99.9% uptime promise was met with 99.5% actual uptime over the month.', 'BREACH'],
  ['The SLA promised delivery within 48 hours; delivery took 72 hours.', 'BREACH'],
  ['The contract promised 99.9% uptime; actual uptime was 99.95%.', 'COMPLIANT'],
  ['A 4 hour response promise was met with a 3 hour response.', 'COMPLIANT'],
  ['The SLA promised a 24 hour fix; the fix landed in 18 hours.', 'COMPLIANT'],
  ['A 30 minute resolution target was met in 25 minutes.', 'COMPLIANT'],
  ['The vendor promised a 90 minute response and replied in 2 hours.', 'BREACH'],
  ['A 2 hour response promise was answered in 45 minutes.', 'COMPLIANT'],
];
for (const [question, want] of SLA) {
  const r = await checkSlaCompliance({ question });
  ok(r.verdict === want, `SLA ${want}: ${question.slice(0, 58)}`, r.verdict);
}

// Abstaining is correct when one side of the comparison is missing. Guessing here
// would be worse than the defect being fixed.
{
  const targetOnly = await checkSlaCompliance({ question: 'The SLA promised a 2 hour response.' });
  ok(targetOnly.verdict === 'insufficient_evidence', 'a promise with no observed value abstains', targetOnly.verdict);
  const observedOnly = await checkSlaCompliance({ question: 'The response took 5 hours.' });
  ok(observedOnly.verdict === 'insufficient_evidence', 'an observed value with no promise abstains', observedOnly.verdict);
}

// --- live TLS: the states as real certificates produce them ---------------
const LIVE = [
  ['google.com', 'VALID'],
  ['expired.badssl.com', 'EXPIRED'],
  ['self-signed.badssl.com', 'SELF_SIGNED'],
  ['wrong.host.badssl.com', 'INVALID'],
  ['no-such-host.invalid', 'ERROR'],
];

// A single TLS timeout on a public test host is weather, not a regression. Retry a transient
// failure a bounded number of times before it can turn the build red; a wrong verdict is
// returned immediately, because that is what these checks exist to catch.
const TRANSIENT_ERROR = /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET|EPIPE|EHOSTUNREACH|ENETUNREACH|socket hang up|timed out|TLS connection|handshake/i;
const RETRY_ATTEMPTS = 3;
const RETRY_DELAY_MS = 750;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function probeWithRetry(host, probe = verifySslCertificate, attempts = RETRY_ATTEMPTS, delayMs = RETRY_DELAY_MS) {
  let last = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    last = await probe({ host });
    const transient = last.verdict === 'ERROR' && TRANSIENT_ERROR.test(String(last.error || last.summary || ''));
    if (!transient) return { result: last, attempts: attempt, transient: false };
    if (attempt < attempts) await sleep(delayMs * attempt);
  }
  return { result: last, attempts, transient: true };
}

{
  // The wrapper's own behaviour, exercised without a network: a probe that times out twice
  // must be retried, and a decisive verdict must not be retried at all.
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    return calls < 3
      ? { verdict: 'ERROR', error: 'ETIMEDOUT' }
      : { verdict: 'VALID', certificate_valid: true };
  };
  const retried = await probeWithRetry('flaky.example', flaky, 3, 1);
  ok(retried.result.verdict === 'VALID' && calls === 3, 'a transient TLS timeout is retried until it answers', `${calls} attempts`);
  let decisiveCalls = 0;
  const decisive = async () => { decisiveCalls += 1; return { verdict: 'EXPIRED' }; };
  const notRetried = await probeWithRetry('decisive.example', decisive, 3, 1);
  ok(notRetried.result.verdict === 'EXPIRED' && decisiveCalls === 1, 'a wrong verdict is reported at once, not retried', `${decisiveCalls} attempts`);
  let exhaustedCalls = 0;
  const dead = async () => { exhaustedCalls += 1; return { verdict: 'ERROR', error: 'ECONNRESET' }; };
  const exhausted = await probeWithRetry('dead.example', dead, 3, 1);
  ok(exhausted.transient === true && exhaustedCalls === 3, 'retries are bounded when the host stays unreachable', `${exhaustedCalls} attempts`);
}

let networkBlocked = null;
for (const [host, want] of LIVE) {
  if (networkBlocked) { skip(`live ${host} is ${want}`, networkBlocked); continue; }
  const probed = await probeWithRetry(host);
  const r = probed.result;
  if (probed.transient && want !== 'ERROR') {
    // Port 443 unreachable from here after every retry; say so once and stop calling out.
    networkBlocked = `egress to ${host}:443 unavailable after ${probed.attempts} attempts (${String(r.error || '').slice(0, 40)})`;
    skip(`live ${host} is ${want}`, networkBlocked);
    continue;
  }
  if (probed.attempts > 1) console.log(`NOTE  live ${host} answered on attempt ${probed.attempts}`);
  ok(r.verdict === want, `live ${host} is ${want}`, r.verdict);
  ok(ALLOWED.has(r.verdict), `live ${host} verdict is an allowed state`, r.verdict);
  // Callers that read the older fields must keep working.
  ok(typeof r.certificate_valid === 'boolean', `live ${host} still reports certificate_valid`, String(r.certificate_valid));
  ok(r.verdict === 'VALID' ? r.certificate_valid === true : r.certificate_valid === false,
    `live ${host} certificate_valid agrees with verdict`, `${r.verdict}/${r.certificate_valid}`);
}

let failed = 0;
let skipped = 0;
for (const r of results) {
  if (r.skipped) { skipped += 1; console.log(`SKIP  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`); }
  else if (r.ok) console.log(`PASS  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  else {
    failed += 1;
    console.log(`FAIL  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`);
  }
}
const ran = results.length - skipped;
console.log(`\n${ran - failed}/${ran} SSL and SLA regression checks passed${skipped ? `, ${skipped} skipped (no egress)` : ''}`);
process.exit(failed ? 1 : 0);
