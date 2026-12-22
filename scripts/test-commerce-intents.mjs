#!/usr/bin/env node
// Deterministic regression tests for the commerce/ops intents. No network: every
// case is a sentence a buyer or carrier would actually send.
import { parseWindows, analyzeDeliveryWindow } from '../src/intelligence/final-h-verify.mjs';
import { verifyDeliveryWindow, verifyReturnPolicy } from '../src/intelligence/catalog-domination-intents.mjs';
import { parsePenaltyTermsFromText } from '../src/intelligence/contract-obligations.mjs';
import { academicSearchTerms } from '../src/intelligence/catalog-expansion-intents.mjs';

let pass = 0;
function ok(cond, label) {
  if (!cond) { console.error(`FAIL  ${label}`); process.exit(1); }
  pass += 1;
  console.log(`PASS  ${label}`);
}

// An ISO date must never be read as a clock range.
ok(parseWindows('scheduled for 2026-12-22').length === 0, 'an ISO date is not a time window');
ok(parseWindows('on 2026-12-22 between 9am and 12pm').length === 1, 'a real window beside a date is still found');
const w = parseWindows('on 2026-12-22 between 9am and 12pm')[0];
ok(w.start === 540 && w.end === 720, 'the window is 09:00 to 12:00');

const inside = await verifyDeliveryWindow({ query: 'Order 123 shipped via FedEx scheduled for 2026-12-22 between 9am and 12pm; delivered 2026-12-22 10:30am.' });
ok(inside.verdict === 'Within window', `a delivery inside the window is inside (${inside.verdict})`);
ok(inside.within_window === true, 'within_window is true');
ok(inside.order_id === '123', 'a three-digit order id is captured');
ok(inside.windows.length === 1 && inside.windows[0] === '9:00 AM–12:00 PM', 'exactly one window is reported, not a date artefact');

const outside = await verifyDeliveryWindow({ query: 'Order 123 shipped via FedEx scheduled for 2026-12-22 between 9am and 12pm; delivered 2026-12-22 1:30pm.' });
ok(outside.verdict === 'Outside window', `a late delivery is outside (${outside.verdict})`);
ok(outside.within_window === false, 'within_window is false');
ok(/90 minutes after the window closes/.test(outside.summary), 'the lateness is quantified in the answer');

const noWindow = await verifyDeliveryWindow({ query: 'Order 123 shipped via FedEx; delivered 2026-12-22 10:30am.' });
ok(/no window|No window/i.test(`${noWindow.verdict} ${noWindow.summary}`), 'a delivery with no stated window is not scored against one');
ok(noWindow.within_window === null || noWindow.within_window === undefined, 'no window means no adherence claim');

const windowOnly = await verifyDeliveryWindow({ query: 'Order 456 scheduled for 2026-12-22 between 2pm and 5pm via UPS.' });
ok(windowOnly.verdict === 'Window stated', 'a window without a delivery is reported as stated, not judged');
ok(windowOnly.carrier === 'UPS', 'the carrier is read from the text');

const eligible = await verifyReturnPolicy({ query: 'Bought on 2026-12-01, returning 2026-12-20, retailer policy 30 days.' });
ok(eligible.verdict === 'Eligible', `a return inside the window is eligible (${eligible.verdict})`);
ok(eligible.elapsed_days === 19, `days elapsed are counted from the purchase date (${eligible.elapsed_days})`);

const expired = await verifyReturnPolicy({ query: 'Bought on 2026-01-01, returning 2026-12-20, retailer policy 30 days.' });
ok(/expired|outside|not eligible/i.test(`${expired.verdict} ${expired.summary}`), `a late return is not eligible (${expired.verdict})`);

const missing = await verifyReturnPolicy({ query: 'Can I return it?' });
ok(missing.verdict === 'insufficient_return_detail' && missing.eligible === null && /not stated/i.test(missing.summary), 'a question with no dates abstains with the uncertainty named, not a yes');

// The window is a premise of the question. Reading only "N-day return" meant a policy stated any
// other way was replaced with an assumed 30 days, and 20 days against a 14-day policy came back
// eligible — a wrong answer, not a vague one.
const stated = [
  ['Bought 10 days ago under a 30-day return policy', 30, true],
  ['Can I return an item bought 20 days ago? The policy allows 14 days.', 14, false],
  ['Purchased 45 days ago with a 30-day window', 30, false],
  ['Item delivered 5 days ago, returns accepted within 14 days', 14, true],
  ['Bought 40 days ago, 21 days to return', 21, false]
];
for (const [query, windowDays, expected] of stated) {
  const r = await verifyReturnPolicy({ query });
  ok(r.window_days === windowDays, `the stated window is read from "${query.slice(0, 34)}..." (${r.window_days})`);
  ok(r.eligible === expected, `eligibility against that window is ${expected} (${r.eligible})`);
}

// --- penalty terms read from prose ---------------------------------------------------------
// The structured route needs ?principal=&rate_pct=&days_overdue=; a question that states the
// same terms in words must reach the same arithmetic, and a rate with no period must not be
// annualised by guesswork.
const weekly = parsePenaltyTermsFromText('What is the penalty for 20 days delay on a 500000 USD contract at 1 percent per week?');
ok(weekly && weekly.principal === 500000, `the principal is read from the question (${weekly?.principal})`);
ok(weekly && weekly.rate_pct_pa === 52, `a weekly rate is annualised (${weekly?.rate_pct_pa}% p.a.)`);
ok(weekly && weekly.days === 20, `the delay is read in days (${weekly?.days})`);

const inWeeks = parsePenaltyTermsFromText('Contract value USD 2,400,000, rate 0.5% per week, 7 weeks delayed.');
ok(inWeeks && inWeeks.days === 49, `a delay stated in weeks becomes days (${inWeeks?.days})`);

const monthly = parsePenaltyTermsFromText('Penalty on a $50,000 invoice at 1.5% per month, 45 days overdue.');
ok(monthly && monthly.rate_pct_pa === 18 && monthly.days === 45, `a monthly rate is annualised and the days kept (${monthly?.rate_pct_pa}% p.a., ${monthly?.days} days)`);

const noPeriod = parsePenaltyTermsFromText('A 2% penalty applies to 500000 USD after 30 days delay.');
ok(noPeriod === null, 'a rate with no stated period is refused, not annualised by guesswork');
ok(parsePenaltyTermsFromText('Is this contract compliant?') === null, 'a question with no figures yields no terms');

// --- an instruction is not a search term ---------------------------------------------------
ok(academicSearchTerms('Find papers on CRISPR gene editing') === 'CRISPR gene editing', 'the request framing is stripped before searching');
ok(academicSearchTerms('What papers exist about quantum error correction?') === 'quantum error correction', 'an alternate framing is stripped too');
ok(academicSearchTerms('transformer attention mechanism') === 'transformer attention mechanism', 'a bare query is left alone');

console.log(`\n${pass}/${pass} commerce intent assertions passed`);
