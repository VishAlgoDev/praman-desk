/**
 * Gemini model pool for the free tier.
 *
 * Google's free tier limits generate requests per day PER MODEL. Every LLM call in this
 * codebase posts to .../v1beta/models/<model>:generateContent. When the requested model
 * answers 429 (quota), 404 (model not served for this key) or 503 (overloaded), this wrapper
 * retries the same request on the next model in the pool and remembers exhausted models
 * for a cooldown, so one exhausted model no longer disables every LLM-assisted answer.
 * Non-Gemini requests pass through untouched. Respects the caller's AbortSignal.
 */
const POOL = [
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-flash-latest',
  'gemini-3.5-flash',
  'gemini-2.5-flash',
  'gemini-3-flash-preview',
  'gemini-3.6-flash',
  'gemini-3.7-flash',
  'gemini-3.8-flash'
];
const RE = /^(https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/)([^:/?]+)(:generateContent[\s\S]*)$/;

export function installGeminiPool(target = globalThis) {
  if (target.__geminiPoolInstalled) return;
  const origFetch = target.fetch.bind(target);
  const cooldownUntil = new Map();
  target.__geminiPoolInstalled = true;
  target.__geminiPoolState = cooldownUntil;
  target.fetch = async function pooledFetch(input, init) {
    const url = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : String(input));
    const m = url.match(RE);
    if (!m || (input && typeof input !== 'string' && !(input instanceof URL) && typeof input.url === 'string')) {
      return origFetch(input, init);
    }
    const requested = m[2];
    const variant = /google_search|googleSearch/.test(String(init?.body || '')) ? ':grounded' : '';
    const order = [requested, ...POOL.filter(x => x !== requested)];
    let last = null;
    for (const model of order) {
      if (init?.signal?.aborted) break;
      if ((cooldownUntil.get(model + variant) || 0) > Date.now()) continue;
      let res;
      try {
        res = await origFetch(`${m[1]}${model}${m[3]}`, init);
      } catch (e) {
        if (init?.signal?.aborted) throw e;
        last = null;
        continue;
      }
      if (res.status !== 429 && res.status !== 404 && res.status !== 503) return res;
      cooldownUntil.set(model + variant, Date.now() + (res.status === 429 ? 15 * 60_000 : 2 * 60_000));
      last = res;
    }
    return last || origFetch(input, init);
  };
}

installGeminiPool();
