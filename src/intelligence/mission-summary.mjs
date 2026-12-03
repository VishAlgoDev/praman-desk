/**
 * Shared helpers for /api/mission/* responses: every mission carries a short plain-English
 * `summary` (outcome first) and a `dataLabel` stating what is real and what is simulated.
 */

/** Attach summary and dataLabel without overwriting values a module already set. */
export function withNarrative(out, summary, dataLabel) {
  if (!out || typeof out !== 'object') return out;
  return { ...out, summary: out.summary || summary, dataLabel: out.dataLabel || dataLabel };
}

/** Plain-English description of a Telegraph purchase receipt record. */
export function describeReceipt(purchase) {
  if (!purchase) return 'No Telegraph purchase attempted.';
  if (purchase.settled && purchase.receiptHash) return `Settled on Telegraph (receipt ${purchase.receiptHash}).`;
  if (purchase.simulated_offline) return 'No Telegraph purchase made in this run and no funds spent; settled purchases are recorded under evidence/.';
  return `Telegraph purchase did not settle (${purchase.mode || 'unknown mode'}).`;
}

export function money(n, digits = 2) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 'n/a';
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

const registryCache = new Map();
const REGISTRY_TTL_MS = 15 * 60 * 1000;

/**
 * Registry lookups (GLEIF) are rate-limited (HTTP 429) and can return found:false under load. Found records are
 * cached for 15 minutes so repeated default calls do not hit the registry again, and a miss is retried once
 * after a short pause so a transient failure is not reported as "entity not found".
 */
export async function lookupRegistryWithRetry(lookup, args, waitMs = 2000) {
  const key = JSON.stringify(args);
  const hit = registryCache.get(key);
  if (hit && Date.now() - hit.at < REGISTRY_TTL_MS) return hit.value;
  const first = await lookup(args);
  if (first?.found) { registryCache.set(key, { at: Date.now(), value: first }); return first; }
  await new Promise((r) => setTimeout(r, waitMs));
  const second = await lookup(args);
  if (second?.found) { registryCache.set(key, { at: Date.now(), value: second }); return second; }
  return first;
}