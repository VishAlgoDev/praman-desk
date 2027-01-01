/**
 * Prompt wording for the FX preference pairs.
 *
 * The first five waves used one sentence for every CURRENCY_EXCHANGE_CONVERT row, with only the
 * currency code and the date changing. Devnode rejected 26 of them as near duplicates, and the
 * measurement in scripts/check-fx-prompt-diversity.mjs shows why: those prompts average 0.80 word
 * set overlap with each other, so a detector is right to call them the same prompt with a different
 * date. More rows from that template would draw more of the same rejection.
 *
 * So the wording is drawn from a pool, and the amount varies too, which moves both the sentence and
 * the arithmetic. Selection is a stable hash of the row's own keys, so rebuilding a batch reproduces
 * the same prompts. `--phrase-set legacy` restores the old single sentence for anyone reproducing an
 * already uploaded file.
 */

export const FX_LEGACY_PHRASINGS = {
  convert: ['Convert {amount} {base} to {quote} using the ECB reference rate published for {date}.'],
  rate: ['What was the ECB reference rate for {base} to {quote} on {date}?']
};

export const FX_CONVERT_PHRASINGS = [
  'Convert {amount} {base} to {quote} using the ECB reference rate published for {date}.',
  'How many {quote} does {amount} {base} buy at the ECB reference rate on {date}?',
  'At the ECB reference rate for {date}, what is {amount} {base} worth in {quote}?',
  'Using the ECB reference rate of {date}, convert {amount} {base} into {quote}.',
  '{amount} {base} in {quote} on {date}, at the ECB reference rate.',
  'What is {amount} {base} in {quote} on {date} at the ECB reference rate?',
  'Take the ECB reference rate for {date} and say what {amount} {base} comes to in {quote}.',
  'If I exchange {amount} {base} at the ECB reference rate published on {date}, how many {quote} do I get?',
  'ECB reference rate for {base} to {quote} on {date}: what does {amount} {base} convert to?',
  'Give me the {quote} value of {amount} {base} on {date} at the ECB reference rate.',
  'On {date}, what is {amount} {base} converted to {quote} at the ECB reference rate?',
  'State the {quote} amount for {amount} {base} on {date} using the ECB reference rate.'
];

export const FX_RATE_PHRASINGS = [
  'What was the ECB reference rate for {base} to {quote} on {date}?',
  'ECB reference rate for {base} against {quote} on {date}?',
  'Quote the ECB reference rate for {base} to {quote} on {date}.',
  'On {date}, what did the ECB publish as the reference rate for {base} to {quote}?',
  'How many {quote} was one {base} worth on {date} at the ECB reference rate?',
  'State the ECB reference rate for {base} to {quote} on {date}.'
];

// Amounts are round, small and varied so the arithmetic in the answer differs between rows as well
// as the wording. None of them is so large that the conversion needs more than six decimals.
export const FX_AMOUNTS = [1000, 250, 5000, 750, 2000, 100, 10000, 400, 1500, 300, 2500, 125];

/** FNV-1a, so the same row keys always pick the same wording on any machine. */
function hash(seed) {
  let h = 0x811c9dc5;
  const text = String(seed);
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const fill = (template, slots) => template.replace(/\{(\w+)\}/g, (_, k) => String(slots[k] ?? ''));

/** The amount used by a conversion row, stable for a given date and currency pair. */
export function fxAmount(seed) {
  return FX_AMOUNTS[hash(`amount|${seed}`) % FX_AMOUNTS.length];
}

/**
 * The prompt for one row. `intent` picks the pool: the three single pair intents ask for a rate, the
 * generic intent asks for a conversion.
 */
export function fxPrompt({ intent, base, quote, date, amount, phraseSet = 'diverse' }) {
  const converting = intent === 'CURRENCY_EXCHANGE_CONVERT';
  const pool = phraseSet === 'legacy'
    ? (converting ? FX_LEGACY_PHRASINGS.convert : FX_LEGACY_PHRASINGS.rate)
    : (converting ? FX_CONVERT_PHRASINGS : FX_RATE_PHRASINGS);
  const template = pool[hash(`${phraseSet}|${intent}|${base}|${quote}|${date}|${amount}`) % pool.length];
  return fill(template, { amount, base, quote, date });
}
