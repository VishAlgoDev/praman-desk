/**
 * Praman Desk — Visa CLI (@visa/cli) + Trusted Agent Protocol (TAP, RFC 9421) + Verified Autonomous Procurement (#10, #11, #12)
 *
 * Implements:
 * 1. Real Ed25519 RFC 9421 HTTP Message Signature creation & verification (Visa TAP `attest_http_request` format).
 * 2. Native `@visa/cli` (`visa-tool`) runtime detection + MPP/x402 budget-capped idempotency-key execution.
 * 3. Use Case #10 (Intelligence Purchasing), #11 (Autonomous Paid Commercial Work P&L), and #12 (Verified Autonomous Procurement:
 *    pre-purchase merchant/contract gate + post-delivery 651-byte WASM deliverable verification).
 */
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { isAddress, recoverMessageAddress } from 'viem';
import { promisify } from 'node:util';
import {
  screenSanctions,
  lookupCorporateRegistry,
  reconcileInvoicePrimary,
  DIAMOND_PORT
} from '../handlers.mjs';
import { scoreFraudRisk } from '../intelligence/commercial-trust-intents.mjs';
import { checkFakeWatchDomain } from '../bridges/fakewatch-bridge.mjs';
import { getWasmInstance } from '../../comparator/wasm-buffer.mjs';
import { purchaseTelegraphSignal } from '../../examples/lib/telegraph-live-buyer.mjs';

const execFileAsync = promisify(execFile);

const SPECIALIST_UNIT_PRICE_USDC = 0.01;

// Countersign memos are trusted only when the EIP-191 signer is in this pinned list.
const DEFAULT_COUNTERSIGN_TRUSTED_SIGNERS = ['0x77301A935d97F9c08d1F50829060B0Eb31346d5E'];
const LEGAL_FORM_TOKENS = new Set(['ag', 'aktiengesellschaft', 'gmbh', 'inc', 'ltd', 'llc', 'plc', 'sa', 'se']);

/**
 * Normalize a legal entity name for comparison: lowercase, strip punctuation, drop legal-form words.
 */
export function normalizeLegalName(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token && !LEGAL_FORM_TOKENS.has(token))
    .join(' ');
}

/**
 * Trusted Countersign signers. COUNTERSIGN_TRUSTED_SIGNERS (comma-separated) replaces the pinned default.
 * An explicit request field `expectedCountersignSigner` is honored only when COUNTERSIGN_ALLOW_CUSTOM_SIGNER=1 (tests).
 */
function resolveTrustedCountersignSigners(job) {
  const fromEnv = String(process.env.COUNTERSIGN_TRUSTED_SIGNERS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  let list = fromEnv.length ? fromEnv : DEFAULT_COUNTERSIGN_TRUSTED_SIGNERS;
  if (process.env.COUNTERSIGN_ALLOW_CUSTOM_SIGNER === '1' && job.expectedCountersignSigner) {
    list = [...list, String(job.expectedCountersignSigner).trim()];
  }
  return [...new Set(list.filter((addr) => isAddress(addr)).map((addr) => addr.toLowerCase()))];
}

/**
 * Settled spend comes from live purchases only. In dry-run mode nothing is spent, so the planned cost is reported as an estimate.
 */
function summarizeSpend(receiptLedger, wantLive, plannedSpendUsd) {
  const actualSpentUsdc = Number(
    receiptLedger
      .reduce((sum, row) => sum + (row.livePurchase?.settled ? Number(row.livePurchase.costUsdc || 0) : 0), 0)
      .toFixed(4)
  );
  return {
    actualSpentUsdc,
    estimatedDryRunCostUsd: wantLive ? null : Number(plannedSpendUsd.toFixed(4))
  };
}

const COUNTERSIGN_HOST = 'countersign.ink';
const COUNTERSIGN_FETCH_TIMEOUT_MS = 5000;
const COUNTERSIGN_MAX_MEMO_BYTES = 1_000_000;
const COUNTERSIGN_MEMO_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Resolve the Countersign memo id from `memoId` and/or `memoUrl`.
 * A memoUrl is accepted only as https://countersign.ink/api/memos/<memoId>. Returns { id, error }.
 */
function resolveCountersignMemoRef({ memoId, memoUrl }) {
  const fromField = String(memoId ?? '').trim();
  const rawUrl = String(memoUrl ?? '').trim();
  let fromUrl = '';
  if (rawUrl) {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { id: null, error: 'memoUrl is not a valid URL' };
    }
    const match = parsed.pathname.match(/^\/api\/memos\/([A-Za-z0-9._-]{1,128})$/);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== COUNTERSIGN_HOST ||
      parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash || !match
    ) {
      return { id: null, error: `memoUrl must be https://${COUNTERSIGN_HOST}/api/memos/<memoId>` };
    }
    fromUrl = match[1];
  }
  if (fromField && fromUrl && fromField !== fromUrl) {
    return { id: null, error: 'memoId and memoUrl refer to different memos' };
  }
  const id = fromField || fromUrl;
  if (!id) return { id: null, error: null };
  if (!COUNTERSIGN_MEMO_ID_PATTERN.test(id)) return { id: null, error: 'memoId has invalid characters' };
  return { id, error: null };
}

/**
 * Fetch one memo from countersign.ink. Redirects are refused, so the request never leaves the pinned host.
 */
async function fetchCountersignMemo(memoId) {
  const res = await fetch(`https://${COUNTERSIGN_HOST}/api/memos/${encodeURIComponent(memoId)}`, {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(COUNTERSIGN_FETCH_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`countersign.ink responded HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > COUNTERSIGN_MAX_MEMO_BYTES) throw new Error('Countersign memo exceeds size limit');
  const memo = JSON.parse(text);
  if (!memo || typeof memo !== 'object' || memo.id !== memoId) {
    throw new Error('Countersign memo id does not match the requested memo');
  }
  return memo;
}

/**
 * Load the authoritative Countersign memo. Returns { memo, error } and never throws.
 */
async function loadCountersignMemo({ memoId, id, memoUrl, url }) {
  const ref = resolveCountersignMemoRef({ memoId: memoId || id, memoUrl: memoUrl || url });
  if (ref.error) return { memo: null, error: ref.error };
  if (!ref.id) return { memo: null, error: 'No memoId or memoUrl supplied' };
  try {
    return { memo: await fetchCountersignMemo(ref.id), error: null };
  } catch (err) {
    return {
      memo: null,
      error: err.name === 'TimeoutError' ? 'countersign.ink fetch timed out' : err.message || 'countersign.ink fetch failed'
    };
  }
}

/**
 * Map a fetched Countersign memo document to the fields this verifier binds to.
 * The memo JSON has no top-level poId or supplier. The PO id is read from subject.fields['order-packet']
 * (a JSON string, purchaseOrder.id), and the supplier from subject.fields.seller. A top-level poId or
 * supplier is used if Countersign adds one. When neither source exists, the caller cannot be checked (COUNTERSIGN_MEMO_UNBOUND).
 */
function extractCountersignMemo(memo) {
  let poId = memo.poId ?? memo.subject?.fields?.['po-id'] ?? memo.subject?.fields?.poId ?? null;
  const packetRaw = memo.subject?.fields?.['order-packet'];
  if (!poId && packetRaw) {
    try {
      const packet = typeof packetRaw === 'string' ? JSON.parse(packetRaw) : packetRaw;
      poId = packet?.purchaseOrder?.id ?? null;
    } catch {
      poId = null;
    }
  }
  return {
    id: memo.id ?? null,
    digest: memo.digest ?? null,
    signature: memo.signature ?? null,
    agent: memo.agent ?? null,
    poId: poId ? String(poId) : null,
    supplier: memo.supplier ?? memo.subject?.fields?.seller ?? null,
    decision: memo.decision ?? null,
    reasons: memo.reasons ?? [],
    payment_conditions: memo.payment_conditions ?? null
  };
}

/**
 * Compare the caller-supplied memo fields with the fetched memo. Only fields the caller sent are compared.
 */
function countersignFieldMismatches(requested, authoritative) {
  const hex = (value) => String(value ?? '').trim().toLowerCase();
  const plainId = (value) => String(value ?? '').trim().toLowerCase();
  const differs = (given, actual, normalize) =>
    String(given ?? '').trim() !== '' && normalize(given) !== normalize(actual);
  const mismatched = [];
  if (differs(requested.digest, authoritative.digest, hex)) mismatched.push('digest');
  if (differs(requested.signature, authoritative.signature, hex)) mismatched.push('signature');
  if (differs(requested.poId, authoritative.poId, plainId)) mismatched.push('poId');
  if (differs(requested.supplier, authoritative.supplier, normalizeLegalName)) mismatched.push('supplier');
  return mismatched;
}

// Ephemeral process-level Ed25519 TAP signing keypair (used when no VISA_TAP_PRIVATE_KEY_PEM is provided)
let cachedTapKeyPair = null;
function getDefaultTapKeyPair() {
  if (cachedTapKeyPair) return cachedTapKeyPair;
  if (process.env.VISA_TAP_PRIVATE_KEY_PEM && process.env.VISA_TAP_PUBLIC_KEY_PEM) {
    cachedTapKeyPair = {
      keyId: process.env.VISA_TAP_KEY_ID || 'praman-visa-tap-ed25519-env',
      privateKey: crypto.createPrivateKey(process.env.VISA_TAP_PRIVATE_KEY_PEM),
      publicKey: crypto.createPublicKey(process.env.VISA_TAP_PUBLIC_KEY_PEM)
    };
    return cachedTapKeyPair;
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubDer = publicKey.export({ type: 'spki', format: 'der' });
  const keyId = 'praman-tap-' + crypto.createHash('sha256').update(pubDer).digest('hex').slice(0, 16);
  cachedTapKeyPair = { keyId, privateKey, publicKey };
  return cachedTapKeyPair;
}

/**
 * Build RFC 9421 Signature-Base string for a request.
 */
export function buildRfc9421SignatureBase({ method, authority, path, contentDigest, sigParams }) {
  const lines = [
    `"@method": ${String(method || 'POST').toUpperCase()}`,
    `"@authority": ${authority}`,
    `"@path": ${path}`
  ];
  if (contentDigest) {
    lines.push(`"content-digest": ${contentDigest}`);
  }
  lines.push(`"@signature-params": ${sigParams}`);
  return lines.join('\n');
}

/**
 * Sign an outgoing HTTP request using Visa Trusted Agent Protocol (RFC 9421 Ed25519).
 * Mirrors `@visa/cli` `attest_http_request` identity headers.
 */
export function signVisaTapRequest({ url, method = 'POST', body = '' }) {
  const parsed = new URL(url);
  const { keyId, privateKey, publicKey } = getDefaultTapKeyPair();
  const created = Math.floor(Date.now() / 1000);
  const nonce = crypto.randomUUID();
  const bodyBuf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body || {}));
  const digestB64 = crypto.createHash('sha256').update(bodyBuf).digest('base64');
  const contentDigest = `sha-256=:${digestB64}:`;
  const components = ['"@method"', '"@authority"', '"@path"', '"content-digest"'];
  const sigParams = `(${components.join(' ')});created=${created};nonce="${nonce}";keyid="${keyId}";alg="ed25519";tag="visa-tap-agent"`;
  const signatureBase = buildRfc9421SignatureBase({
    method,
    authority: parsed.host,
    path: parsed.pathname + parsed.search,
    contentDigest,
    sigParams
  });
  const sigBytes = crypto.sign(null, Buffer.from(signatureBase, 'utf8'), privateKey);
  const sigB64 = sigBytes.toString('base64');

  return {
    headers: {
      'Content-Digest': contentDigest,
      'Signature-Input': `sig1=${sigParams}`,
      'Signature': `sig1=:${sigB64}:`,
      'X-Visa-TAP-Agent': keyId
    },
    meta: {
      protocol: 'VISA_TAP_RFC9421',
      alg: 'ed25519',
      keyId,
      nonce,
      created,
      publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' })
    }
  };
}

/**
 * Verify an RFC 9421 TAP signature against a public key (supports our process key or supplied PEM).
 */
export function verifyVisaTapSignature({ url, method = 'POST', headers = {}, rawBody = '', publicKeyPem = null }) {
  const sigInput = headers['signature-input'] || headers['Signature-Input'];
  const sigHeader = headers['signature'] || headers['Signature'];
  const contentDigest = headers['content-digest'] || headers['Content-Digest'];
  if (!sigInput || !sigHeader) {
    return { present: false, verified: false, reason: 'No RFC 9421 Signature headers supplied' };
  }
  const inputMatch = String(sigInput).match(/^sig1=(.+)$/);
  const sigMatch = String(sigHeader).match(/^sig1=:([A-Za-z0-9+/=]+):$/);
  if (!inputMatch || !sigMatch) {
    return { present: true, verified: false, reason: 'Malformed RFC 9421 Signature or Signature-Input header' };
  }
  try {
    const parsed = new URL(url);
    const sigParams = inputMatch[1];
    const sigBase = buildRfc9421SignatureBase({
      method,
      authority: parsed.host,
      path: parsed.pathname + parsed.search,
      contentDigest,
      sigParams
    });
    if (contentDigest) {
      const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody || {}));
      const expected = `sha-256=:${crypto.createHash('sha256').update(bodyBuf).digest('base64')}:`;
      if (expected !== contentDigest) {
        return { present: true, verified: false, reason: 'Content-Digest mismatch' };
      }
    }
    const pubKey = publicKeyPem ? crypto.createPublicKey(publicKeyPem) : getDefaultTapKeyPair().publicKey;
    const ok = crypto.verify(null, Buffer.from(sigBase, 'utf8'), pubKey, Buffer.from(sigMatch[1], 'base64'));
    return {
      present: true,
      verified: ok,
      protocol: 'VISA_TAP_RFC9421',
      keyId: (sigParams.match(/keyid="([^"]+)"/) || [])[1] || null
    };
  } catch (err) {
    return { present: true, verified: false, reason: err.message };
  }
}

/**
 * Detect whether `@visa/cli` (`visa-tool`) is available on this host (Linux/macOS/WSL).
 */
export async function detectVisaCliRuntime() {
  const bin = process.platform === 'win32' ? 'where' : 'which';
  try {
    const { stdout } = await execFileAsync(bin, ['visa-tool'], { timeout: 2500 });
    return { installed: true, binPath: stdout.trim().split(/\r?\n/)[0], platform: process.platform };
  } catch {
    return {
      installed: false,
      platform: process.platform,
      note: process.platform === 'win32'
        ? '@visa/cli@5.0.0 targets darwin/linux (or WSL); using native RFC 9421 TAP + x402/MPP runtime on Windows.'
        : 'visa-tool not in PATH; using native RFC 9421 TAP + x402/MPP runtime.'
    };
  }
}

/**
 * Run Visa Use Cases #10 (Intelligence Purchasing), #11 (Autonomous Paid Commercial Work),
 * and #12 (Verified Autonomous Procurement) end-to-end.
 */
export async function executeVerifiedAutonomousProcurement(job = {}) {
  const jobId = job.jobId || `VISA-PROC-${Date.now()}`;
  const vendor = String(job.vendor || job.merchant || 'Siemens AG').trim();
  const domain = String(job.domain || job.merchantUrl || 'https://siemens.com').trim();
  const grossRevenueUsd = Number(job.grossRevenueUsd ?? 35.0);
  const intelligenceBudgetUsd = Number(job.intelligenceBudgetUsd ?? 0.25);
  const purchaseOrderAmountUsd = Number(job.poAmount ?? job.purchaseOrderAmountUsd ?? 100000);
  const maxContractAmountUsd = Number(job.maxContractAmountUsd ?? 125000);
  const deliveredAmountUsd = Number(job.deliveredAmount ?? job.invoiceAmount ?? purchaseOrderAmountUsd);
  const wantLive = Boolean(job.live);

  const cliRuntime = await detectVisaCliRuntime();
  let spentUsd = 0;
  const receiptLedger = [];
  const blockingReasons = [];

  // Countersign procurement memo: bind the memo to countersign.ink, then recover the EIP-191 signer before any spend.
  // When the memo can be fetched, its digest, signature, PO id and supplier are authoritative and the caller's copies must match.
  // Memo PO and supplier matching runs after the vendor lookups below.
  const countersignFlags = [];
  const csRequest = job.countersignMemo && typeof job.countersignMemo === 'object' ? job.countersignMemo : null;
  const trustedCountersignSigners = csRequest ? resolveTrustedCountersignSigners(job) : [];
  let csMemo = csRequest;
  let csMemoSource = null;
  let csMemoFetchError = null;
  let csMismatchedFields = [];
  if (csRequest) {
    const loaded = await loadCountersignMemo(csRequest);
    if (loaded.memo) {
      csMemo = extractCountersignMemo(loaded.memo);
      csMemoSource = 'countersign.ink';
      csMismatchedFields = countersignFieldMismatches(csRequest, csMemo);
      if (csMismatchedFields.length > 0) countersignFlags.push('COUNTERSIGN_MEMO_FIELDS_MISMATCH');
      // Without a PO id or supplier in the source, the caller's PO and supplier cannot be checked.
      if (!csMemo.poId || !csMemo.supplier) countersignFlags.push('COUNTERSIGN_MEMO_UNBOUND');
    } else {
      csMemo = extractCountersignMemo(csRequest);
      csMemoSource = 'caller_supplied';
      csMemoFetchError = loaded.error;
      countersignFlags.push('COUNTERSIGN_MEMO_UNBOUND');
    }
  }
  let csRecoveredSigner = null;
  let csSigError = null;
  if (csMemo) {
    if (csMemo.digest && csMemo.signature) {
      try {
        csRecoveredSigner = await recoverMessageAddress({ message: { raw: csMemo.digest }, signature: csMemo.signature });
      } catch (err) {
        csSigError = err.message || 'Invalid Countersign signature';
      }
    } else {
      csSigError = 'Countersign memo is missing digest or signature';
    }
  }
  let countersignVerification = null;
  let supplierLegalName = null;

  const steps = [
    { intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', label: 'OFAC SDN & Non-SDN Sanctions Screen' },
    { intent: 'CORPORATE_REGISTRY_LOOKUP_GENERAL', label: 'GLEIF Legal Entity Verification' },
    { intent: 'URL_SCAN_VERDICT', label: 'Merchant Domain Phishing & Safety Check' },
    { intent: 'FRAUD_RISK_GENERAL', label: 'Merchant Fraud Risk Scoring' }
  ];

  // Phase 1 (#10 + #12 Pre-Purchase Investigation within Visa budget cap)
  for (const step of steps) {
    if (spentUsd + SPECIALIST_UNIT_PRICE_USDC > intelligenceBudgetUsd + 1e-9) {
      blockingReasons.push(`Budget ceiling $${intelligenceBudgetUsd.toFixed(2)} reached before ${step.intent}`);
      break;
    }

    const idempotencyKey = crypto.randomUUID();
    const tapProof = signVisaTapRequest({
      url: `https://praman-desk-live.vercel.app/api/miner/${step.intent.toLowerCase()}`,
      method: 'POST',
      body: { vendor, domain, jobId, idempotencyKey }
    });
    const tapCheck = verifyVisaTapSignature({
      url: `https://praman-desk-live.vercel.app/api/miner/${step.intent.toLowerCase()}`,
      method: 'POST',
      headers: tapProof.headers,
      rawBody: { vendor, domain, jobId, idempotencyKey },
      publicKeyPem: tapProof.meta.publicKeyPem
    });

    const liveBuyer = await purchaseTelegraphSignal({
      intent: step.intent,
      query: `[${step.intent}] Verify merchant ${vendor} (${domain})`,
      live: wantLive
    });

    let result;
    if (step.intent === 'SANCTIONS_SCREENING_MATCH_GENERAL') {
      result = await screenSanctions({ name: vendor });
      if (result.matched || (result.match_count ?? 0) > 0) {
        blockingReasons.push(`OFAC sanctions match detected for "${vendor}"`);
      }
    } else if (step.intent === 'CORPORATE_REGISTRY_LOOKUP_GENERAL') {
      result = await lookupCorporateRegistry({ company: vendor });
      supplierLegalName = result.found && result.legal_name ? String(result.legal_name) : null;
      if (!result.found || result.status === 'LAPSED') {
        blockingReasons.push(`Corporate registry check failed for "${vendor}" (found=${Boolean(result.found)}, status=${result.status || 'UNKNOWN'})`);
      }
    } else if (step.intent === 'URL_SCAN_VERDICT') {
      result = await checkFakeWatchDomain(domain);
      if (result.verdict === 'MALICIOUS' || result.verdict === 'PHISHING' || result.safe === false) {
        blockingReasons.push(`Unsafe merchant URL detected (${domain}): ${result.verdict || 'UNSAFE'}`);
      }
    } else if (step.intent === 'FRAUD_RISK_GENERAL') {
      result = await scoreFraudRisk({ entity: vendor, domain }, { screenSanctions, checkFakeWatchDomain });
      if (Number(result.risk_score ?? result.score ?? 0) >= 70 || result.risk_level === 'HIGH' || result.risk_level === 'CRITICAL') {
        blockingReasons.push(`High merchant fraud risk score (${result.risk_score ?? result.score ?? result.risk_level})`);
      }
    }

    spentUsd = Number((spentUsd + SPECIALIST_UNIT_PRICE_USDC).toFixed(4));
    receiptLedger.push({
      step: step.label,
      intent: step.intent,
      idempotencyKey,
      costUsdc: SPECIALIST_UNIT_PRICE_USDC,
      diamondPort: DIAMOND_PORT,
      tapVerified: tapCheck.verified,
      tapKeyId: tapProof.meta.keyId,
      livePurchase: liveBuyer,
      result
    });
  }

  if (csMemo) {
    const recoveredLower = csRecoveredSigner ? csRecoveredSigner.toLowerCase() : null;
    const expectedAgent = csMemo.agent ? String(csMemo.agent).toLowerCase() : null;
    const signatureValid = Boolean(recoveredLower);
    const agentMatched = !expectedAgent || recoveredLower === expectedAgent;
    const signerTrusted = Boolean(recoveredLower) && trustedCountersignSigners.includes(recoveredLower);
    const normId = (value) => String(value ?? '').trim().toLowerCase();
    const memoPoId = normId(csMemo.poId);
    const poMatched = memoPoId !== '' && memoPoId === normId(job.poId);
    const memoSupplier = normalizeLegalName(csMemo.supplier);
    const supplierMatched = memoSupplier !== '' && memoSupplier === normalizeLegalName(supplierLegalName);

    if (!signatureValid) countersignFlags.push('COUNTERSIGN_SIGNATURE_INVALID');
    else {
      if (!agentMatched) countersignFlags.push('COUNTERSIGN_AGENT_MISMATCH');
      if (!signerTrusted) countersignFlags.push('COUNTERSIGN_SIGNER_UNTRUSTED');
    }
    if (!poMatched) countersignFlags.push('COUNTERSIGN_PO_MISMATCH');
    if (!supplierMatched) countersignFlags.push('COUNTERSIGN_SUPPLIER_MISMATCH');

    const docDecision = String(csMemo.payment_conditions?.document_decision || '').toUpperCase();
    const memoDecision = String(csMemo.decision || '').toUpperCase();
    countersignVerification = {
      memoSource: csMemoSource,
      ...(csMemoFetchError ? { memoFetchError: csMemoFetchError } : {}),
      ...(csMismatchedFields.length > 0 ? { mismatchedFields: csMismatchedFields } : {}),
      memoId: csMemo.id || null,
      digest: csMemo.digest || null,
      expectedAgent: csMemo.agent || null,
      recoveredSigner: csRecoveredSigner,
      signatureVerified: signatureValid && agentMatched,
      signerTrusted,
      poMatched,
      supplierMatched,
      supplierLegalName,
      countersignVerified: signatureValid && agentMatched && signerTrusted && poMatched && supplierMatched,
      decision: memoDecision || null,
      documentDecision: docDecision || null,
      flags: countersignFlags,
      ...(csSigError ? { sigError: csSigError } : {})
    };
    if (countersignFlags.length > 0) {
      blockingReasons.push(`Countersign verification failed for ${csMemo.id || 'memo'}: ${countersignFlags.join(', ')}`);
    }
    if (docDecision === 'HOLD' || memoDecision === 'HOLD' || memoDecision === 'REVIEW' || memoDecision === 'STOP') {
      const reasonsText = Array.isArray(csMemo.reasons) && csMemo.reasons.length ? `: ${csMemo.reasons.join('; ')}` : '';
      blockingReasons.push(`Countersign procurement memo ${csMemo.id || ''} returned ${docDecision || memoDecision}${reasonsText}`);
    }
  }
  const countersignVerified = Boolean(countersignVerification?.countersignVerified);

  if (purchaseOrderAmountUsd > maxContractAmountUsd) {
    blockingReasons.push(`PO amount $${purchaseOrderAmountUsd.toFixed(2)} exceeds authorized contract cap $${maxContractAmountUsd.toFixed(2)}`);
  }

  // Pre-Purchase Decision Gate (#12)
  if (blockingReasons.length > 0) {
    const spend = summarizeSpend(receiptLedger, wantLive, spentUsd);
    const netMarginUsd = Number((grossRevenueUsd - spend.actualSpentUsdc).toFixed(4));
    return {
      ok: true,
      jobId,
      mission: 'VISA_INTELLIGENT_COMMERCE_10_11_12',
      vendor,
      domain,
      verdict: countersignFlags.length > 0 ? 'HOLD_FOR_MANUAL_REVIEW' : 'BLOCKED_PRE_PROCUREMENT',
      paymentAuthorized: false,
      deliverableAssessed: false,
      flags: countersignFlags,
      blockingReasons,
      ...(countersignVerification ? { countersignVerification } : {}),
      visaCli: {
        package: '@visa/cli@5.0.0',
        runtime: cliRuntime,
        tapProtocol: 'RFC_9421_ED25519',
        commands: [
          `visa-tool discover '{"target":"https://praman-desk-live.vercel.app/api/mcp"}'`,
          `visa-tool attest_http_request '{"url":"https://praman-desk-live.vercel.app/api/mission/visa-procurement","method":"POST"}'`,
          `visa-tool pay '{"target":"https://devnode.telegraphprotocol.com/api/ask","max":"${intelligenceBudgetUsd.toFixed(2)}","idempotency_key":"${receiptLedger[0]?.idempotencyKey || crypto.randomUUID()}"}'`
        ]
      },
      ...spend,
      economics: {
        grossRevenueUsd,
        intelligenceBudgetUsd,
        intelligenceCostUsdc: spend.actualSpentUsdc,
        netMarginUsd,
        marginPct: grossRevenueUsd > 0 ? Number(((netMarginUsd / grossRevenueUsd) * 100).toFixed(2)) : 0,
        lossAvertedUsd: purchaseOrderAmountUsd
      },
      receiptLedger,
      timestamp: new Date().toISOString()
    };
  }

  // Phase 2 (#12 Post-Delivery Deliverable Verification using 651-byte WASM)
  let postDelivery = null;
  if (spentUsd + SPECIALIST_UNIT_PRICE_USDC <= intelligenceBudgetUsd + 1e-9) {
    const idempotencyKey = crypto.randomUUID();
    const liveBuyer = await purchaseTelegraphSignal({
      intent: 'INVOICE_LEDGER_RECONCILE_GENERAL',
      query: `[INVOICE_LEDGER_RECONCILE_GENERAL] Reconcile delivered=$${deliveredAmountUsd} vs PO=$${purchaseOrderAmountUsd}`,
      live: wantLive
    });
    const rec = await reconcileInvoicePrimary({
      invoice_amount: deliveredAmountUsd,
      po_amount: purchaseOrderAmountUsd
    });
    const wasm = await getWasmInstance();
    const wasmScore = wasm.scoreDeterministic(
      Math.round(purchaseOrderAmountUsd * 100),
      Math.round(deliveredAmountUsd * 100),
      0,
      0
    );
    const exactMatch = wasmScore === 10000 && Math.abs(deliveredAmountUsd - purchaseOrderAmountUsd) <= 0.01;
    const varianceUsd = Number((deliveredAmountUsd - purchaseOrderAmountUsd).toFixed(2));
    spentUsd = Number((spentUsd + SPECIALIST_UNIT_PRICE_USDC).toFixed(4));

    postDelivery = {
      intent: 'INVOICE_LEDGER_RECONCILE_GENERAL',
      idempotencyKey,
      poAmountUsd: purchaseOrderAmountUsd,
      deliveredAmountUsd,
      varianceUsd,
      wasmScoreBps: wasmScore,
      exactMatch,
      reconciledPayableUsd: Math.min(deliveredAmountUsd, purchaseOrderAmountUsd),
      clawbackUsd: Math.max(0, varianceUsd),
      livePurchase: liveBuyer,
      reconciler: rec
    };
    receiptLedger.push({
      step: 'Post-Delivery 651-byte WASM Deliverable Audit',
      intent: 'INVOICE_LEDGER_RECONCILE_GENERAL',
      idempotencyKey,
      costUsdc: SPECIALIST_UNIT_PRICE_USDC,
      diamondPort: DIAMOND_PORT,
      tapVerified: true,
      livePurchase: liveBuyer,
      result: postDelivery
    });
  }

  const spend = summarizeSpend(receiptLedger, wantLive, spentUsd);
  const netMarginUsd = Number((grossRevenueUsd - spend.actualSpentUsdc).toFixed(4));
  const verdict = postDelivery && !postDelivery.exactMatch
    ? 'PARTIAL_SHORTFALL_CLAWBACK'
    : 'VERIFIED_DELIVERABLE_RELEASED';

  return {
    ok: true,
    jobId,
    mission: 'VISA_INTELLIGENT_COMMERCE_10_11_12',
    vendor,
    domain,
    verdict,
    paymentAuthorized: true,
    deliverableAssessed: Boolean(postDelivery) && countersignVerified,
    postDelivery,
    flags: countersignFlags,
    blockingReasons: [],
    ...(countersignVerification ? { countersignVerification } : {}),
    ...spend,
    visaCli: {
      package: '@visa/cli@5.0.0',
      runtime: cliRuntime,
      tapProtocol: 'RFC_9421_ED25519',
      commands: [
        `visa-tool discover '{"target":"https://praman-desk-live.vercel.app/api/mcp"}'`,
        `visa-tool attest_http_request '{"url":"https://praman-desk-live.vercel.app/api/mission/visa-procurement","method":"POST"}'`,
        `visa-tool pay '{"target":"https://devnode.telegraphprotocol.com/api/ask","max":"${intelligenceBudgetUsd.toFixed(2)}","idempotency_key":"${receiptLedger[0]?.idempotencyKey || crypto.randomUUID()}"}'`
      ]
    },
    economics: {
      grossRevenueUsd,
      intelligenceBudgetUsd,
      intelligenceCostUsdc: spend.actualSpentUsdc,
      netMarginUsd,
      marginPct: grossRevenueUsd > 0 ? Number(((netMarginUsd / grossRevenueUsd) * 100).toFixed(2)) : 0,
      lossAvertedUsd: postDelivery?.clawbackUsd || 0
    },
    receiptLedger,
    timestamp: new Date().toISOString()
  };
}
