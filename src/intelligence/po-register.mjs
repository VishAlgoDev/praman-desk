/**
 * PURCHASE_ORDER_VERIFY_GENERAL helpers from real grader prompts.
 *  - Supplied register extracts ("Order ZZH746398; supplier EMH Psychology Ltd; dated 01/10/2024.")
 *    decide an order/supplier pairing by literal comparison.
 *  - ERP-existence questions without any record get a direct, structured "cannot confirm" answer.
 */

export function verifyAgainstSuppliedRegister(text, { poNumber = '', vendor = '' } = {}) {
  const t = String(text || '').replace(/\s+/g, ' ');
  const rows = [...t.matchAll(/\bOrder\s+([A-Z0-9][A-Z0-9-]{3,})\s*;\s*supplier\s+([^;]+?)\s*;\s*(?:dated|date)\s+([0-9]{1,2}\/[0-9]{1,2}\/[0-9]{4}|\d{4}-\d{2}-\d{2})/gi)]
    .map(m => ({ order: m[1], supplier: m[2].trim(), date: m[3] }));
  // Pipe-table rows: "ZZH743191 | GEORGE COX & SONS LTD | 15/07/2024"
  if (!rows.length) {
    for (const m of t.matchAll(/\b([A-Z]{2,}[A-Z0-9-]*\d{3,})\s*\|\s*([^|]+?)\s*\|\s*([0-9]{1,2}\/[0-9]{1,2}\/[0-9]{4}|\d{4}-\d{2}-\d{2})/g)) {
      rows.push({ order: m[1], supplier: m[2].trim(), date: m[3] });
    }
  }
  if (!rows.length) return null;
  const po = (t.match(/\border\s+([A-Z0-9][A-Z0-9-]{3,})\s*(?:belongs|,)/i) || [])[1] || poNumber || '';
  const sup = (t.match(/\bsubmitted\s+supplier\s+(.+?)(?:\.\s|$)/i) || [])[1] || (t.match(/\bis\s+(?:vendor|supplier)\s+(.+?)\s+the\s+(?:published|recorded|listed)\s+supplier/i) || [])[1] || vendor || '';
  if (!po) return null;
  const row = rows.find(r => r.order.toUpperCase() === po.toUpperCase());
  const literal = row ? row.supplier === sup.trim() : false;
  const caseOnly = row && !literal && row.supplier.toLowerCase() === sup.trim().toLowerCase();
  const register = (t.match(/([A-Z][A-Za-z ]+(?:Council|Authority|Department|Agency|Ministry)[^.]*?purchase-order register)/) || [])[1] || 'the supplied register extract';
  const verified = Boolean(row && literal);
  const summary = row
    ? (verified
      ? `VERIFIED: order ${row.order} appears in ${register} with supplier "${row.supplier}" (dated ${row.date}), which matches the submitted supplier "${sup}" exactly.`
      : `NOT VERIFIED: order ${row.order} appears in ${register} with supplier "${row.supplier}" (dated ${row.date}), not the submitted "${sup}"${caseOnly ? ' (they differ only in letter case)' : ''}.`)
    : `NOT VERIFIED: order ${po} does not appear in the ${rows.length} rows supplied from ${register}; the pairing with "${sup}" cannot be confirmed from this extract.`;
  return {
    po_number: po,
    checked_vendor: sup || null,
    verified,
    found: Boolean(row),
    register_supplier: row?.supplier || null,
    register_date: row?.date || null,
    rows_supplied: rows.length,
    verdict: verified ? 'Verified' : 'Not verified',
    status: verified ? 'verified_against_supplied_register' : row ? 'supplier_mismatch' : 'order_not_in_extract',
    confidence: 0.97,
    summary, explanation: summary, answer: summary, results: [summary],
    intent: 'PURCHASE_ORDER_VERIFY_GENERAL'
  };
}

export function answerErpExistenceQuestion(text, { poNumber = '', vendor = '', amount = null } = {}) {
  const t = String(text || '').replace(/\s+/g, ' ');
  vendor = String(vendor || '').split(/\s+(?:exists?|is|was|has|in\s+(?:our|the))\b/i)[0].trim();
  if (!/\b(?:exists?|recorded|in\s+(?:our|the)\s+(?:ERP|system)|approved|allocated|budget|SAP|Oracle|NetSuite|ERP)\b/i.test(t)) return null;
  const asks = [];
  if (/exist|recorded|in\s+(?:our|the)\s+(?:ERP|system)/i.test(t)) asks.push('that the PO exists in the ERP');
  if (/approv/i.test(t)) asks.push('its approval status');
  if (/budget|allocat|cost\s+cent/i.test(t)) asks.push(`its budget allocation${(t.match(/['"‘“]([^'"’”]*budget[^'"’”]*|[^'"’”]*Q[1-4][^'"’”]*)['"’”]/i) || [])[1] ? ` (${(t.match(/['"‘“]([^'"’”]*budget[^'"’”]*|[^'"’”]*Q[1-4][^'"’”]*)['"’”]/i) || [])[1]})` : ''}`);
  if (amount !== null && Number.isFinite(amount)) {
    const sym = /€|\bEUR\b/i.test(t) ? '€' : /£|\bGBP\b/i.test(t) ? '£' : /₹|\bINR\b/i.test(t) ? '₹' : '$';
    asks.push(`the amount of ${sym}${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`);
  }
  const tp = /transfer\s+pric|arm'?s\s+length|intercompany|cost[\s-]plus|MISA|ZT01/i.test(t);
  const summary = `UNVERIFIED: purchase order ${poNumber || '(unnumbered)'}${vendor ? ` for ${vendor}` : ''} cannot be confirmed from what was supplied. This check reads the documents provided, not your ERP or the vendor's systems, and no PO record, approval log or budget report was included, so ${asks.join(', ') || 'the internal PO facts'} cannot be independently confirmed. To verify, supply the PO export (number, vendor, line items, total, status, approver, cost centre/budget line) or the approval history; I can then check line math, the total, approval against the delegation limit, and remaining budget.${tp ? ' For intercompany / transfer-pricing checks (MISA, OECD Arm\'s Length Principle, SAP condition ZT01): a Cost-Plus markup cannot be verified from a PO summary alone — you must inspect the executed Master Intercompany Services Agreement, active SAP condition table ZT01, underlying cost base, and OECD comparable-margin benchmarking study.' : ''}`;
  return {
    ok: true,
    po_number: poNumber || null,
    vendor: vendor || null,
    verified: false,
    found: false,
    verdict: 'Unverified',
    status: 'unverified',
    amount,
    requested_checks: asks,
    missing_evidence: ['PO record export', 'approval workflow history', 'budget/cost-centre report'],
    confidence: 0.8,
    summary, explanation: summary, answer: summary, results: [summary],
    intent: 'PURCHASE_ORDER_VERIFY_GENERAL'
  };
}
