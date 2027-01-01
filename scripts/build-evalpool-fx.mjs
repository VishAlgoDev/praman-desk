#!/usr/bin/env node
/**
 * Build FX preference pairs from the Frankfurter API, which republishes the ECB reference rates.
 *
 * Two details decide whether these rows are true. The rate belongs to the date the API returns,
 * not the date we asked for: a request for a Sunday comes back labelled with the previous
 * business day, and writing the requested date onto that number would be a quiet falsehood. And
 * the ECB publishes a reference rate, not a tradable quote, so the text says reference rate.
 *
 * Usage:
 *   node scripts/build-evalpool-fx.mjs [--limit 400] [--months 6] [--out eval-data/verified/fx_reference_rates.jsonl]
 */
import { preferenceRow, sha256, iso, promptsOnDisk, dedupe, writeRows, allVerifiedFiles, arg } from './lib/evalpool-row.mjs';
import { fxPrompt, fxAmount } from './lib/evalpool-fx-prompt.mjs';

const API = 'https://api.frankfurter.dev/v1';
const BASE = 'USD';
const QUOTES = ['EUR', 'CAD', 'SEK', 'GBP', 'JPY'];
const limit = Number(arg('--limit', '400'));
const months = Number(arg('--months', '6'));
const offsetMonths = Number(arg('--offset-months', '0'));
const out = arg('--out', 'eval-data/verified/fx_reference_rates.jsonl');
// Waves 1 to 5 drew every conversion prompt from one sentence, which is what drew the 26
// near_duplicate rejections. New batches draw from a pool; --phrase-set legacy reproduces the old
// wording for anyone rebuilding an uploaded file.
const phraseSet = arg('--phrase-set', 'diverse');

// The three canonical single-currency intents, and the generic one for everything else.
const INTENT_BY_QUOTE = { EUR: 'FX_NOW_EUR', CAD: 'FX_NOW_CAD', SEK: 'FX_NOW_SEK' };
const GENERIC = 'CURRENCY_EXCHANGE_CONVERT';
const CONVERT_AMOUNT = 1000;

const monthStarts = [];
{
  const now = new Date();
  for (let i = 1 + offsetMonths; i <= months + offsetMonths; i += 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    monthStarts.push({ label: d.toISOString().slice(0, 7), start: d.toISOString().slice(0, 10) });
  }
}
const monthEnd = (start) => {
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};

const rows = [];
const skipped = [];
let requests = 0;
let rateLimited = null;

for (const { start } of monthStarts) {
  if (rows.length >= limit) break;
  const rangeUrl = `${API}/${start}..${monthEnd(start)}?from=${BASE}&to=${QUOTES.join(',')}`;
  let body;
  try {
    const res = await fetch(rangeUrl, { signal: AbortSignal.timeout(45000) });
    requests += 1;
    if (res.status === 429) {
      rateLimited = `HTTP 429 on request ${requests}`;
      break;
    }
    if (!res.ok) {
      skipped.push(`${start}: HTTP ${res.status}`);
      continue;
    }
    body = await res.json();
  } catch (e) {
    skipped.push(`${start}: ${e.message}`);
    continue;
  }
  const observedAt = iso();
  for (const [date, rates] of Object.entries(body.rates || {})) {
    for (const quote of QUOTES) {
      if (rows.length >= limit) break;
      const rate = rates[quote];
      if (typeof rate !== 'number') continue;
      const intent = INTENT_BY_QUOTE[quote] || GENERIC;
      // The canonical single-pair URL a reviewer can open to confirm this one number.
      const confirmUrl = `${API}/${date}?from=${BASE}&to=${quote}`;
      const pair = `${BASE} to ${quote}`;
      const isConvert = intent === GENERIC;
      const amount = isConvert ? fxAmount(`${date}|${quote}`) : CONVERT_AMOUNT;
      const converted = Number((amount * rate).toFixed(6));
      rows.push(preferenceRow({
        intent,
        prompt: fxPrompt({ intent, base: BASE, quote, date, amount, phraseSet }),
        chosen: isConvert
          ? `On ${date}, 1 ${BASE} = ${rate} ${quote} (ECB reference rate, published by the ECB via api.frankfurter.dev). `
            + `${amount} ${BASE} is therefore ${converted} ${quote}. Read at ${observedAt}.`
          : `On ${date}, 1 ${BASE} = ${rate} ${quote} (ECB reference rate, published by the ECB via api.frankfurter.dev). Read at ${observedAt}.`,
        rejected: `No ECB reference rate was published for ${pair} on ${date}, so the rate is unknown.`,
        provenance: {
          source_kind: 'frankfurter_api',
          source_url: confirmUrl,
          derivation: rangeUrl,
          observed_at: observedAt,
          response_sha256: sha256({ date, base: BASE, quote, rate }),
          base: BASE,
          quote,
          rate,
          rate_date: date,
          amount: isConvert ? amount : null,
          phrase_set: phraseSet
        }
      }));
    }
  }
}

const seen = promptsOnDisk(allVerifiedFiles().filter((f) => f !== out));
const { kept, dropped } = dedupe(rows, seen);
writeRows(out, kept);

const byIntent = kept.reduce((acc, r) => ({ ...acc, [r.intent]: (acc[r.intent] || 0) + 1 }), {});
console.log(`wrote ${kept.length} rows to ${out}`);
console.log(`by intent: ${JSON.stringify(byIntent)}`);
console.log(`requests: ${requests} (one per month, each covering every business day in it)`);
if (dropped.length) console.log(`dropped ${dropped.length} rows whose prompt already existed (${dropped[0].duplicateOf})`);
if (skipped.length) console.log(`skipped months: ${skipped.slice(0, 3).join('; ')}`);
if (rateLimited) console.log(`RATE LIMITED: ${rateLimited} — rerun later`);
if (!kept.length) {
  console.error('no row was built: nothing here can be submitted as attested');
  process.exitCode = 1;
}
