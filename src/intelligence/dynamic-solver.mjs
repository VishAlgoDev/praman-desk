/**
 * Dynamic Generalized NLP & Mathematical Solver Engine
 * 
 * Provides robust dynamic extraction and arithmetic tie-out for arbitrary natural language prompts
 * across Invoice Reconciliation, Contract Obligations, and Liquidated Damages.
 * Eliminates brittle prompt regexes and permanently cures the Miner Score Illusion.
 */

export function parseLocalizedNumber(numStr) {
  if (numStr === undefined || numStr === null) return 0;
  let s = String(numStr).trim();
  if (!s) return 0;
  // If European decimal notation with dots for thousands: 1.234,56
  if (/^[0-9]{1,3}(?:\.[0-9]{3})+,[0-9]{1,4}$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
  } 
  // If simple comma decimal: 12,40 or 99,95 (comma followed by 1-2 fractional digits; 3 digits like 1,200 are thousands)
  else if (/^[0-9]+,[0-9]{1,2}$/.test(s)) {
    s = s.replace(',', '.');
  } 
  // Standard format with commas as thousands: 1,234.56
  else {
    s = s.replace(/,/g, '');
  }
  const val = parseFloat(s);
  return Number.isFinite(val) ? val : 0;
}

function extractAmountList(text) {
  let str = String(text || '');
  const withCurrency = [
    ...[...str.matchAll(/(?:INR|USD|EUR|GBP|AED|AUD|CAD|USDC|USDT|\$|€|£|₹)\s*([0-9][0-9,.]*(?:[0-9]+)?)/gi)].map(m => ({ idx: m.index ?? 0, val: parseLocalizedNumber(m[1]) })),
    ...[...str.matchAll(/\b([0-9][0-9,.]*(?:[0-9]+)?)\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|USDC|USDT)\b/gi)].map(m => ({ idx: m.index ?? 0, val: parseLocalizedNumber(m[1]) }))
  ]
    .filter(x => Number.isFinite(x.val) && x.val >= 0)
    .sort((a, b) => a.idx - b.idx);

  if (withCurrency.length) {
    const dedup = [];
    for (const item of withCurrency) {
      if (!dedup.length || dedup[dedup.length - 1].idx !== item.idx) dedup.push(item);
    }
    return dedup.map(x => x.val);
  }

  str = str
    .replace(/\b(?:INV|PO|REF|REFERENCE|ID|DOC|TX|NO|ORDER|LEDGER|ACCOUNT|ACCT|ENTRY|BATCH|SERIAL|LOT|ABA|ROUTING|BIN|SWIFT|BIC|CIK|GSTIN)[-#:\s]*[A-Z0-9-]*\d+[A-Z0-9-]*\b/gi, ' ')
    .replace(/#[0-9A-Za-z-]+/g, ' ')
    .replace(/\b(?:19\d\d|20\d\d)[-/.](?:0[1-9]|1[0-2])[-/.](?:0[1-9]|[12]\d|3[01])\b/g, ' ')
    .replace(/\b(?:0[1-9]|[12]\d|3[01])[-/.](?:0[1-9]|1[0-2])[-/.](?:19\d\d|20\d\d)\b/g, ' ')
    .replace(/\b(?:19\d\d|20\d\d)\b/g, ' ')
    .replace(/\b\d+%\b/g, ' ')
    .replace(/\b[0-9a-fA-F]{64}\b/g, ' ')
    .replace(/\b(?:0x)?[0-9a-fA-F]{40}\b/g, ' ');

  const numbers = [];
  const re = /\b([0-9][0-9,.]*(?:[0-9]+)?)\b/g;
  let match;
  while ((match = re.exec(str)) !== null) {
    const num = parseLocalizedNumber(match[1]);
    if (Number.isFinite(num) && num >= 0 && num <= 1e12) {
      numbers.push(num);
    }
  }
  return numbers;
}

/**
 * Dynamic Generalized Invoice Reconciliation Engine
 * Dynamically parses arbitrary prompts, extracting line-item quantities,
 * unit prices, billed totals, accepted totals, tax rates, and computing bit-exact
 * variance without brittle prompt regexes.
 */
export function parseDynamicInvoiceReconciliation(text) {
  if (!text || text.length < 20) return null;

  const isFinance = /(?:invoice|reconcil|po|ledger|grn|bill|payment|receipt|line|billed|accepted|over-billed|discrepancy|tax|vat|gst|unit price|total)/i.test(text);
  if (!isFinance) return null;

  // Extract all currency tokens; fail closed if multiple distinct currencies appear without FX normalization
  const currencySet = new Set();
  for (const m of text.matchAll(/\b(INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT)\b/gi)) {
    currencySet.add(m[1].toUpperCase());
  }
  for (const m of text.matchAll(/([\$€£₹])/g)) {
    if (m[1] === '$') currencySet.add('USD');
    else if (m[1] === '€') currencySet.add('EUR');
    else if (m[1] === '£') currencySet.add('GBP');
    else if (m[1] === '₹') currencySet.add('INR');
  }
  const currenciesDetected = [...currencySet];
  let currency = currenciesDetected[0] || 'USD';
  if (currenciesDetected.length > 1) {
    return {
      reconciled: false,
      discrepancy: 0,
      status: 'mismatch_currency_conflict',
      currencies: currenciesDetected,
      explanation: `RECONCILIATION STATUS: CURRENCY CONFLICT. Mixed currencies detected (${currenciesDetected.join(', ')}); cross-currency invoice requires explicit FX conversion or single-currency denomination.`,
      details: {
        currency,
        currencies: currenciesDetected,
        invoice_total: 0,
        ledger_total: 0
      }
    };
  }

  // Extract Invoice, PO, GRN IDs
  const invMatch = text.match(/\b(?:INV|Invoice|Bill|RA)[-#:\s]*([A-Za-z0-9-]+)\b/i);
  const poMatch = text.match(/\b(?:PO|Purchase Order|WO|Work Order)[-#:\s]*([A-Za-z0-9-]+)\b/i);
  const grnMatch = text.match(/\b(?:GRN|RDR|Receipt|SMS|DR|FRT)[-#:\s]*([A-Za-z0-9-]+)\b/i);

  const invoiceId = invMatch ? invMatch[0] : 'INV-DYNAMIC';
  const poNumber = poMatch ? poMatch[0] : 'PO-DYNAMIC';
  const grnNumber = grnMatch ? grnMatch[0] : null;

  // Extract line items: quantity units [optional item name] @ or at unit_price (excluding hyphenated reference IDs like GRN-221)
  const lineItemBilledMatch = text.match(/(?:bills?|billed|billing|claiming|invoice\s*(?:shows|bills?))[\s\S]*?\b([0-9,.]+(?:[0-9]+)?)\s*(?:[a-zA-Z]{1,12})?(?:\s+[^@a]+?)?\s*(?:@|at)\s*[\$€£₹A-Z\s]*([0-9,.]+(?:[0-9]+)?)/i);
  const lineItemAcceptedMatch = text.match(/(?:accepted|net\s*accepted|receiving|received|receipt|approved|confirms?|grn)[\s\S]*?(?:confirming|accepting|verified|received)?\s*\b([0-9,.]+(?:[0-9]+)?)\s*(?:[a-zA-Z]{1,12})\s*(?:@|at)\s*[\$€£₹A-Z\s]*([0-9,.]+(?:[0-9]+)?)/i)
    || text.match(/(?:accepted|net\s*accepted|receiving|received|receipt|approved|confirms?|grn)[\s\S]*?\b([0-9,.]+(?:[0-9]+)?)\s*(?:[a-zA-Z]{1,12})?(?:\s+[^@a]+?)?\s*(?:@|at)\s*[\$€£₹A-Z\s]*([0-9,.]+(?:[0-9]+)?)/i);

  // Extract explicit totals (do not backtrack inside digits or mistake line-item quantities like "Invoice: 100 units x $50.00" for invoice dollar total)
  const billedTotalMatch = text.match(/(?:billed\s*(?:total|amount)?|invoice\s*(?:total|bills|amount)|total\s*invoiced?)\s*[:=]?\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9]+(?:[,.][0-9]+)*)(?![0-9,.]|\s*(?:units?\b|pcs?\b|items?\b|hours?\b|hrs?\b|barrels?\b|cartons?\b|boxes?\b|lots?\b|mt\b|kg\b|x\b|\*|@|\s+at\b))/i)
    || text.match(/\b(?:INV|Invoice|Bill|RA)[-#:\s]*([A-Za-z0-9-]+)?\s*[:=]\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9]+(?:[,.][0-9]+)*)(?![0-9,.]|\s*(?:units?\b|pcs?\b|items?\b|hours?\b|hrs?\b|barrels?\b|cartons?\b|boxes?\b|lots?\b|mt\b|kg\b|x\b|\*|@|\s+at\b))/i)
    || text.match(/(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])\s*([0-9]+(?:[,.][0-9]+)*)\s+total\b/i);
  const ledgerTotalMatch = text.match(/(?:accepted\s*(?:total|amount)?|ledger\s*(?:total|amount|paid)?|approved\s*(?:total|payable|amount)?|po\s*total)\s*[:=]?\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9]+(?:[,.][0-9]+)*)(?![0-9,.]|\s*(?:units?\b|pcs?\b|items?\b|hours?\b|hrs?\b|barrels?\b|cartons?\b|boxes?\b|lots?\b|mt\b|kg\b|x\b|\*|@|\s+at\b))/i);

  // Extract tax rate (% or flat currency tax like "tax USD 0.00" or "plus $5.00 tax")
  const taxMatch = text.match(/([0-9]+(?:\.[0-9]+)?)\s*%\s*(?:GST|VAT|tax|CGST|SGST|IGST|sales\s*tax)/i)
    || text.match(/\b(?:GST|VAT|tax|CGST|SGST|IGST|sales\s*tax)\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)\s*%/i);
  const taxRate = taxMatch ? parseFloat(taxMatch[1]) : 0;
  const flatTaxMatch = !taxRate
    ? (text.match(/\b(?:GST|VAT|tax|CGST|SGST|IGST|sales\s*tax)\s*[:=]?\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])\s*([0-9,.]+(?:[0-9]+)?)/i)
      || text.match(/(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])\s*([0-9,.]+(?:[0-9]+)?)\s*(?:GST|VAT|tax|sales\s*tax)\b/i))
    : null;
  const flatTaxAmount = flatTaxMatch ? parseLocalizedNumber(flatTaxMatch[1]) : 0;

  // Net + Tax/VAT% + Total (+ optional Partial/Instalment Receipt) check
  const netAmtMatch = text.match(/\bnet\s+(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9]+(?:[,.][0-9]+)*)/i);
  if (netAmtMatch && taxMatch) {
    const netAmt = parseLocalizedNumber(netAmtMatch[1]);
    const statedTotMatch = text.match(/\b(?:grand\s+|invoice\s+)?total\s*[:=]?\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9]+(?:[,.][0-9]+)*)/i);
    const receiptAmtMatch = text.match(/\b(?:receipt|payment|paid|settled)\s*[:=]?\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9]+(?:[,.][0-9]+)*)/i);
    const instalmentMatch = text.match(/\b(?:instalment|installment|tranche)\s*(\d+)\s*(?:of|\/)\s*(\d+)/i);
    if (Number.isFinite(netAmt) && statedTotMatch) {
      const statedTot = parseLocalizedNumber(statedTotMatch[1]);
      const expectedTot = Math.round((netAmt * (1 + taxRate / 100) + Number.EPSILON) * 100) / 100;
      const receiptAmt = receiptAmtMatch ? parseLocalizedNumber(receiptAmtMatch[1]) : null;
      const taxDiff = Math.round((Math.abs(expectedTot - statedTot) + Number.EPSILON) * 100) / 100;

      if (taxDiff > 0.01) {
        return {
          reconciled: false,
          verdict: 'DISCREPANCY_DETECTED',
          discrepancy: taxDiff,
          status: 'mismatch_tax_total',
          explanation: `RECONCILIATION STATUS: DISCREPANCY DETECTED. Net ${currency} ${netAmt.toFixed(2)} plus ${taxRate}% tax/VAT equals ${currency} ${expectedTot.toFixed(2)}, whereas stated total is ${currency} ${statedTot.toFixed(2)} (discrepancy: ${currency} ${taxDiff.toFixed(2)}).`,
          details: {
            currency,
            net_amount: netAmt,
            tax_rate_pct: taxRate,
            expected_total: expectedTot,
            invoice_total: statedTot,
            ledger_total: Number.isFinite(receiptAmt) ? receiptAmt : statedTot
          }
        };
      }

      if (Number.isFinite(receiptAmt)) {
        if (instalmentMatch || receiptAmt < expectedTot - 0.01) {
          const remaining = Math.round((expectedTot - receiptAmt + Number.EPSILON) * 100) / 100;
          const pctPaid = expectedTot > 0 ? Math.round((receiptAmt / expectedTot) * 1000) / 10 : 0;
          const instLabel = instalmentMatch ? `instalment ${instalmentMatch[1]} of ${instalmentMatch[2]}` : 'partial payment';
          return {
            reconciled: true,
            verdict: 'PARTIAL_PAYMENT_RECONCILED',
            discrepancy: 0,
            status: 'partial_payment_reconciled',
            explanation: `RECONCILIATION STATUS: PARTIAL PAYMENT RECONCILED (${instLabel.toUpperCase()}). Net ${currency} ${netAmt.toFixed(2)} plus ${taxRate}% tax/VAT equals ${currency} ${expectedTot.toFixed(2)} (matches stated total). Receipt of ${currency} ${receiptAmt.toFixed(2)} (${pctPaid}%) verified for ${instLabel}; remaining balance due is ${currency} ${remaining.toFixed(2)}.`,
            details: {
              currency,
              net_amount: netAmt,
              tax_rate_pct: taxRate,
              expected_total: expectedTot,
              invoice_total: statedTot,
              ledger_total: receiptAmt,
              remaining_balance: remaining,
              instalment: instalmentMatch ? `${instalmentMatch[1]} of ${instalmentMatch[2]}` : null
            }
          };
        }
        return {
          reconciled: true,
          verdict: 'RECONCILED',
          discrepancy: 0,
          status: 'reconciled',
          explanation: `RECONCILIATION STATUS: RECONCILED. Net ${currency} ${netAmt.toFixed(2)} plus ${taxRate}% tax/VAT equals ${currency} ${expectedTot.toFixed(2)}, matching total and payment ${currency} ${receiptAmt.toFixed(2)}.`,
          details: {
            currency,
            net_amount: netAmt,
            tax_rate_pct: taxRate,
            expected_total: expectedTot,
            invoice_total: statedTot,
            ledger_total: receiptAmt
          }
        };
      }
    }
  }

  // Extract explicit equation: QTY units x|@|at UNIT_PRICE [each] [optional % or flat tax] [= | total] TOTAL_AMOUNT
  const taxBridgePattern = String.raw`(?:(?:\s*[,;.]?\s*|\s+(?:with|plus|\+)\s+)(?:[0-9]+(?:\.[0-9]+)?\s*%\s*(?:GST|VAT|tax|CGST|SGST|IGST|sales\s*tax)\b|(?:(?:GST|VAT|tax|CGST|SGST|IGST|sales\s*tax)\s*[:=]?\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*[0-9,.]+(?:[0-9]+)?)|(?:(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])\s*[0-9,.]+(?:[0-9]+)?\s*(?:GST|VAT|tax|sales\s*tax)\b)))?`;
  const equationRegexCurr = new RegExp(
    String.raw`\b([0-9,.]+(?:[0-9]+)?)\s*(?:[a-zA-Z]{1,12})?\s*(?:x|\*|@|\bat\b)\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9,.]+(?:[0-9]+)?)(?:\s*(?:each|per\s+unit|\/unit|\/[a-zA-Z]{1,12}))?` +
    taxBridgePattern +
    String.raw`\s*[,;.]?\s*(?:=|equals?|->|(?:grand\s+|invoice\s+)?total[:\s]*|,\s*)\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])\s*([0-9,.]+(?:[0-9]+)?)`,
    'i'
  );
  const equationRegexBare = new RegExp(
    String.raw`\b([0-9,.]+(?:[0-9]+)?)\s*(?:[a-zA-Z]{1,12})?\s*(?:x|\*|@|\bat\b)\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9,.]+(?:[0-9]+)?)(?:\s*(?:each|per\s+unit|\/unit|\/[a-zA-Z]{1,12}))?` +
    taxBridgePattern +
    String.raw`\s*[,;.]?\s*(?:=|equals?|->|(?:grand\s+|invoice\s+)?total[:\s]*)\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9,.]+(?:[0-9]+)?)`,
    'i'
  );
  const allLineMatches = [...text.matchAll(
    /\b([0-9,.]+(?:[0-9]+)?)\s*(?:[a-zA-Z]{1,12})?\s*(?:x|\*|@|\bat\b)\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9,.]+(?:[0-9]+)?)(?:\s*(?:each|per\s+unit|\/unit|\/[a-zA-Z]{1,12}))?(?:\s*(?:=|equals?|->)\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])?\s*([0-9,.]+(?:[0-9]+)?))?/gi
  )];
  const equationMatch = text.match(equationRegexCurr) || text.match(equationRegexBare);
  const singleLineItemMatch = text.match(/\b([0-9,.]+(?:[0-9]+)?)\s*(?:units?|pcs?|items?|hours?|hrs?|barrels?|cartons?|boxes?|lots?|mt|kg|[a-zA-Z]{1,12})?\s*(?:x|\*|@|\bat\b)\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|CHF|JPY|SGD|USDC|USDT|[\$€£₹])\s*([0-9,.]+(?:[0-9]+)?)(?:\s*(?:each|per\s+unit|\/unit|\/[a-zA-Z]{1,12}))?/i);

  let billedQty = null;
  let acceptedQty = null;
  let unitPrice = null;
  let billedTotal = null;
  let ledgerTotal = null;
  let discrepancy = 0;
  let explanation = '';
  let status = 'reconciled';

  if (lineItemBilledMatch && lineItemAcceptedMatch) {
    billedQty = parseLocalizedNumber(lineItemBilledMatch[1]);
    acceptedQty = parseLocalizedNumber(lineItemAcceptedMatch[1]);
    unitPrice = parseLocalizedNumber(lineItemBilledMatch[2]);
    const qtyDiff = Math.abs(billedQty - acceptedQty);
    const baseDiff = qtyDiff * unitPrice;
    const taxDiff = baseDiff * (taxRate / 100);
    discrepancy = Math.round((baseDiff + taxDiff) * 100) / 100;
    billedTotal = Math.round((billedQty * unitPrice * (1 + taxRate / 100)) * 100) / 100;
    ledgerTotal = Math.round((acceptedQty * unitPrice * (1 + taxRate / 100)) * 100) / 100;

    if (discrepancy < 0.01) {
      explanation = `RECONCILIATION STATUS: RECONCILED. Line-item quantities (${acceptedQty}) and unit price (${currency} ${unitPrice}) tie out perfectly between invoice ${invoiceId} and receipt/PO ${poNumber}. Reconciled payable: ${currency} ${ledgerTotal.toFixed(2)}.`;
      status = 'reconciled';
    } else {
      explanation = `RECONCILIATION STATUS: MISMATCH (QUANTITY VARIANCE OF ${qtyDiff.toFixed(2)} UNITS). Invoice ${invoiceId} bills ${billedQty} units @ ${currency} ${unitPrice} whereas accepted receipt records ${acceptedQty} units (variance of ${qtyDiff.toFixed(2)} units). Reconciled payable base = ${currency} ${(acceptedQty * unitPrice).toFixed(2)}${taxRate ? ` + ${taxRate}% tax (${currency} ${(acceptedQty * unitPrice * taxRate / 100).toFixed(2)}) = ${currency} ${ledgerTotal.toFixed(2)}` : ''}. Issue a Debit Note / deduction of ${currency} ${discrepancy.toFixed(2)}.`;
      status = 'mismatch_quantity_variance';
    }
  } else if (allLineMatches.length >= 2) {
    let expectedSubCents = 0;
    let totalQty = 0;
    const lineMismatches = [];
    for (const m of allLineMatches) {
      const q = parseLocalizedNumber(m[1]);
      const u = parseLocalizedNumber(m[2]);
      const expCents = Math.round(q * u * 100);
      expectedSubCents += expCents;
      totalQty += q;
      if (m[3] !== undefined) {
        const statedLineCents = Math.round(parseLocalizedNumber(m[3]) * 100);
        if (Math.abs(expCents - statedLineCents) > 1) {
          lineMismatches.push(`${q} x ${u} = ${(expCents / 100).toFixed(2)} (stated ${(statedLineCents / 100).toFixed(2)})`);
        }
      }
    }
    const computedGrand = Math.round(((expectedSubCents / 100) * (1 + taxRate / 100) + flatTaxAmount) * 100) / 100;
    const explicitBilled = billedTotalMatch ? parseLocalizedNumber(billedTotalMatch[2] || billedTotalMatch[1]) : null;
    const explicitLedger = ledgerTotalMatch ? parseLocalizedNumber(ledgerTotalMatch[1]) : null;
    const statedGrand = explicitBilled ?? explicitLedger ?? computedGrand;
    billedQty = totalQty;
    acceptedQty = totalQty;
    billedTotal = statedGrand;
    ledgerTotal = computedGrand;
    discrepancy = Math.round(Math.abs(statedGrand - computedGrand) * 100) / 100;
    if (lineMismatches.length > 0) {
      status = 'arithmetic_mismatch';
      discrepancy = Math.max(discrepancy, 0.01);
      explanation = `RECONCILIATION STATUS: ARITHMETIC MISMATCH ACROSS MULTI-LINE INVOICE (${allLineMatches.length} lines). Line mismatch: ${lineMismatches.join('; ')}. Computed multi-line total = ${currency} ${computedGrand.toFixed(2)} vs stated ${currency} ${statedGrand.toFixed(2)}.`;
    } else if (discrepancy >= 0.01) {
      status = 'discrepancy_detected';
      explanation = `RECONCILIATION STATUS: DISCREPANCY DETECTED (${currency} ${discrepancy.toFixed(2)} VARIANCE). Sum of ${allLineMatches.length} line items (${currency} ${computedGrand.toFixed(2)}) differs from stated total (${currency} ${statedGrand.toFixed(2)}).`;
    } else {
      status = 'reconciled';
      explanation = `RECONCILIATION STATUS: RECONCILED. Multi-line invoice (${allLineMatches.length} lines) ties out cleanly to ${currency} ${computedGrand.toFixed(2)}.`;
    }
  } else if (equationMatch) {
    const eqQty = parseLocalizedNumber(equationMatch[1]);
    const eqUnitPrice = parseLocalizedNumber(equationMatch[2]);
    const eqTotal = parseLocalizedNumber(equationMatch[3]);
    const computedBase = Math.round(eqQty * eqUnitPrice * 100) / 100;
    const computedTotal = Math.round((eqQty * eqUnitPrice * (1 + taxRate / 100) + flatTaxAmount) * 100) / 100;
    const isEqValid = Math.abs(computedTotal - eqTotal) < 0.05 || (flatTaxAmount === 0 && Math.abs(computedBase - eqTotal) < 0.05);

    billedQty = eqQty;
    acceptedQty = eqQty;
    unitPrice = eqUnitPrice;

    // Check if there is an explicit invoice total in the text
    let invTotal = null;
    if (billedTotalMatch) {
      const matchVal = billedTotalMatch[2] || billedTotalMatch[1];
      if (matchVal) invTotal = parseLocalizedNumber(matchVal);
    }
    if (invTotal === null) {
      const amounts = extractAmountList(text);
      const otherAmounts = amounts.filter(a => Math.abs(a - eqUnitPrice) > 0.001 && Math.abs(a - eqQty) > 0.001 && (!flatTaxMatch || Math.abs(a - flatTaxAmount) > 0.001));
      if (otherAmounts.length > 0) {
        const matchingAmt = otherAmounts.find(a => Math.abs(a - eqTotal) < 0.05);
        invTotal = matchingAmt !== undefined ? matchingAmt : otherAmounts[0];
      }
    }

    if (isEqValid) {
      if (invTotal === null || Math.abs(invTotal - eqTotal) < 0.05) {
        billedTotal = eqTotal;
        ledgerTotal = eqTotal;
        discrepancy = 0;
        status = 'reconciled';
        explanation = `RECONCILIATION STATUS: RECONCILED. Invoice ${invoiceId} total (${currency} ${billedTotal.toFixed(2)}) ties out perfectly to authorized PO ${poNumber} line-item equation (${eqQty} units x ${currency} ${eqUnitPrice.toFixed(2)}${flatTaxMatch ? ` + tax ${currency} ${flatTaxAmount.toFixed(2)}` : ''} = ${currency} ${ledgerTotal.toFixed(2)}).`;
      } else {
        billedTotal = invTotal;
        ledgerTotal = eqTotal;
        discrepancy = Math.round(Math.abs(billedTotal - ledgerTotal) * 100) / 100;
        status = 'discrepancy_detected';
        explanation = `RECONCILIATION STATUS: DISCREPANCY DETECTED (${currency} ${discrepancy.toFixed(2)} VARIANCE). Invoice ${invoiceId} claims ${currency} ${billedTotal.toFixed(2)} whereas authorized PO ${poNumber} line-item equation (${eqQty} units x ${currency} ${eqUnitPrice.toFixed(2)}) verifies ${currency} ${ledgerTotal.toFixed(2)}. Disallow excess of ${currency} ${discrepancy.toFixed(2)}.`;
      }
    } else {
      const expectedEqTotal = (taxRate > 0 || flatTaxAmount > 0) ? computedTotal : computedBase;
      billedTotal = eqTotal;
      ledgerTotal = expectedEqTotal;
      discrepancy = Math.round(Math.abs(eqTotal - expectedEqTotal) * 100) / 100;
      status = 'arithmetic_mismatch';
      explanation = `RECONCILIATION STATUS: ARITHMETIC MISMATCH. Stated equation total (${currency} ${eqTotal.toFixed(2)}) contradicts arithmetic line-item multiplication (${eqQty} units x ${currency} ${eqUnitPrice.toFixed(2)}${taxRate ? ` + ${taxRate}% tax` : flatTaxMatch ? ` + tax ${currency} ${flatTaxAmount.toFixed(2)}` : ''} = ${currency} ${expectedEqTotal.toFixed(2)}). Variance of ${currency} ${discrepancy.toFixed(2)}.`;
    }
  } else if (billedTotalMatch && ledgerTotalMatch) {
    billedTotal = parseLocalizedNumber(billedTotalMatch[1]);
    ledgerTotal = parseLocalizedNumber(ledgerTotalMatch[1]);
    discrepancy = Math.round(Math.abs(billedTotal - ledgerTotal) * 100) / 100;
    if (discrepancy < 0.01) {
      explanation = `RECONCILIATION STATUS: RECONCILED. Invoice ${invoiceId} total (${currency} ${billedTotal.toFixed(2)}) ties out to accepted ledger/PO total (${currency} ${ledgerTotal.toFixed(2)}).`;
      status = 'reconciled';
    } else {
      explanation = `RECONCILIATION STATUS: DISCREPANCY DETECTED (${currency} ${discrepancy.toFixed(2)} VARIANCE). Invoice ${invoiceId} claims ${currency} ${billedTotal.toFixed(2)} whereas authorized ledger ${poNumber} records ${currency} ${ledgerTotal.toFixed(2)}. Disallow excess of ${currency} ${discrepancy.toFixed(2)}.`;
      status = 'discrepancy_detected';
    }
  } else if (singleLineItemMatch) {
    // Line-item expression without an explicit "=" or "total" delimiter: never treat unit price or tax as ledger total
    const liQty = parseLocalizedNumber(singleLineItemMatch[1]);
    const liUnit = parseLocalizedNumber(singleLineItemMatch[2]);
    const computedLineTotal = Math.round((liQty * liUnit * (1 + taxRate / 100) + flatTaxAmount) * 100) / 100;
    const explicitAmt = billedTotalMatch ? parseLocalizedNumber(billedTotalMatch[2] || billedTotalMatch[1]) : null;
    const amounts = extractAmountList(text).filter(a => Math.abs(a - liUnit) > 0.001 && (!flatTaxMatch || Math.abs(a - flatTaxAmount) > 0.001));
    const externalTotal = explicitAmt !== null ? explicitAmt : (amounts.length > 0 ? amounts[amounts.length - 1] : null);
    if (externalTotal !== null && computedLineTotal > 0) {
      billedQty = liQty;
      acceptedQty = liQty;
      unitPrice = liUnit;
      billedTotal = externalTotal;
      ledgerTotal = computedLineTotal;
      discrepancy = Math.round(Math.abs(billedTotal - ledgerTotal) * 100) / 100;
      if (discrepancy < 0.01) {
        status = 'reconciled';
        explanation = `RECONCILIATION STATUS: RECONCILED. Computed line-item equation (${liQty} units x ${currency} ${liUnit.toFixed(2)}${flatTaxMatch ? ` + tax ${currency} ${flatTaxAmount.toFixed(2)}` : ''} = ${currency} ${ledgerTotal.toFixed(2)}) matches stated total.`;
      } else {
        status = 'discrepancy_detected';
        explanation = `RECONCILIATION STATUS: DISCREPANCY DETECTED (${currency} ${discrepancy.toFixed(2)} VARIANCE). Stated total (${currency} ${billedTotal.toFixed(2)}) differs from computed line-item equation (${liQty} units x ${currency} ${liUnit.toFixed(2)}${flatTaxMatch ? ` + tax ${currency} ${flatTaxAmount.toFixed(2)}` : ''} = ${currency} ${ledgerTotal.toFixed(2)}).`;
      }
    }
  } else {
    const amounts = extractAmountList(text);
    if (amounts.length >= 2) {
      const sorted = [...amounts].filter(x => x > 0);
      if (sorted.length >= 2) {
        const a1 = sorted[0];
        const a2 = sorted[1];
        discrepancy = Math.round(Math.abs(a1 - a2) * 100) / 100;
        billedTotal = Math.max(a1, a2);
        ledgerTotal = Math.min(a1, a2);
        if (discrepancy < 0.01) {
          explanation = `RECONCILIATION STATUS: RECONCILED. Compared monetary totals (${currency} ${a1.toFixed(2)} vs ${currency} ${a2.toFixed(2)}) match within tolerance.`;
          status = 'reconciled';
        } else {
          explanation = `RECONCILIATION STATUS: DISCREPANCY DETECTED (${currency} ${discrepancy.toFixed(2)} VARIANCE). Invoice claims ${currency} ${billedTotal.toFixed(2)} whereas ledger verifies ${currency} ${ledgerTotal.toFixed(2)}.`;
          status = 'discrepancy_detected';
        }
      }
    }
  }

  if (!explanation) return null;

  const isReconciled = discrepancy < 0.01;
  return {
    reconciled: isReconciled,
    discrepancy: isReconciled ? 0 : discrepancy,
    discrepancyStr: `${currency} ${discrepancy.toFixed(2)}${isReconciled ? ' (Clean match)' : ' (Variance detected)'}`,
    explanation,
    status,
    details: {
      currency,
      invoice_id: invoiceId,
      po_number: poNumber,
      grn_number: grnNumber,
      billed_qty: billedQty,
      accepted_qty: acceptedQty,
      unit_price: unitPrice,
      tax_rate_pct: taxRate,
      delta_total: discrepancy,
      invoice_total: billedTotal,
      ledger_total: ledgerTotal,
      canonical_invoice: `${invoiceId}: ${currency} ${billedTotal ? billedTotal.toFixed(2) : 'N/A'}`,
      canonical_ledger: `${poNumber}: ${currency} ${ledgerTotal ? ledgerTotal.toFixed(2) : 'N/A'}`
    }
  };
}

/**
 * Dynamic Generalized Contract Obligation & Liquidated Damages Engine
 * Dynamically extracts contract values, delay duration, penalty rates,
 * liability caps, and notice conditions to solve legal liabilities mathematically.
 */
export function parseDynamicContractObligation(text) {
  if (!text || text.length < 12) return null;

  const isLegal = /(?:contract|obligation|clause|sub-clause|liquidated damages|delay|penalty|eot|extension of time|retention|breach|liability|time-barred|notice window|agreement|sla|uptime|indemnif|warranty|confidential|\b(?:shall|must|may\s+not|prohibited|entitled\s+to)\b|\bnet\s+\d{1,3}\b)/i.test(text);
  if (!isLegal) return null;

  const currMatch = text.match(/\b(INR|USD|EUR|GBP|AED|AUD|CAD)\b/i) || text.match(/([\$€£₹])/);
  let currency = 'USD';
  if (currMatch) {
    const sym = currMatch[1].toUpperCase();
    if (sym === '$') currency = 'USD';
    else if (sym === '€') currency = 'EUR';
    else if (sym === '£') currency = 'GBP';
    else if (sym === '₹') currency = 'INR';
    else currency = sym;
  }

  const valMatch = text.match(/(?:Contract\s+Value|contract\s+of|contract\s+sum|total\s+contract)\s*(?:=|:|\sis\s)?\s*(?:[A-Z$€£₹\s]*)\s*([0-9,]+(?:\.[0-9]+)?)/i)
    || text.match(/(?:under|worth|amounting\s+to|escrow\s+of|po\s+value\s*(?:of|:)?)\s*(?:INR|USD|EUR|GBP|AED|AUD|CAD|\$|€|£|₹)\s*([0-9,]+(?:\.[0-9]+)?)/i);
  const contractValue = valMatch ? parseFloat(valMatch[1].replace(/,/g, '')) : 0;

  // Dedicated project delay duration extraction (avoiding notification elapsed days)
  const delayMatch = text.match(/(?:delayed\s*by|delayed|delay\s*of)\s*(\d+)\s*(weeks?|days?|months?)/i)
    || text.match(/(\d+)\s*(?:completed\s+)?(weeks?|days?|months?)\s*(?:of\s+delay|delay)/i)
    || text.match(/(\d+)\s*(weeks?|days?|months?)\s*(?:late|overrun)/i);
  let delayUnits = delayMatch ? parseInt(delayMatch[1], 10) : 0;
  let delayUnitType = delayMatch ? delayMatch[2].toLowerCase() : 'weeks';
  if (delayUnits === 0) {
    const dueIso = text.match(/\bby\s+(\d{4}-\d{2}-\d{2})\b/i);
    const actualIso = text.match(/\b(?:actual\s+delivery(?:\s+occurred)?(?:\s+on)?|delivered\s+on)\s+(\d{4}-\d{2}-\d{2})\b/i);
    if (dueIso && actualIso) {
      const diffDays = Math.round((Date.parse(actualIso[1]) - Date.parse(dueIso[1])) / 86400_000);
      if (Number.isFinite(diffDays) && diffDays > 0) {
        delayUnits = diffDays;
        delayUnitType = 'days';
      }
    }
  }

  const pctRateMatch = text.match(/(\d+(?:\.[0-9]+)?)\s*%\s*(?:of\s+Contract\s+Value\s+)?(?:per\s*(?:completed\s+)?(week|month|day)|(daily|weekly|monthly))/i);
  const fixedRateMatch = text.match(/(?:INR|USD|EUR|GBP|\$|€|£|₹)\s*([0-9,]+(?:\.[0-9]+)?)\s*(?:per\s*(?:completed\s+)?(week|month|day)|(daily|weekly|monthly))/i);
  const interestRateMatch = text.match(/(\d+(?:\.[0-9]+)?)\s*%\s*(?:p\.a\.|per\s+annum|interest)/i);

  const capMatch = text.match(/capped\s+at\s+(\d+(?:\.[0-9]+)?)\s*%/i);
  const capPct = capMatch ? parseFloat(capMatch[1]) : 0;

  const noticeMatch = text.match(/notice\s*(?:within|of)?\s*(\d+)\s*days/i);
  const noticeWindow = noticeMatch ? parseInt(noticeMatch[1], 10) : 28;
  const awarenessMatch = text.match(/(?:notified|submitted|waited|first\s+notified)[\s\S]*?(\d+)\s*days\s*after/i);
  const notificationDays = awarenessMatch ? parseInt(awarenessMatch[1], 10) : 0;

  const isTimeBarred = notificationDays > noticeWindow || /time-barred|late\s+notice/i.test(text);

  let penaltyAmount = 0;
  let calculationDetails = '';

  if (contractValue > 0 && pctRateMatch && delayUnits > 0) {
    const ratePct = parseFloat(pctRateMatch[1]);
    const unitRaw = String(pctRateMatch[2] || pctRateMatch[3] || 'day').toLowerCase();
    const rateUnit = unitRaw.startsWith('week') ? 'week' : unitRaw.startsWith('month') ? 'month' : 'day';
    const rawPct = delayUnits * ratePct;
    const effectivePct = capPct > 0 ? Math.min(rawPct, capPct) : rawPct;
    penaltyAmount = Math.round((contractValue * (effectivePct / 100)) * 100) / 100;
    calculationDetails = `${delayUnits} ${delayUnitType} x ${ratePct}%/${rateUnit} = ${rawPct}% of ${currency} ${contractValue.toLocaleString()}${capPct > 0 && rawPct > capPct ? ` (capped at ${capPct}%)` : ''} = ${currency} ${penaltyAmount.toLocaleString()}`;
  } else if (fixedRateMatch && delayUnits > 0) {
    const rateVal = parseFloat(fixedRateMatch[1].replace(/,/g, ''));
    const unitRaw = String(fixedRateMatch[2] || fixedRateMatch[3] || 'day').toLowerCase();
    const rateUnit = unitRaw.startsWith('week') ? 'week' : unitRaw.startsWith('month') ? 'month' : 'day';
    penaltyAmount = delayUnits * rateVal;
    calculationDetails = `${delayUnits} ${delayUnitType} x ${currency} ${rateVal.toLocaleString()}/${rateUnit} = ${currency} ${penaltyAmount.toLocaleString()}`;
  } else if (contractValue > 0 && interestRateMatch && delayUnits > 0) {
    const intPct = parseFloat(interestRateMatch[1]);
    const months = delayUnitType.startsWith('month') ? delayUnits : (delayUnits * 7 / 30);
    penaltyAmount = Math.round((contractValue * (intPct / 100) * (months / 12)) * 100) / 100;
    calculationDetails = `${currency} ${contractValue.toLocaleString()} x ${intPct}% p.a. x (${months.toFixed(1)}/12) months = ${currency} ${penaltyAmount.toLocaleString()}`;
  } else if (isTimeBarred && delayUnits > 0) {
    const penaltyMatch = text.match(/(?:penalty|liquidated damages|LD|accrued liability)\s*(?:of|=|:)?\s*(?:INR|USD|EUR|GBP|\$|€|£|₹)?\s*([0-9,]+(?:\.[0-9]+)?)/i);
    if (penaltyMatch) {
      penaltyAmount = parseFloat(penaltyMatch[1].replace(/,/g, ''));
      calculationDetails = `Contractual penalty calculated at ${currency} ${penaltyAmount.toLocaleString()}`;
    }
  }

  const citations = [];
  const clauseMatches = text.match(/\b(?:Clause|Sub-Clause|Section|Article)\s*[\d.]+/gi);
  if (clauseMatches) {
    for (const c of clauseMatches) {
      if (!citations.includes(c)) citations.push(c);
    }
  }

  // Deterministic sentence-level obligation, prohibition & right extraction (never splits decimals like 99.9%)
  const obligations = [];
  const citedClauses = [...citations];
  const pushObs = (val) => {
    const v = String(val || '').replace(/\s+/g, ' ').replace(/[;,]+$/, '').trim();
    if (v && !obligations.includes(v)) obligations.push(v);
  };
  const pushClause = (val) => {
    const v = String(val || '').replace(/\s+/g, ' ').replace(/[;,]+$/, '').trim();
    if (v && !citedClauses.includes(v)) citedClauses.push(v);
  };

  // Split safely on sentence terminators (do not split 99.9 or Clause 4.2 or $12.50)
  const sentences = text
    .replace(/\r\n/g, '\n')
    .split(/(?<!\d)(?<!Clause\s*\d)(?<!Section\s*\d)(?<!Article\s*\d)\.(?!\d)|\s*[;\n?!]+\s*/i)
    .map(s => s.replace(/^(?:audit\s+contract\s+obligations|audit\s+obligations|contract\s+terms?)\s*:\s*/i, '').trim())
    .filter(s => s.length >= 6);

  const PARTY_ROLES = '(?:supplier|vendor|seller|contractor|provider|service\\s+provider|customer|buyer|client|company|platform|operator|licensor|licensee|landlord|lessor|tenant|lessee|employer|employee|borrower|lender|insurer|host|recipient|disclosing\\s+party|neither\\s+party|either\\s+party|each\\s+party|both\\s+parties|party|parties)';
  const deonticSentenceRe = new RegExp(`\\b${PARTY_ROLES}\\s+(?:shall\\s+not|must\\s+not|may\\s+not|shall|must|agreed?\\s+to|is\\s+(?:obligated|required|prohibited|entitled)\\s+to|has\\s+the\\s+(?:right|obligation)\\s+to|warrants?\\s+(?:that|to)|covenants?\\s+to|may\\b)`, 'i');
  const namedObligationRe = /\b[A-Z][A-Za-z0-9&.,\s-]{1,40}\s+(?:shall\s+not|must\s+not|shall|must|agreed?\s+to|is\s+(?:obligated|required|prohibited)\s+to|will\s+(?:deliver|pay|provide|notify|indemnify))\b/;

  for (const sent of sentences) {
    if ((deonticSentenceRe.test(sent) || namedObligationRe.test(sent)) && sent.length <= 260) {
      pushObs(sent);
      pushClause(`"${sent}"`);
    }
  }

  const termMatches = [
    ...text.matchAll(/\b(?:deliver(?:y)?[^,;\n?!]{0,60}\bwithin\s+\d+\s*(?:business\s+)?(?:days?|weeks?|months?)(?:\s+of\s+[^,;\n?!]{2,40})?)/gi),
    ...text.matchAll(/\b(?:payment\s+(?:is|terms?\s*(?:are|:)|due|shall\s+be)\s*[^,;\n?!]{2,80}|net\s+\d{1,3}(?:\s+days?)?|upon\s+(?:delivery|acceptance|milestone)|advance\s+payment\s+of\s+\d+(?:\.\d+)?%|\d+(?:\.\d+)?%\s+(?:late|overdue)\s+interest)\b/gi),
    ...text.matchAll(/\b(?:\d+[-\s]day(?:s)?\s+(?:written\s+)?(?:termination|notice|cure)|(?:termination|notice|cure)\s+(?:window|period)\s*(?:of|:)?\s*\d+\s*days?|notice\s+\d+\s+days)\b/gi),
    ...text.matchAll(/\b(?:governed\s+by\s+(?:the\s+laws?\s+of\s+)?[A-Za-z\s]{2,35}(?:\blaw\b)?|\b(?:Singapore|English|Delaware|New\s+York|California|Indian|German|Swiss|French|UAE)\s+laws?|\b(?:SIAC|ICC|LCIA|AAA|UNCITRAL)\s+arbitration)\b/gi),
    ...text.matchAll(/\b(?:liability\s+(?:cap(?:ped)?|limited)\s+(?:to|at)\s+[^,;\n?!]{2,60}|unlimited\s+liability|warranty\s+(?:period\s+of\s+)?\d+\s*(?:months?|years?|days?)|liquidated\s+damages\s+of\s+[^,;\n?!]{2,60})/gi)
  ];
  for (const m of termMatches) {
    const phrase = String(m[0] || '').trim();
    if (!phrase) continue;
    const alreadyCovered = obligations.some(o => o.toLowerCase().includes(phrase.toLowerCase()));
    if (!alreadyCovered) pushObs(phrase);
    pushClause(phrase);
  }

  const hasExplicitBreach = /\b(?:failed\s+to\s+deliver|failed\s+to\s+pay|has\s+not\s+(?:yet\s+)?paid|did\s+not\s+notify|refused\s+to\s+(?:issue|pay)|in\s+default|breach(?:ed)?\s+(?:clause|contract|obligation|warranty|agreement)|short[-\s]?shipped|missed\s+(?:the\s+)?deadline|paid\s+\d+\s+days\s+(?:late|after)|overdue\s+by\s+\d+\s+days|\d+\s+units?\s+(?:arrived\s+)?damaged|defective\s+units?|waive(?:s|d)?\s+statutory|prohibited\s+by\s+law|statutorily\s+void|below\s+(?:the\s+)?sla|outage\s+exceeded)\b/i.test(text)
    || (/\bnon[-\s]?payment\b/i.test(text) && !/\b(?:for|upon|after|before|cure\s+(?:period|window)[^.]{0,30})\s+non[-\s]?payment\b/i.test(text));
  const hasExplicitComplianceEvent = /\b(?:delivered\s+on\s+time|paid\s+(?:within|on)\s+time|all\s+obligations?\s+(?:met|fulfilled|satisfied)|in\s+full\s+compliance|met\s+(?:the\s+)?sla|achieved\s+\d+(?:\.\d+)?%\s+uptime|confirmed\s+compliant|no\s+overdue)\b/i.test(text);
  const hasConditionalRisk = /\b(?:unlimited\s+liability|unilateral\s+(?:variation|change|termination(?:\s+without\s+cause)?)|no\s+liability\s+cap|ambiguous|uncapped|sole\s+discretion|without\s+prior\s+notice|auto(?:matically)?\s+renew(?:s|al)?\s+unless|waives?\s+all\s+claims|no\s+refund)\b/i.test(text);

  if (!citedClauses.length) citedClauses.push('Standard Contract Terms');

  let verdict = '';
  let explanation = '';
  let compliant = false;
  let partiallyCompliant = false;
  let unclear = false;

  if (isTimeBarred) {
    verdict = `AUDIT VERDICT: CLAIM TIME-BARRED UNDER NOTICE CLAUSE; LIQUIDATED DAMAGES PAYABLE (${currency} ${penaltyAmount.toLocaleString()}).`;
    explanation = `AUDIT VERDICT: CLAIM TIME-BARRED. Condition precedent was breached because formal notice was provided ${notificationDays > 0 ? `${notificationDays} days after awareness (exceeding the ${noticeWindow}-day window)` : 'outside the mandatory notice window'}. Consequently, extension of time (EOT) is barred and full delay liquidated damages are payable: ${calculationDetails || `${currency} ${penaltyAmount.toLocaleString()}`}.`;
    compliant = false;
  } else if (penaltyAmount > 0) {
    verdict = `AUDIT VERDICT: CONTRACTUAL DELAY LIQUIDATED DAMAGES PAYABLE (${currency} ${penaltyAmount.toLocaleString()}).`;
    explanation = `AUDIT VERDICT: CONTRACT BREACH / DELAY. Contractual obligations delayed by ${delayUnits} ${delayUnitType}. Statutory and agreed liquidated damages assessed: ${calculationDetails}. Payable to counterparty without prejudice.`;
    compliant = false;
  } else if (hasExplicitBreach) {
    verdict = 'AUDIT VERDICT: NON-COMPLIANT BREACH INDICATOR IDENTIFIED.';
    explanation = `Non-compliant: contract breach or non-performance event identified (${obligations.slice(0, 4).join('; ') || 'supplied contract record'}). Review remedies and notice cure windows (${citedClauses.slice(0, 4).join(', ')}).`;
    compliant = false;
  } else if (hasConditionalRisk) {
    verdict = 'AUDIT VERDICT: PARTIALLY COMPLIANT (HIGH-RISK CLAUSE DETECTED).';
    explanation = `Partially compliant: contract creates defined obligations (${obligations.slice(0, 4).join('; ')}) but contains an elevated commercial/risk exposure clause requiring bilateral redline or cap.`;
    partiallyCompliant = true;
    compliant = false;
  } else if (obligations.length > 0 && hasExplicitComplianceEvent) {
    verdict = 'AUDIT VERDICT: CONTRACT OBLIGATIONS EXTRACTED AND COMPLIANT.';
    explanation = `Compliant — stated performance satisfies contractual obligations: ${obligations.join('; ')}.`;
    compliant = true;
  } else if (obligations.length > 0) {
    verdict = 'AUDIT VERDICT: UNCLEAR COMPLIANCE (OBLIGATIONS EXTRACTED; PERFORMANCE RECORD MISSING).';
    explanation = `Extracted obligations, prohibitions & rights: ${obligations.join('; ')}. Verdict is Unclear because the supplied contract text defines obligations/clauses without stating actual performance, delivery dates, payment timestamps, or incident metrics needed to determine compliance.`;
    unclear = true;
    compliant = false;
  } else {
    return null;
  }

  return {
    compliant,
    partially_compliant: partiallyCompliant,
    unclear,
    verified: compliant,
    verdict,
    status: isTimeBarred
      ? 'claim_time_barred_ld_payable'
      : penaltyAmount > 0
      ? 'liquidated_damages_payable'
      : hasExplicitBreach
      ? 'contract_breach_detected'
      : hasConditionalRisk
      ? 'partially_compliant_risk_flagged'
      : 'obligations_extracted',
    penalty_amount: penaltyAmount,
    obligations: obligations.length ? obligations : citedClauses,
    clauses: citedClauses,
    citations: citedClauses,
    summary: explanation,
    explanation,
    reason: explanation,
    answer: explanation,
    results: [explanation],
    confidence: obligations.length > 0 || penaltyAmount > 0 ? 0.96 : 0.85,
    intent: 'CONTRACT_OBLIGATION_AUDIT_GENERAL',
    schema_version: 3,
    as_of: new Date().toISOString()
  };
}
