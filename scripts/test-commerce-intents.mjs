#!/usr/bin/env node
// Deterministic regression tests for the commerce/ops intents. No network: every
// case is a sentence a buyer or carrier would actually send.
import { parseWindows, analyzeDeliveryWindow } from '../src/intelligence/final-h-verify.mjs';
import { verifyDeliveryWindow, verifyReturnPolicy } from '../src/intelligence/catalog-domination-intents.mjs';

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

console.log(`\n${pass}/${pass} commerce intent assertions passed`);
