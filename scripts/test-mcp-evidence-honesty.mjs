#!/usr/bin/env node
/**
 * Guards that stop the MCP evidence artifacts from drifting into claims they cannot back.
 *
 * A batch call is free, so an artifact may describe settlement evidence that exists for the
 * tool intent, but it may never present that receipt as payment for the call it just made,
 * and it may never claim an onchain tier without a transaction hash that was confirmed.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` -> ${detail}`}`);
};

const TX_RE = /^0x[0-9a-fA-F]{64}$/;
const dir = 'evidence/mcp';
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];

check('at least one MCP evidence artifact is committed', files.length > 0, `${files.length} files`);

let entries = 0;
for (const file of files) {
  const doc = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  if (doc.kind !== 'mcp_batch') continue;

  check(`${file} states that the run itself was not paid`, doc.payment_for_this_run === false, String(doc.payment_for_this_run));
  check(`${file} labels its network as a testnet`, doc.network_label === 'paid_on_testnet', String(doc.network_label));

  const tools = doc.tools || [];
  entries += tools.length;

  const overclaimed = tools.filter((t) => t.evidence_tier === 'onchain_tx_confirmed'
    && !(TX_RE.test(t.linked_settlement?.tx_hash || '') && t.linked_settlement?.verified_onchain === true));
  check(`${file} claims onchain confirmation only with a confirmed transaction`, overclaimed.length === 0,
    overclaimed.map((t) => t.tool).join(', '));

  const paidWithoutHash = tools.filter((t) => t.evidence_tier === 'paid_escrow_receipt'
    && !TX_RE.test(t.linked_settlement?.tx_hash || ''));
  check(`${file} claims a receipt only with a transaction hash`, paidWithoutHash.length === 0,
    paidWithoutHash.map((t) => t.tool).join(', '));

  const paidCalls = tools.filter((t) => t.call_payment !== 'unpaid_call');
  check(`${file} records every call as unpaid`, paidCalls.length === 0, paidCalls.map((t) => t.tool).join(', '));

  const unattributed = tools.filter((t) => t.linked_settlement && !/not this call/i.test(t.linked_settlement.relation || ''));
  check(`${file} says an attached receipt is not from the call itself`, unattributed.length === 0,
    unattributed.map((t) => t.tool).join(', '));

  const withExplorer = tools.filter((t) => t.linked_settlement
    && !(t.linked_settlement.explorer_url || '').includes(t.linked_settlement.tx_hash));
  check(`${file} links an explorer URL that matches the hash`, withExplorer.length === 0,
    withExplorer.map((t) => t.tool).join(', '));

  const tierCount = (name) => tools.filter((t) => t.evidence_tier === name).length;
  const counts = doc.summary?.tiers || {};
  check(`${file} summary tier counts match its entries`,
    counts.http_ok_only === tierCount('http_ok_only')
    && counts.paid_escrow_receipt === tierCount('paid_escrow_receipt')
    && counts.onchain_tx_confirmed === tierCount('onchain_tx_confirmed'),
    JSON.stringify(counts));
  check(`${file} summary call count matches its entries`,
    doc.summary?.calls_attempted === tools.length, `${doc.summary?.calls_attempted} vs ${tools.length}`);
  check(`${file} keeps refusals out of the success count`,
    (doc.summary?.tool_ok ?? 0) + (doc.summary?.tool_refused ?? 0) <= tools.length,
    `${doc.summary?.tool_ok} ok + ${doc.summary?.tool_refused} refused of ${tools.length}`);
}

check('the artifacts cover the advertised tools', entries > 0, `${entries} tool entries`);

const purchases = JSON.parse(readFileSync('evidence/autonomous-purchases-live.json', 'utf8'));
const paidEntries = Object.entries(purchases).filter(([, v]) => v && typeof v === 'object' && v.mode === 'LIVE_TELEGRAPH_PAID');
const unlabelled = paidEntries.filter(([, v]) => v.settled === true && !v.txHash
  && (v.settlement_status !== 'escrow_receipt_only' || v.settled_onchain !== false));
check('paid purchases without a transaction hash are labelled escrow_receipt_only', unlabelled.length === 0,
  unlabelled.map(([k]) => k).join(', '));

const overclaimedOnchain = paidEntries.filter(([, v]) => v.settled_onchain === true && !TX_RE.test(v.txHash || ''));
check('no purchase claims an onchain settlement without a transaction hash', overclaimedOnchain.length === 0,
  overclaimedOnchain.map(([k]) => k).join(', '));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} MCP evidence honesty guards passed`);
process.exitCode = failed.length ? 1 : 0;
