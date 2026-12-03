// Shared helpers for the L1 LLM-assisted judgment answers (fact-check, email-security, extraction).
// One plain generateContent call (no grounding), temperature 0, hard timeout. Returns null when the
// key is missing, the call fails, or the output is empty so callers can fall back to deterministic answers.

export function llmKey() {
  return process.env.GEMINI_API_KEY || process.env.LLM_API_KEY || '';
}

export async function llmAsk(opts) {
  const deadline = Date.now() + (opts.timeoutMs || 4500);
  if (!llmKey()) return null;
  // Hedged request: if the first attempt has not answered within HEDGE_MS (slow or failed), start a second one
  // in parallel and return whichever produces a usable answer first.
  const HEDGE_MS = 1800;
  return new Promise(resolve => {
    let pending = 2;
    let done = false;
    let hedgeTimer = null;
    let secondStarted = false;
    const finish = v => {
      if (done) return;
      if (v) { done = true; clearTimeout(hedgeTimer); resolve(v); return; }
      if (--pending === 0) { done = true; clearTimeout(hedgeTimer); resolve(null); }
    };
    const startSecond = () => {
      if (done || secondStarted) return;
      secondStarted = true;
      if (deadline - Date.now() < 1200) { finish(null); return; }
      llmAskOnce(opts, deadline, false).then(finish, () => finish(null));
    };
    llmAskOnce(opts, deadline, true).then(v => {
      if (v) return finish(v);
      clearTimeout(hedgeTimer);
      startSecond(); // first failed fast: retry immediately
      finish(null);
    }, () => { clearTimeout(hedgeTimer); startSecond(); finish(null); });
    hedgeTimer = setTimeout(startSecond, HEDGE_MS);
  });
}

async function llmAskOnce({ system, user, maxTokens = 400, model = 'gemini-flash-lite-latest' }, deadline, minimalThinking) {
  const apiKey = llmKey();
  if (!apiKey) return null;
  const timeoutMs = Math.max(500, deadline - Date.now());
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0, maxOutputTokens: maxTokens, ...(minimalThinking ? { thinkingConfig: { thinkingLevel: 'minimal' } } : {}) }
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!r.ok) return null;
    const j = await r.json();
    if (j?.candidates?.[0]?.finishReason === 'MAX_TOKENS') return null; // truncated output is not trustworthy
    const text = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
    return text || null;
  } catch {
    return null;
  }
}

export function parseJsonBlock(text) {
  if (!text) return null;
  const m = String(text).replace(/```(?:json)?/gi, '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

// Parses "KEY: value" lines (value may continue on following lines until the next KEY:).
export function parseKeyed(text, keys) {
  if (!text) return {};
  const out = {};
  const re = new RegExp(`^\\s*\\**(${keys.join('|')})\\**\\s*:\\s*`, 'i');
  let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(re);
    if (m) {
      cur = m[1].toUpperCase();
      out[cur] = line.slice(m[0].length).trim();
    } else if (cur && line.trim()) {
      out[cur] += ` ${line.trim()}`;
    }
  }
  return out;
}

export function clean(v) {
  return String(v ?? '').replace(/\s+/g, ' ').trim();
}
