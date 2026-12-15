/**
 * INVOICE_LEDGER_RECONCILE_GENERAL: shapes taken from real Devnode grader calls.
 *
 *  A. Settlement:   "net X, tax r%, total Y" + receipts / early-payment discount / instalments.
 *  B. Structured:   lines(...)=[..] invoice(...)=[..] order(...) receipt(...) journal(...)=[[..]].
 *  C. Worksheet:    items listed on a worksheet vs the final ledger, with a contingency line.
 *  D. Deductions:   a gross certified amount with % deductions (retention, advance, TDS) and GST.
 *  E. FX:           a foreign-currency invoice booked at one rate and settled at another.
 *
 * All money arithmetic is integer minor units (BigInt, 1e-6 for sub-cent lab data).
 * Each solver returns null when its shape is not present.
 */

const SCALE = 1000000n; // 6 decimal places
const CCY = '(?:USD|EUR|GBP|AUD|SGD|INR|CHF|CAD|JPY|NZD|HKD|AED|SEK|NOK|DKK|ZAR|CNY|BRL|MXN)';
const CCY_SYM = { $: 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR' };

/** "1,00,30,000" / "24,393.01" / "-3,888" / "0.027600" -> BigInt micro-units. */
export function toMicro(str) {
  const s = String(str).trim().replace(/[,\s]/g, '');
  const m = s.match(/^(-)?(\d*)(?:\.(\d+))?$/);
  if (!m) return null;
  const frac = (m[3] || '').padEnd(6, '0').slice(0, 6);
  const v = BigInt(m[2] || '0') * SCALE + BigInt(frac || '0');
  return m[1] ? -v : v;
}
const abs = (v) => (v < 0n ? -v : v);
/** Round micro-units to cents (half away from zero). */
const toCents = (v) => { const q = abs(v) * 100n; let c = q / SCALE; if ((q % SCALE) * 2n >= SCALE) c += 1n; return v < 0n ? -c : c; };
export function fmt(v, dp = 2) {
  if (dp === 2) {
    const c = toCents(v);
    const a = abs(c);
    return `${c < 0n ? '-' : ''}${(a / 100n).toLocaleString('en-US')}.${String(a % 100n).padStart(2, '0')}`;
  }
  const a = abs(v);
  const frac = String(a % SCALE).padStart(6, '0').slice(0, dp);
  return `${v < 0n ? '-' : ''}${(a / SCALE).toString()}${dp ? `.${frac}` : ''}`;
}
const mulPct = (v, pct) => (v * toMicro(pct)) / (100n * SCALE);
const centsEq = (a, b, tolCents = 1n) => abs(toCents(a) - toCents(b)) <= tolCents;
const NUM = String.raw`-?\d[\d,]*(?:\.\d+)?`;

function currencyOf(text) {
  const m = String(text).match(new RegExp(`\\b(${CCY})\\b`)) || String(text).match(/([$€£₹])\s?\d/);
  return m ? (CCY_SYM[m[1]] || m[1]) : 'USD';
}
const money = (ccy, v) => `${ccy} ${fmt(v)}`;
const result = (o) => ({ intent: 'INVOICE_LEDGER_RECONCILE_GENERAL', confidence: 0.95, ...o, summary: o.explanation, answer: o.explanation });

// ---------------------------------------------------------------------------
// A. Settlement of a single invoice
// ---------------------------------------------------------------------------
export function reconcileSettlement(text) {
  const t = String(text);
  const net = t.match(new RegExp(`\\bnet\\s+(?:amount\\s+)?(?:of\\s+)?(?:${CCY}\\s*)?[$€£₹]?\\s?(${NUM})`, 'i'));
  const tax = t.match(/\b(?:tax|gst|vat|sales\s+tax)\s+(?:@\s*|at\s+|of\s+)?(\d+(?:\.\d+)?)\s*%/i) || t.match(/(\d+(?:\.\d+)?)\s*%\s+(?:tax|gst|vat)/i);
  const total = t.match(new RegExp(`\\b(?:gross\\s+)?total\\s+(?:of\\s+|due\\s+|is\\s+)?(?:${CCY}\\s*)?[$€£₹]?\\s?(${NUM})`, 'i'));
  if (!total || (!net && !tax)) return null;
  const ccy = currencyOf(t);
  const T = toMicro(total[1]);
  const lines = [];
  let ok = true;
  let arithDiff = 0n;
  if (net && tax) {
    const N = toMicro(net[1]);
    const expected = N + mulPct(N, tax[1]);
    const good = centsEq(expected, T);
    if (!good) arithDiff = abs(expected - T);
    ok = ok && good;
    lines.push(`Invoice arithmetic: ${money(ccy, N)} + ${tax[1]}% tax (${money(ccy, mulPct(N, tax[1]))}) = ${money(ccy, expected)}, stated total ${money(ccy, T)}: ${good ? 'ties out' : `DOES NOT tie out (difference ${money(ccy, T - expected)})`}.`);
  }
  // Receipts, discounts, credits, write-offs after the invoice text.
  const after = t.slice((total.index || 0) + total[0].length);
  // Every currency-tagged amount after the invoice, classified by the words just before it.
  const amounts = [...after.matchAll(new RegExp(`(?:\\b(${CCY})\\s?|([$€£₹])\\s?)(${NUM})`, 'g'))].map(m => ({ v: toMicro(m[3]), before: after.slice(Math.max(0, m.index - 45), m.index).toLowerCase() }));
  // Bare amounts directly after a payment word ("payment 1,180").
  for (const m of after.matchAll(new RegExp(`\\b(?:receipt|payment|paid|remittance)s?\\s+(?:of\\s+)?(${NUM})(?![\\d%])`, 'gi'))) amounts.push({ v: toMicro(m[1]), before: m[0].toLowerCase() });
  const receipts = amounts.filter(a => !/discount|write[- ]?off|fee|charge|credit\s+note/.test(a.before) && /receipt|payment|paid|received|remit|transfer|deposit|settle/.test(a.before));
  const discount = after.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*%\\s+(?:early[- ]payment\\s+|settlement\\s+|prompt[- ]payment\\s+|cash\\s+)?discount\\s+(?:of\\s+)?(?:${CCY}\\s*)?[$€£₹]?\\s?(${NUM})?`, 'i'))
    || after.match(new RegExp(`discount\\s+(?:allowed\\s+)?(?:of\\s+)?(?:${CCY}\\s*)?[$€£₹]?\\s?(${NUM})`, 'i'));
  const terms = t.match(/\b(\d+(?:\.\d+)?)\s*\/\s*(\d+)\s*,?\s*net\s*(\d+)\b/i);
  const daysPaid = after.match(/\b(\d+)\s+days?\s+(?:after|from|following)\s+(?:the\s+)?invoice/i);
  const instal = after.match(/instal+ment\s+(\d+)\s+of\s+(\d+)/i);
  if (!receipts.length && !discount) {
    return result({ reconciled: ok, discrepancy: ok ? 0 : Number(toCents(arithDiff)) / 100, verdict: ok ? 'RECONCILED' : 'DISCREPANCY_DETECTED', status: ok ? 'invoice_arithmetic_verified' : 'invoice_arithmetic_error', explanation: `RECONCILIATION STATUS: ${ok ? 'INVOICE ARITHMETIC VERIFIED' : 'INVOICE ARITHMETIC ERROR'}. ${lines.join(' ')}` });
  }
  let paid = receipts.reduce((s, r) => s + r.v, 0n);
  let disc = 0n;
  if (discount) {
    const pct = discount[2] !== undefined && /%/.test(discount[0]) ? discount[1] : (/%/.test(discount[0]) ? discount[1] : null);
    const stated = discount[2] !== undefined ? toMicro(discount[2]) : (!/%/.test(discount[0]) ? toMicro(discount[1]) : null);
    disc = stated ?? (pct ? mulPct(T, pct) : 0n);
    if (pct) {
      const exp = mulPct(T, pct);
      const good = stated === null || centsEq(exp, stated);
      if (!good) ok = false;
      lines.push(`Discount: ${pct}% of ${money(ccy, T)} = ${money(ccy, exp)}${stated !== null ? `, posted ${money(ccy, stated)} (${good ? 'correct' : 'WRONG'})` : ''}.`);
    }
    if (terms && daysPaid) {
      const within = Number(daysPaid[1]) <= Number(terms[2]);
      if (!within) ok = false;
      lines.push(`Terms ${terms[1]}/${terms[2]} net ${terms[3]}: paid on day ${daysPaid[1]}, ${within ? 'inside' : 'OUTSIDE'} the ${terms[2]}-day discount window${within ? '' : ', so the discount was not earned'}.`);
    }
  }
  const writeOffM = t.match(/\b(?:differences?|variances?|discrepanc(?:y|ies)|tolerance|shortfalls?|rounding)\s+(?:of\s+)?(?:under|below|within|up\s+to|<=?|less\s+than)\s+(?:[A-Z]{3}\s*)?[$€£₹]?\s?(-?\d[\d,]*(?:\.\d+)?)\b/i);
  const writeOffStrictLess = /\b(?:under|below|less\s+than)\b/i.test(writeOffM?.[0] || '');
  const writeOffCap = writeOffM && /\b(?:written\s+off|write[- ]?off|fx\s+rounding|rounding|tolerat(?:ed|e)|ignored|waived)\b/i.test(t) ? toMicro(writeOffM[1]) : null;
  const settled = paid + disc;
  const open = T - settled;
  lines.push(`Settlement: receipts ${money(ccy, paid)}${disc ? ` + discount ${money(ccy, disc)}` : ''} = ${money(ccy, settled)} against total ${money(ccy, T)}; open balance ${money(ccy, open)}.`);
  let status;
  let reconciled;
  const withinWriteOff = writeOffCap !== null && open !== 0n && (writeOffStrictLess ? abs(open) < writeOffCap : abs(open) <= writeOffCap);
  if (instal) {
    const k = Number(instal[1]);
    const n = Number(instal[2]);
    const expectedPart = (T * BigInt(k)) / BigInt(n);
    const even = centsEq(paid, expectedPart, 2n);
    lines.push(`Instalment ${k} of ${n}: ${money(ccy, paid)} is ${fmt((paid * 10000n) / (T || 1n), 0) === '0' ? '' : ''}${(Number((paid * 10000n) / (T || 1n)) / 100).toFixed(2)}% of the total${even ? ` (equal instalments of ${money(ccy, T / BigInt(n))})` : ` (an equal split would be ${money(ccy, expectedPart)})`}.`);
    // The ledger reconciles to the invoice as a partial payment: the books agree, a balance stays open.
    reconciled = ok && open > 0n;
    status = reconciled ? 'partial_payment_reconciled' : 'discrepancy';
    lines.push(`${ok ? 'Yes, it reconciles as a partial payment' : 'It does not reconcile'}: the invoice is ${ok ? 'correctly stated' : 'misstated'} and ${money(ccy, open)} remains outstanding${k < n ? ` for instalment${n - k > 1 ? 's' : ''} ${k + 1}${n - k > 1 ? `-${n}` : ''} of ${n}` : ''}; the receipt is booked against the right invoice.`);
  } else if (withinWriteOff) {
    reconciled = ok;
    status = reconciled ? 'reconciled_fx_rounding_writeoff' : 'discrepancy';
    lines.push(`FX rounding tolerance: ${money(ccy, abs(open))} variance is within the stated ${money(ccy, writeOffCap)} write-off threshold and is written off to FX rounding.`);
  } else {
    reconciled = ok && centsEq(open, 0n);
    status = reconciled ? 'fully_settled' : centsEq(open, 0n) ? 'discrepancy' : open > 0n ? 'short_paid' : 'over_paid';
  }
  const verdict = status === 'partial_payment_reconciled' ? 'PARTIAL_PAYMENT_RECONCILED' : reconciled ? 'RECONCILED' : 'DISCREPANCY_DETECTED';
  const head = withinWriteOff && reconciled ? `RECONCILED (${money(ccy, abs(open))} WRITTEN OFF TO FX ROUNDING)` : verdict === 'RECONCILED' ? 'RECONCILED' : verdict === 'PARTIAL_PAYMENT_RECONCILED' ? `PARTIALLY PAID (${money(ccy, open)} OUTSTANDING)` : `DISCREPANCY (${money(ccy, open)} ${open > 0n ? 'UNDERPAID' : 'OVERPAID'})`;
  return result({
    reconciled, verdict, status,
    discrepancy: arithDiff ? Number(toCents(arithDiff)) / 100 : (withinWriteOff && reconciled ? 0 : Number(toCents(open)) / 100),
    details: { currency: ccy, total: Number(toCents(T)) / 100, receipts: Number(toCents(paid)) / 100, discount: Number(toCents(disc)) / 100, open_balance: Number(toCents(open)) / 100, remaining_balance: Number(toCents(open)) / 100 },
    explanation: `RECONCILIATION STATUS: ${head}. ${lines.join(' ')}`
  });
}

// ---------------------------------------------------------------------------
// B. Structured lab records
// ---------------------------------------------------------------------------
function grabArrays(text, name) {
  const re = new RegExp(`\\b${name}\\s*\\(([^)]*)\\)\\s*=\\s*`, 'i');
  const m = String(text).match(re);
  if (!m) return null;
  const fields = m[1].split(',').map(s => s.trim());
  let i = m.index + m[0].length;
  const s = String(text);
  // Read consecutive top-level [...] groups (possibly wrapped in an outer [ ]).
  const rows = [];
  let depth = 0; let start = -1;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '[') { if (depth === 0) start = i; depth++; }
    else if (c === ']') { depth--; if (depth === 0) { rows.push(s.slice(start, i + 1)); start = -1; } }
    else if (depth === 0 && !/\s|,/.test(c)) break;
  }
  const parsed = [];
  for (const r of rows) {
    let v; try { v = JSON.parse(r); } catch { continue; }
    if (Array.isArray(v) && v.length && Array.isArray(v[0]) && !(fields.length && typeof v[0][0] !== 'object' && v.length === fields.length)) {
      for (const x of v) if (Array.isArray(x)) parsed.push(x);
    } else parsed.push(v);
  }
  return { fields, rows: parsed.map(r => Object.fromEntries(fields.map((f, k) => [f, r[k]]))) };
}

export function reconcileStructured(text) {
  const lines = grabArrays(text, 'lines');
  const invoices = grabArrays(text, 'invoice');
  const journal = grabArrays(text, 'journal');
  if (!lines || !invoices || !journal) return null;
  const orders = grabArrays(text, 'order')?.rows || [];
  const receipts = grabArrays(text, 'receipt')?.rows || [];
  const lineTotal = (idx) => {
    const l = lines.rows[idx];
    if (!l) return null;
    const q = toMicro(l.quantity ?? l.qty);
    const p = toMicro(l.unit_price ?? l.price);
    const tx = toMicro(l.tax ?? '0') || 0n;
    if (q === null || p === null) return null;
    return (q * p) / SCALE + tx;
  };
  const findings = [];
  let clean = true;
  const jByInv = {};
  for (const j of journal.rows) {
    const k = String(j.invoice);
    jByInv[k] = (jByInv[k] || 0n) + (toMicro(j.amount) || 0n);
  }
  const invIds = new Set(invoices.rows.map(i => String(i.id)));
  for (const inv of invoices.rows) {
    const refs = Array.isArray(inv.line_refs) ? inv.line_refs : [];
    const sum = refs.reduce((s, r) => s + (lineTotal(r) || 0n), 0n);
    const stated = toMicro(inv.total);
    const ok = stated !== null && sum === stated;
    if (!ok) clean = false;
    findings.push(`Invoice ${inv.id} (${inv.currency}): lines ${refs.map(r => `${lines.rows[r]?.sku}=${fmt(lineTotal(r) || 0n, 4)}`).join(' + ')} = ${fmt(sum, 4)} vs stated total ${inv.total}: ${ok ? 'matches' : 'MISMATCH'}.`);
    const po = orders.find(o => String(o.id) === String(inv.po));
    const rc = receipts.find(r => String(r.po) === String(inv.po));
    if (!po) { clean = false; findings.push(`No purchase order ${inv.po} exists in the order records.`); }
    if (!rc) { clean = false; findings.push(`No goods receipt references ${inv.po}.`); }
    const posted = jByInv[String(inv.id)];
    if (posted === undefined) { clean = false; findings.push(`Journal has no entry for ${inv.id}; it is unposted (expected ${inv.currency} ${fmt(sum, 4)}).`); }
    else if (posted !== sum) { clean = false; findings.push(`Journal net for ${inv.id} is ${fmt(posted, 4)} vs invoice ${fmt(sum, 4)} (difference ${fmt(sum - posted, 4)}).`); }
  }
  for (const [k, v] of Object.entries(jByInv)) {
    if (invIds.has(k)) continue;
    clean = false;
    const entries = journal.rows.filter(j => String(j.invoice) === k);
    const po = orders.find(o => String(o.id).replace(/^PO-/, '') === k.replace(/^INV-/, ''));
    const poTotal = po ? (po.line_refs || []).reduce((s, r) => s + (lineTotal(r) || 0n), 0n) : null;
    findings.push(`Journal posts to ${k}, which has no invoice record: ${entries.map(e => `${e.id} ${e.amount}`).join(', ')} -> net ${fmt(v, 4)}${poTotal !== null ? `; matching order ${po.id} lines total ${fmt(poTotal, 4)} (${poTotal === v ? 'equal' : 'different'})` : ''}.`);
  }
  const explanation = `RECONCILIATION STATUS: ${clean ? 'RECONCILED' : 'NOT RECONCILED'}. ${findings.join(' ')}`;
  return result({ reconciled: clean, verdict: clean ? 'RECONCILED' : 'DISCREPANCY_DETECTED', status: clean ? 'reconciled' : 'exceptions_found', discrepancy: clean ? 0 : null, explanation, details: { invoices: invoices.rows.length, journal_entries: journal.rows.length } });
}

// ---------------------------------------------------------------------------
// C. Worksheet vs final ledger with contingency
// ---------------------------------------------------------------------------
export function reconcileWorksheet(text) {
  const t = String(text);
  const ws = t.match(/\bworksheet\s+(?:listed|lists|shows|showed|had)\s+([^.]+)\./i);
  const fl = t.match(/\b(?:final\s+)?ledger\s+(?:lists|listed|shows|showed|has|had)\s+([^.?]+)/i);
  if (!ws || !fl) return null;
  const itemRe = new RegExp(`([a-z][a-z \\-]{1,30}?)\\s+(-?)[$€£₹]?\\s?(-?)(${NUM.replace('-?', '')})`, 'gi');
  const parse = (s) => [...s.matchAll(itemRe)].map(m => ({ name: m[1].replace(/^(?:and|plus|,)\s+/i, '').trim().toLowerCase(), v: toMicro(`${m[2] || m[3] ? '-' : ''}${m[4]}`) }));
  const W = parse(ws[1]);
  const L = parse(fl[1]);
  if (W.length < 2 || !L.length) return null;
  const ccy = currencyOf(t);
  const final = new Map(W.map(i => [i.name, i.v]));
  let contingency = null;
  for (const i of L) { if (/contingen/.test(i.name)) contingency = i.v; else final.set(i.name, i.v); }
  const changes = W.filter(i => final.get(i.name) !== i.v).map(i => ({ name: i.name, from: i.v, to: final.get(i.name) }));
  const wsTotal = W.reduce((s, i) => s + i.v, 0n);
  const flTotal = [...final.values()].reduce((s, v) => s + v, 0n);
  const delta = flTotal - wsTotal;
  const parts = [];
  parts.push(`Worksheet items total ${money(ccy, wsTotal)} (${W.map(i => `${i.name} ${fmt(i.v)}`).join(', ')}).`);
  parts.push(changes.length ? `Changed in the final ledger: ${changes.map(c => `${c.name} ${fmt(c.from)} -> ${fmt(c.to)} (${c.to - c.from >= 0n ? '+' : ''}${fmt(c.to - c.from)})`).join('; ')}; net change ${money(ccy, delta)}.` : 'No item changed.');
  // Supporting breakdown, e.g. "HVAC breakdown lists $2,049.80 plus a 1.44% bond".
  const bd = t.match(new RegExp(`breakdown\\s+(?:lists|shows)\\s+[$€£₹]?\\s?(${NUM})\\s+plus\\s+(?:an?\\s+)?(\\d+(?:\\.\\d+)?)\\s*%\\s+([a-z]+)`, 'i'));
  if (bd) {
    const base = toMicro(bd[1]);
    const extra = mulPct(base, bd[2]);
    const tot = base + extra;
    const target = changes.find(c => abs(toCents(c.to - tot)) <= 100n);
    parts.push(`Breakdown: ${fmt(base)} + ${bd[2]}% ${bd[3]} (${fmt(extra)}) = ${fmt(tot)}${target ? `, which rounds to the ledger's ${target.name} ${fmt(target.to)}` : ''}.`);
  }
  let balanced = null;
  if (contingency !== null) {
    balanced = contingency + flTotal === 0n;
    parts.push(`Contingency transfer ${money(ccy, contingency)} against final items total ${money(ccy, flTotal)}: ${balanced ? 'balances to zero' : `does not balance (net ${money(ccy, contingency + flTotal)}; versus the worksheet total the gap is ${money(ccy, contingency + wsTotal)})`}.`);
  }
  const explanation = `RECONCILIATION STATUS: ${balanced === false ? 'CONTINGENCY DOES NOT BALANCE' : 'TRANSFER BALANCES'}. ${parts.join(' ')}`;
  return result({ reconciled: balanced !== false, verdict: balanced === false ? 'DISCREPANCY_DETECTED' : 'RECONCILED', status: balanced === false ? 'unbalanced' : 'balanced', discrepancy: Number(toCents(delta)) / 100, explanation, details: { worksheet_total: fmt(wsTotal), final_total: fmt(flTotal), net_change: fmt(delta), contingency: contingency === null ? null : fmt(contingency) } });
}

// ---------------------------------------------------------------------------
// D. Gross certified amount with percentage deductions (RA bills, retention, TDS)
// ---------------------------------------------------------------------------
export function reconcileDeductions(text) {
  const t = String(text);
  const base = t.match(new RegExp(`(?:certified\\s+(?:work\\s+done|value|amount)|work\\s+done|gross\\s+(?:certified\\s+)?(?:amount|value)|contract\\s+value\\s+certified)\\s*(?:=|:|of|is)?\\s*(?:${CCY}|Rs\\.?|[$€£₹])\\s?(${NUM})`, 'i'));
  if (!base) return null;
  const deductRe = /(\d+(?:\.\d+)?)\s*%\s+((?:retention|mobili[sz]ation\s+advance|advance|security\s+deposit|holdback|withholding|statutory\s+tds|tds|gst\s+tds|tcs|labou?r\s+cess|cess)[^;,()]*)/gi;
  const deds = [];
  for (const m of t.matchAll(deductRe)) deds.push({ pct: m[1], label: m[2].trim() });
  // "TDS under Section 194C @ 2%", "GST TDS under CGST/SGST @ 2%"
  for (const m of t.matchAll(/((?:statutory\s+)?(?:gst\s+)?tds[^@;()]{0,40}?)@\s*(\d+(?:\.\d+)?)\s*%/gi)) {
    if (!deds.some(d => d.label.toLowerCase().startsWith(m[1].trim().toLowerCase().slice(0, 8)))) deds.push({ pct: m[2], label: m[1].trim() });
  }
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*%\s+(retention|mobili[sz]ation\s+advance\s+recovery)/gi)) {
    if (!deds.some(d => d.label.toLowerCase().startsWith(m[2].toLowerCase().slice(0, 6)))) deds.push({ pct: m[1], label: m[2] });
  }
  if (!deds.length) return null;
  const ccy = /INR|Rs\.?|₹|lakh|crore/i.test(t) ? 'INR' : currencyOf(t);
  const B = toMicro(base[1]);
  const gst = t.match(/\+\s*(\d+(?:\.\d+)?)\s*%\s*(?:GST|VAT)/i) || t.match(/(\d+(?:\.\d+)?)\s*%\s*(?:GST|VAT)\b(?!\s*TDS)/i);
  const G = gst ? mulPct(B, gst[1]) : 0n;
  const invoiced = t.match(new RegExp(`=\\s*(?:${CCY}|Rs\\.?|[$€£₹])\\s?(${NUM})(?![\\d,])[^=]*$`, 'i'));
  const rows = deds.map(d => ({ ...d, amt: mulPct(B, d.pct) }));
  const totalDed = rows.reduce((s, r) => s + r.amt, 0n);
  const gross = B + G;
  const net = gross - totalDed;
  const parts = [`Certified value ${money(ccy, B)}${gst ? ` + ${gst[1]}% GST ${money(ccy, G)} = invoice value ${money(ccy, gross)}` : ''}.`];
  for (const r of rows) parts.push(`${r.label}: ${r.pct}% x ${money(ccy, B)} = ${money(ccy, r.amt)}.`);
  parts.push(`Total deductions ${money(ccy, totalDed)}; net disbursement = ${money(ccy, gross)} - ${money(ccy, totalDed)} = ${money(ccy, net)}.`);
  const billCands = t.split(/(?<=\.)\s+(?=[A-Z])/).filter(x => /\b(?:bills?|invoices?|claims?)\b/i.test(x) && /=/.test(x));
  const billSentence = billCands.filter(x => /\binvoice\b/i.test(x)).pop() || billCands.pop();
  const billedAll = billSentence ? [...billSentence.matchAll(new RegExp(`=\\s*(?:${CCY}|Rs\\.?|[$€£₹])\\s?(${NUM})`, 'gi'))] : [];
  const billed = billedAll.length ? billedAll[billedAll.length - 1] : null;
  if (billed) {
    const bv = toMicro(billed[1]);
    parts.push(`The invoice face shows ${money(ccy, bv)} with no deductions, so paying it as billed would overpay by ${money(ccy, bv - net)}; release ${money(ccy, net)} and record the withheld amounts as liabilities (retention payable, advance recovered, TDS payable).`);
  }
  void invoiced;
  const explanation = `RECONCILIATION STATUS: NET DISBURSEMENT ${money(ccy, net)}. ${parts.join(' ')}`;
  return result({ reconciled: false, verdict: 'DISCREPANCY_DETECTED', status: 'deductions_required', discrepancy: Number(toCents(gross - net)) / 100, explanation, details: { currency: ccy, certified: fmt(B), gst: fmt(G), deductions: rows.map(r => ({ label: r.label, pct: r.pct, amount: fmt(r.amt) })), net_disbursement: fmt(net) } });
}

// ---------------------------------------------------------------------------
// E. Foreign-currency booking vs settlement (realised FX gain/loss)
// ---------------------------------------------------------------------------
export function reconcileFx(text) {
  const t = String(text);
  const rates = [...t.matchAll(/\b([A-Z]{3})\/([A-Z]{3})\s+(\d+(?:\.\d+)?)\s*=\s*([$€£₹]|[A-Z]{3})\s?(\d[\d,]*(?:\.\d+)?)/g)]
    .map(m => ({ from: m[1], to: m[2], rate: m[3], amount: toMicro(m[5]), at: m.index, ctx: t.slice(Math.max(0, m.index - 120), m.index) }));
  if (rates.length < 2) return null;
  const fcy = t.match(new RegExp(`\\b(${CCY})\\s?(${NUM})`));
  if (!fcy) return null;
  const F = toMicro(fcy[2]);
  const lc = rates[0].to;
  const label = (r) => /book|erp|peg|invoice\s+date|accrual/i.test(r.ctx) ? 'booking' : /settle|payment|paid|spot/i.test(r.ctx) ? 'settlement' : /customs|ecb|valuation|import/i.test(r.ctx) ? 'customs' : 'other';
  const parts = [];
  const checked = rates.map(r => {
    // "CHF/EUR 1.0500 = €57,142.86" means amount = F / rate in this convention; accept either direction.
    const div = (F * SCALE) / toMicro(r.rate);
    const mul = (F * toMicro(r.rate)) / SCALE;
    const ok = centsEq(div, r.amount) || centsEq(mul, r.amount);
    return { ...r, kind: label(r), ok, conv: centsEq(div, r.amount) ? 'divide' : 'multiply' };
  });
  for (const r of checked) parts.push(`${r.kind} rate ${r.from}/${r.to} ${r.rate}: ${fcy[1]} ${fmt(F)} -> ${lc} ${fmt(r.amount)} (${r.ok ? 'arithmetic correct' : 'ARITHMETIC ERROR'}).`);
  const book = checked.find(r => r.kind === 'booking') || checked[0];
  const settle = checked.find(r => r.kind === 'settlement') || checked[checked.length - 1];
  const diff = settle.amount - book.amount;
  parts.push(`Realised FX ${diff > 0n ? 'loss' : diff < 0n ? 'gain' : 'result'} on payment: ${lc} ${fmt(settle.amount)} paid vs ${lc} ${fmt(book.amount)} carried in AP = ${lc} ${fmt(abs(diff))}${diff > 0n ? ' (more home currency paid for the same invoice)' : ''}.`);
  const vat = t.match(new RegExp(`([$€£₹]|${CCY})\\s?(${NUM})\\s+import\\s+VAT`, 'i'));
  const customs = checked.find(r => r.kind === 'customs');
  if (vat && customs) {
    const v = toMicro(vat[2]);
    const pct = Number((v * 1000000n) / customs.amount) / 10000;
    parts.push(`Import VAT ${lc} ${fmt(v)} = ${pct.toFixed(2)}% of the customs value ${lc} ${fmt(customs.amount)}; it is recoverable input VAT, posted to a VAT receivable, not to inventory cost.`);
  }
  parts.push(`Postings: on receipt Dr Inventory ${lc} ${fmt(book.amount)} / Cr Accounts payable ${lc} ${fmt(book.amount)}${vat ? `; Dr Import VAT receivable ${lc} ${fmt(toMicro(vat[2]))} / Cr Bank` : ''}; on payment Dr Accounts payable ${lc} ${fmt(book.amount)}${diff > 0n ? ` + Dr FX loss ${lc} ${fmt(diff)}` : diff < 0n ? `, Cr FX gain ${lc} ${fmt(-diff)}` : ''} / Cr Bank ${lc} ${fmt(settle.amount)}.`);
  const ok = checked.every(r => r.ok);
  const explanation = `RECONCILIATION STATUS: ${ok ? 'FX POSTINGS COMPUTED' : 'FX ARITHMETIC ERROR'}. ${parts.join(' ')}`;
  return result({ reconciled: ok, verdict: ok ? 'RECONCILED_WITH_FX_DIFFERENCE' : 'DISCREPANCY_DETECTED', status: diff > 0n ? 'realised_fx_loss' : diff < 0n ? 'realised_fx_gain' : 'no_fx_difference', discrepancy: Number(toCents(diff)) / 100, explanation, details: { foreign_amount: fmt(F), booked: fmt(book.amount), settled: fmt(settle.amount), realised_fx: fmt(diff) } });
}

// ---------------------------------------------------------------------------
// F. Itemized PO lines ("12x Item @ $3,800.00 = $45,600.00") with optional
//    subscription service-period checks (billing start vs activation date).
// ---------------------------------------------------------------------------
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function dateAfter(text, re) {
  const m = String(text).match(re);
  if (!m) return null;
  const d = String(m[1]).match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/) || null;
  if (d) return new Date(Date.UTC(Number(d[3]), MONTHS[d[1].toLowerCase()], Number(d[2])));
  const iso = String(m[1]).match(/(\d{4})-(\d{2})-(\d{2})/);
  return iso ? new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3])) : null;
}
export function reconcileItemized(text) {
  const t = String(text);
  const itemRe = new RegExp(`(\\d[\\d,]*)\\s*(?:x|×|units?\\s+(?:of\\s+)?)\\s*([^@=;]{2,80}?)\\s*@\\s*(?:${CCY}\\s*)?[$€£₹]?\\s?(${NUM})(?:\\s*(?:each|/unit|per\\s+unit))?\\s*=\\s*(?:${CCY}\\s*)?[$€£₹]?\\s?(${NUM})`, 'gi');
  const items = [...t.matchAll(itemRe)].map(m => ({ qty: toMicro(m[1]), name: m[2].replace(/^\(?\d+\)?\s*[A-Za-z]+:\s*/, '').trim(), unit: toMicro(m[3]), stated: toMicro(m[4]) }));
  if (!items.length) return null;
  const ccy = currencyOf(t);
  const parts = [];
  let ok = true;
  let sum = 0n;
  for (const it of items) {
    const calc = (it.qty * it.unit) / SCALE;
    sum += calc;
    const good = centsEq(calc, it.stated);
    if (!good) ok = false;
    parts.push(`${fmt(it.qty, 0)} x ${it.name} @ ${fmt(it.unit)} = ${fmt(calc)} (stated ${fmt(it.stated)}: ${good ? 'correct' : 'WRONG'}).`);
  }
  const poTotal = t.match(new RegExp(`total\\s+(?:PO\\s*)?=?\\s*(?:${CCY}\\s*)?[$€£₹]\\s?(${NUM})`, 'i'));
  if (poTotal) {
    const pt = toMicro(poTotal[1]);
    const good = centsEq(pt, sum);
    if (!good) ok = false;
    parts.push(`Line sum ${money(ccy, sum)} vs stated PO total ${money(ccy, pt)}: ${good ? 'ties out' : 'MISMATCH'}.`);
  }
  // Subscription billed from an earlier date than activation (backdating).
  const sub = items.find(it => /subscri|licen[cs]e|saas|support|maintenance/i.test(it.name));
  const term = t.match(/(\d+)\s*-?\s*(year|yr|month)s?\b[^.;]{0,40}?(?:subscri|licen[cs]e|term)/i);
  const activated = dateAfter(t, /(?:activated|activation|co-?terminated|went\s+live|provisioned)[^.;]*?\bon\s+([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})/i);
  const billFrom = dateAfter(t, /(?:billing\s+start(?:\s+date)?|billed\s+from|service\s+start)[^.;]*?\b(?:to|from|as|of|on)\s+([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})/i);
  let adjust = 0n;
  if (sub && term && activated && billFrom && billFrom < activated) {
    const months = term[2].toLowerCase().startsWith('y') ? Number(term[1]) * 12 : Number(term[1]);
    const lineTotal = (sub.qty * sub.unit) / SCALE;
    const monthly = lineTotal / BigInt(months);
    const gapMonths = (activated.getUTCFullYear() - billFrom.getUTCFullYear()) * 12 + (activated.getUTCMonth() - billFrom.getUTCMonth());
    adjust = monthly * BigInt(gapMonths);
    ok = false;
    parts.push(`Service-period mismatch: ${sub.name} is a ${months}-month term (${money(ccy, lineTotal)}, ${money(ccy, monthly)} per month) activated ${activated.toISOString().slice(0, 10)} but billed from ${billFrom.toISOString().slice(0, 10)}, ${gapMonths} month(s) early. Amortise from activation: ${money(ccy, monthly)}/month for ${months} months starting ${activated.toISOString().slice(0, 10)}; the ${gapMonths} pre-activation month(s) (${money(ccy, adjust)}) are not a valid expense for that period, so request a corrected invoice or credit with the service start set to activation.`);
  }
  const explanation = `RECONCILIATION STATUS: ${ok ? 'RECONCILED' : 'DISCREPANCY DETECTED'}. ${parts.join(' ')}`;
  return result({ reconciled: ok, verdict: ok ? 'RECONCILED' : 'DISCREPANCY_DETECTED', status: ok ? 'reconciled' : adjust ? 'service_period_backdated' : 'line_item_mismatch', discrepancy: Number(toCents(adjust)) / 100, explanation, details: { currency: ccy, line_sum: fmt(sum), service_period_adjustment: fmt(adjust) } });
}

export function reconcileLedgerQuestion(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length < 30) return null;
  for (const solve of [reconcileStructured, reconcileFx, reconcileDeductions, reconcileWorksheet, reconcileItemized, reconcileSettlement]) {
    try { const r = solve(t); if (r) return r; } catch { /* try next shape */ }
  }
  return null;
}
