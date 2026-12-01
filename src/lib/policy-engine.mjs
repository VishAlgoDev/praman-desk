/**
 * Praman spend policy: one module used by the HTTP handlers, the MCP server
 * and the JS SDK so the caps and the supervisor check cannot drift apart.
 *
 * Model
 *  - The server owns the ceilings. A caller (usually the agent that wants to
 *    spend) may tighten a cap but never raise it above the server ceiling.
 *  - Spend above the single-agent cap needs a supervisor authorization: an
 *    EIP-191 signature, by an address in the trusted supervisor set, over a
 *    canonical payload that binds invoice, vendor, recipient and amount.
 *    A hex string that merely looks like a signature is rejected.
 *  - Spend above the supervised ceiling is blocked outright.
 */
import { recoverMessageAddress } from 'viem';

export const SERVER_POLICY = Object.freeze({
  // Largest spend an agent may clear on its own.
  MAX_SINGLE_AGENT_CAP_USDC: 500,
  // Default ceiling for supervisor-authorized spend when the caller sets none.
  DEFAULT_DUAL_APPROVAL_CAP_USDC: 5000,
  // Absolute ceiling for supervisor-authorized spend; above this a human
  // procurement committee is required and the guard always halts.
  MAX_DUAL_APPROVAL_CAP_USDC: 250000,
  AUTHORIZATION_DOMAIN: 'PRAMAN_SPEND_AUTHORIZATION_V1',
  CHAIN_ID: 11155111
});

// Public addresses only. AUX3 is the independent evaluator/arbiter wallet.
const DEFAULT_TRUSTED_SUPERVISORS = [
  '0x8755bAD0d7647ACdbFC0B5718564476F102B9624'
];

export function trustedSupervisors() {
  const fromEnv = String(process.env.PRAMAN_TRUSTED_SUPERVISORS || '')
    .split(',').map(s => s.trim()).filter(a => /^0x[a-fA-F0-9]{40}$/.test(a));
  return new Set((fromEnv.length ? fromEnv : DEFAULT_TRUSTED_SUPERVISORS).map(a => a.toLowerCase()));
}

const finite = (v) => (v === undefined || v === null || String(v).trim() === '' ? undefined : Number(v));

/**
 * Resolve effective caps. Caller values can only lower the server ceilings.
 * @returns {{singleAgentCap:number, dualApprovalCap:number, flags:string[], requested:{single?:number, dual?:number}}}
 */
export function resolveCaps({ singleAgentCap, dualApprovalCap } = {}) {
  const flags = [];
  const reqSingle = finite(singleAgentCap);
  const reqDual = finite(dualApprovalCap);
  let single = SERVER_POLICY.MAX_SINGLE_AGENT_CAP_USDC;
  if (reqSingle !== undefined && Number.isFinite(reqSingle) && reqSingle >= 0) {
    if (reqSingle > single) flags.push(`POLICY_CAP_OVERRIDE_REJECTED: requested singleAgentCap $${reqSingle} exceeds server ceiling $${single}; clamped`);
    single = Math.min(single, reqSingle);
  }
  let dual = SERVER_POLICY.DEFAULT_DUAL_APPROVAL_CAP_USDC;
  if (reqDual !== undefined && Number.isFinite(reqDual) && reqDual >= 0) {
    if (reqDual > SERVER_POLICY.MAX_DUAL_APPROVAL_CAP_USDC) {
      flags.push(`POLICY_CAP_OVERRIDE_REJECTED: requested dualApprovalCap $${reqDual} exceeds server ceiling $${SERVER_POLICY.MAX_DUAL_APPROVAL_CAP_USDC}; clamped`);
    }
    // Raising the dual cap above the default is allowed up to the ceiling,
    // because every spend in that tier still needs a trusted signature.
    dual = Math.min(SERVER_POLICY.MAX_DUAL_APPROVAL_CAP_USDC, reqDual);
  }
  if (dual < single) dual = single;
  return { singleAgentCap: single, dualApprovalCap: dual, flags, requested: { single: reqSingle, dual: reqDual } };
}

/** Canonical message a supervisor signs. Keys sorted, amounts as fixed 2dp strings. */
export function buildAuthorizationMessage({ invoiceId, vendor, recipient = '', authorizedUsdc, nonce, expiresAt, chainId = SERVER_POLICY.CHAIN_ID }) {
  const payload = {
    authorizedUsdc: Number(authorizedUsdc).toFixed(2),
    chainId: Number(chainId),
    expiresAt: String(expiresAt || ''),
    invoiceId: String(invoiceId || '').trim(),
    nonce: String(nonce || ''),
    recipient: String(recipient || '').trim().toLowerCase(),
    vendor: String(vendor || '').trim().toLowerCase()
  };
  return `${SERVER_POLICY.AUTHORIZATION_DOMAIN}\n${JSON.stringify(payload)}`;
}

/**
 * Verify a supervisor authorization for one spend.
 * @param {object} auth { signature, invoiceId, vendor, recipient, authorizedUsdc, nonce, expiresAt }
 * @param {object} spend { invoiceId, vendor, recipient, amountUsdc }
 */
export async function verifySupervisorAuthorization(auth, spend, { now = Date.now() } = {}) {
  const fail = (status, detail) => ({ valid: false, status, detail, signer: null });
  if (!auth || typeof auth !== 'object') return fail('MISSING', 'No supervisor authorization supplied');
  const signature = String(auth.signature || '').trim();
  if (!/^0x[0-9a-fA-F]{130}$/.test(signature)) return fail('MALFORMED_SIGNATURE', 'Signature must be a 65-byte EIP-191 hex signature');
  if (!auth.nonce) return fail('MISSING_NONCE', 'Authorization nonce is required');
  if (auth.expiresAt && Number.isFinite(Date.parse(auth.expiresAt)) && Date.parse(auth.expiresAt) < now) {
    return fail('EXPIRED', `Authorization expired at ${auth.expiresAt}`);
  }
  const message = buildAuthorizationMessage(auth);
  let signer;
  try {
    signer = await recoverMessageAddress({ message, signature });
  } catch {
    return fail('RECOVERY_FAILED', 'Signature could not be recovered');
  }
  const trusted = trustedSupervisors();
  if (!trusted.has(signer.toLowerCase())) {
    return { valid: false, status: 'UNTRUSTED_SIGNER', detail: `Recovered signer ${signer} is not a trusted supervisor`, signer };
  }
  const mismatches = [];
  if (String(auth.invoiceId || '').trim() !== String(spend.invoiceId || '').trim()) mismatches.push('invoiceId');
  if (String(auth.vendor || '').trim().toLowerCase() !== String(spend.vendor || '').trim().toLowerCase()) mismatches.push('vendor');
  if (String(auth.recipient || '').trim().toLowerCase() !== String(spend.recipient || '').trim().toLowerCase()) mismatches.push('recipient');
  if (!(Number(auth.authorizedUsdc) + 1e-9 >= Number(spend.amountUsdc))) mismatches.push('authorizedUsdc');
  if (mismatches.length) {
    return { valid: false, status: 'PAYLOAD_MISMATCH', detail: `Signed authorization does not cover this spend (${mismatches.join(', ')})`, signer };
  }
  return { valid: true, status: 'EIP191_VERIFIED', detail: `Authorized by trusted supervisor ${signer}`, signer, message };
}

/**
 * Delegation tier decision shared by every interface.
 * @returns {Promise<{tier:string, supervisorAuthRequired:boolean, supervisorAuthValid:boolean, authorization:object|null, flags:string[], caps:object}>}
 */
export async function evaluateDelegation({ amountUsdc, singleAgentCap, dualApprovalCap, authorization, invoiceId, vendor, recipient }) {
  const caps = resolveCaps({ singleAgentCap, dualApprovalCap });
  const flags = [...caps.flags];
  let tier = 'TIER_1_AUTONOMOUS';
  let required = false;
  let valid = false;
  let auth = null;
  if (amountUsdc > caps.dualApprovalCap) {
    tier = 'EXCEEDS_HARD_CEILING';
    flags.push(`HARD_CEILING_EXCEEDED: $${amountUsdc} > $${caps.dualApprovalCap} ceiling. Full Human Procurement Committee required.`);
  } else if (amountUsdc > caps.singleAgentCap) {
    tier = 'TIER_2_DUAL_AUTH_REQUIRED';
    required = true;
    auth = await verifySupervisorAuthorization(authorization, { invoiceId, vendor, recipient, amountUsdc });
    valid = auth.valid;
    if (!valid) {
      flags.push(auth.status === 'MISSING'
        ? `DUAL_SUPERVISOR_SIGNATURE_MISSING: Spend $${amountUsdc} exceeds $${caps.singleAgentCap} single agent cap without supervisor co-signature`
        : `HALTED_SUPERVISOR_SIG_INVALID: ${auth.status} - ${auth.detail}`);
    }
  }
  return { tier, supervisorAuthRequired: required, supervisorAuthValid: valid, authorization: auth, flags, caps };
}

/**
 * Accept the legacy `supervisorSignature` field plus the structured form.
 * A bare signature string carries no payload, so it is paired with the spend
 * fields the caller submitted; the signature must still recover to a trusted
 * supervisor over exactly those fields.
 */
export function normalizeAuthorizationInput(p = {}, spend = {}) {
  const a = p.supervisorAuthorization || p.supervisor_authorization || null;
  if (a && typeof a === 'object') return a;
  const sig = String(p.supervisorSignature || p.supervisor_signature || '').trim();
  if (!sig) return null;
  return {
    signature: sig,
    invoiceId: spend.invoiceId,
    vendor: spend.vendor,
    recipient: spend.recipient,
    authorizedUsdc: spend.amountUsdc,
    nonce: p.supervisorNonce || p.authorizationNonce || '',
    expiresAt: p.supervisorExpiresAt || ''
  };
}
