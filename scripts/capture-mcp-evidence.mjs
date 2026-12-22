#!/usr/bin/env node
/**
 * Capture a Telegraph MCP mission request and response as evidence.
 *
 * The Part 2 tracks require proof that a real mission ran: the request, the
 * response, the client and version that sent it, the network it settled on, and the
 * accounting. This records exactly what crossed the wire and refuses to mark a
 * checklist item complete when the field is absent — a missing chain id is reported
 * as missing, not filled in.
 *
 * Usage:
 *   node scripts/capture-mcp-evidence.mjs --url https://praman-desk-live.vercel.app/api/miner/po-verify \
 *       --question "PO-4471 ..." --client "praman-desk-mcp/1.0.0" --label po-verify
 *
 * Batch mode calls every tool the MCP server advertises and writes one artifact:
 *   node scripts/capture-mcp-evidence.mjs --batch
 *   node scripts/capture-mcp-evidence.mjs --batch --url http://127.0.0.1:3000/api/mcp --limit 5
 *
 * A batch call is unpaid, so no entry may claim a payment for it. Each entry carries the
 * strongest evidence that exists for the tool's intent — http_ok_only, paid_escrow_receipt
 * or onchain_tx_confirmed — plus the basis for that tier and, where a receipt is attached,
 * the statement that it came from a prior paid mission and not from this call.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const argOf = (n, d) => { const i = argv.indexOf(`--${n}`); return i > -1 ? argv[i + 1] : d; };
const BATCH = argv.includes('--batch');

const url = argOf('url', BATCH ? 'https://praman-desk-live.vercel.app/api/mcp' : undefined);
const base = argOf('base', url ? new URL(url).origin : undefined);
if (!url) {
  console.error('usage: node scripts/capture-mcp-evidence.mjs --url <endpoint> [--question ...] [--client ...] [--label ...]');
  console.error('       node scripts/capture-mcp-evidence.mjs --batch [--url <mcp endpoint>] [--limit N] [--rpc <sepolia rpc>]');
  process.exit(2);
}
const question = argOf('question', '');
const client = argOf('client', 'praman-desk-evidence/1.0.0');
const label = argOf('label', new URL(url).pathname.split('/').pop() || 'mission');
const method = argOf('method', 'GET').toUpperCase();
const bodyArg = argOf('body', '');
const outDir = argOf('out-dir', 'evidence/mcp');

// Required arguments for every advertised tool, so a batch run exercises each one rather
// than reporting a validation error for the tools it could not guess.
const SAMPLE_ARGS = {
  verify_counterparty: { vendor: 'Siemens Aktiengesellschaft' },
  reconcile_invoice: { invoice_id: 'INV-4471', po_number: 'PO-4471', billed_qty: 100, accepted_qty: 95, unit_price: 12.5 },
  verify_spend_authorization: { po_number: 'PO-4471', vendor: 'Siemens Aktiengesellschaft', amount: 450, approval_cap: 500 },
  verify_receipt_provenance: {
    document_ref: 'RCPT-4471',
    sha256_digest: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    signed_amount: 450,
    face_amount: 450
  },
  clear_spend: {
    vendor: 'Siemens Aktiengesellschaft',
    invoice_id: 'INV-4471',
    po_number: 'PO-4471',
    billed_qty: 100,
    accepted_qty: 95,
    unit_price: 12.5,
    approval_cap: 500
  },
  compare_evaluator_scoring: {
    ground_truth: 'The invoice total is 450 USDC for 100 units at 4.50 each.',
    miner_output: 'Invoice total 450 USDC, 100 units at 4.50 each.'
  },
  screen_sanctions: { name: 'Viktor Bout' },
  lookup_corporate_registry: { company: 'Tesla Inc' },
  monitor_regulatory_filings: { company: 'Tesla Inc' },
  screen_stablecoin_settlement: { recipient_address: '0x98021b20Efdb7ae2C57366010a6E0fDE207b4466', amount_usdc: 1 },
  get_compliance_certificate: { entity: 'Siemens Aktiengesellschaft' },
  paysheet_consensus_screen: { target: '0x98021b20Efdb7ae2C57366010a6E0fDE207b4466' },
  audit_contract_obligation: { text: 'Supplier shall deliver 100 conforming units by 2026-12-31; payment net 30 days; late delivery attracts 2% per week.' },
  query_mining_intelligence: { query: 'bitcoin hashrate and difficulty' },
  arbitrate_mining_discrepancies: { site: 'Site A' },
  audit_creative_qa: { advertiserName: 'Acme Industrial', creativeCopy: 'Buy now and save 20% on all pumps.', spendAmountUsdc: 100 },
  scan_url_verdict: { url: 'https://example.com' },
  check_threat_indicator: { indicator: '8.8.8.8' },
  assess_transaction_risk: { transaction: '0xa2bdda9481da53e29c5392bbc1e5cd271d655c26e58f8913bbd2da3f8379da5f' },
  verify_ssl_certificate: { host: 'google.com' },
  lookup_cve_cvss: { cve_id: 'CVE-2021-44228' },
  assess_shipment_delay_risk: { shipment: '1Z999AA10123456784' },
  geolocate_ip: { ip: '8.8.8.8' },
  get_token_holder_count: { token: 'USDC' },
  detect_wash_trading: { subject: 'BTC/USDT' },
  cascade_incident_brief: { entity: 'Cloudflare' },
  cascade_infra_graph: { domain: 'cloudflare.com' },
  cascade_soci_context: { entity: 'Cloudflare' },
  cascade_replay: { as_of: '2026-12-01' },
  cascade_diff: { from: '2026-12-01', to: '2026-12-18' },
  answer_telegraph_knowledge: { question: 'What is the Telegraph protocol and how do miners settle?' }
};

// Several tools answer without an intent field, while the equivalent miner route states
// one. Probing the route makes the join possible, and the artifact records that the intent
// came from the route rather than from the tool response.
const TOOL_INTENT_ROUTE = {
  screen_sanctions: '/api/miner/sanctions-screen',
  lookup_corporate_registry: '/api/miner/corporate-registry',
  monitor_regulatory_filings: '/api/miner/regulatory-filing',
  reconcile_invoice: '/api/miner/invoice-reconcile',
  verify_receipt_provenance: '/api/miner/doc-authenticity'
};

const TX_RE = /^0x[0-9a-fA-F]{64}$/;
const EXPLORER = 'https://sepolia.etherscan.io/tx/';

let rpcId = 0;

async function mcpRequest(method, params, timeoutMs = 30000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': client },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const raw = await res.text();
  let body = null;
  try { body = JSON.parse(raw); } catch {
    // Some MCP transports answer with server-sent events; the JSON is on the data lines.
    const data = raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean).pop();
    if (data) { try { body = JSON.parse(data); } catch { /* leave null */ } }
  }
  return { httpStatus: res.status, body, raw };
}

async function verifyOnchain(txHash, rpcUrl) {
  if (!TX_RE.test(txHash || '')) return { verified: false, reason: 'hash is not a 32-byte hex transaction hash' };
  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [txHash] }),
      signal: AbortSignal.timeout(20000)
    });
    const body = await res.json();
    if (body.error) return { verified: false, reason: `rpc error: ${body.error.message}` };
    if (!body.result) return { verified: false, reason: 'no receipt on this chain (unmined, wrong chain, or pruned)' };
    return {
      verified: body.result.status === '0x1',
      reason: body.result.status === '0x1' ? 'receipt status 0x1' : `receipt status ${body.result.status} (reverted)`,
      block_number: parseInt(body.result.blockNumber, 16),
      from: body.result.from,
      to: body.result.to
    };
  } catch (e) {
    return { verified: false, reason: `rpc unreachable: ${e.message}` };
  }
}

function loadJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

async function probeIntentRoute(route, args) {
  const query = new URLSearchParams(Object.entries(args).map(([k, v]) => [k, String(v)])).toString();
  try {
    const res = await fetch(`${base}${route}${query ? `?${query}` : ''}`, {
      headers: { 'user-agent': client, accept: 'application/json' },
      signal: AbortSignal.timeout(25000)
    });
    const body = await res.json();
    return { route, httpStatus: res.status, intent: typeof body?.intent === 'string' ? body.intent : null };
  } catch (e) {
    return { route, httpStatus: 0, intent: null, error: e.message };
  }
}

async function runBatch() {
  const rpcUrl = argOf('rpc', 'https://sepolia.drpc.org');
  const limit = Number(argOf('limit', '0')) || 0;
  const batchStartedAt = new Date().toISOString();

  const listed = await mcpRequest('tools/list', {});
  const tools = listed.body?.result?.tools || [];
  if (!tools.length) {
    console.error(`tools/list returned no tools (http ${listed.httpStatus})`);
    console.error(listed.raw.slice(0, 300));
    return 1;
  }

  const settlements = loadJson('evidence/production-settlement-receipts.json')?.settlements || [];
  const escrow = loadJson('evidence/praman-escrow-v2-receipts.json');
  const selected = limit ? tools.slice(0, limit) : tools;

  const entries = [];
  for (const tool of selected) {
    const args = SAMPLE_ARGS[tool.name] || {};
    const t0 = Date.now();
    let httpStatus = 0;
    let payload = null;
    let transportError = null;
    let rpcError = null;
    try {
      const r = await mcpRequest('tools/call', { name: tool.name, arguments: args });
      httpStatus = r.httpStatus;
      rpcError = r.body?.error?.message || null;
      const text = r.body?.result?.content?.[0]?.text;
      if (text) { try { payload = JSON.parse(text); } catch { payload = { unparsed_text_head: text.slice(0, 200) }; } }
      if (!r.body) transportError = `unparseable response: ${r.raw.slice(0, 120)}`;
    } catch (e) {
      transportError = `${e.constructor.name}: ${e.message}`;
    }
    const ms = Date.now() - t0;

    let intent = typeof payload?.intent === 'string' ? payload.intent : null;
    let intentSource = intent ? 'tool_response' : null;
    let intentRoute = null;
    if (!intent && TOOL_INTENT_ROUTE[tool.name] && payload) {
      const probe = await probeIntentRoute(TOOL_INTENT_ROUTE[tool.name], args);
      if (probe.intent) {
        intent = probe.intent;
        intentSource = 'miner_route_probe';
        intentRoute = probe.route;
      }
    }
    const toolRefused = payload ? payload.ok === false : false;

    let tier = 'http_ok_only';
    let tierBasis = 'the call returned a JSON-RPC result and no settlement receipt exists for its intent';
    let linked = null;

    if (intent) {
      const matches = settlements.filter((s) => s.intent === intent && TX_RE.test(s.tx_hash || ''));
      if (matches.length) {
        const best = matches.find((m) => m.explorer_url) || matches[0];
        const check = await verifyOnchain(best.tx_hash, rpcUrl);
        linked = {
          relation: 'a prior paid mission for the same intent, not this call',
          intent,
          miner_id: best.miner_id,
          miner_name: best.miner_name,
          tx_hash: best.tx_hash,
          explorer_url: best.explorer_url || `${EXPLORER}${best.tx_hash}`,
          verified_onchain: check.verified,
          verification: check.reason,
          block_number: check.block_number ?? null,
          settlement_count_for_intent: matches.length
        };
        tier = check.verified ? 'onchain_tx_confirmed' : 'paid_escrow_receipt';
        tierBasis = check.verified
          ? `intent ${intent} has a recorded settlement and its transaction receipt is status 0x1 on ethereum-sepolia; the receipt is from a prior paid mission, not this call`
          : `intent ${intent} has a recorded settlement, but the transaction could not be confirmed on-chain in this run (${check.reason})`;
      } else {
        tierBasis = `the response declares intent ${intent}, which has no settlement receipt in evidence/production-settlement-receipts.json`;
      }
    } else if (payload && intentSource === 'miner_route_probe') {
      tierBasis = `the tool response declared no intent; ${intentRoute} declares ${intent}, which has no settlement receipt in evidence/production-settlement-receipts.json`;
    } else if (payload) {
      tierBasis = 'the response declares no intent and no equivalent miner route was probed, so no settlement receipt can be attached to it';
    }

    entries.push({
      tool: tool.name,
      http_status: httpStatus,
      ms,
      transport_ok: !transportError && httpStatus === 200 && Boolean(payload),
      tool_ok: Boolean(payload) && payload.ok !== false && !rpcError,
      tool_refused: toolRefused,
      transport_error: transportError,
      jsonrpc_error: rpcError,
      intent,
      intent_source: intentSource,
      intent_route: intentRoute,
      verdict: payload?.verdict ?? payload?.status ?? null,
      confidence: payload?.confidence ?? null,
      arguments_sent: args,
      call_payment: 'unpaid_call',
      evidence_tier: tier,
      tier_basis: tierBasis,
      linked_settlement: linked
    });
    console.log(`${tier.padEnd(20)} ${tool.name}${intent ? ` (${intent})` : ''}${transportError ? ` FAILED: ${transportError}` : ''}`);
  }

  const escrowTxs = (escrow?.transactions || []).map((t) => ({ ...t, tx_hash: t.tx_hash || t.txHash })).filter((t) => TX_RE.test(t.tx_hash || ''));
  const escrowVerified = [];
  for (const t of escrowTxs) {
    const check = await verifyOnchain(t.tx_hash, rpcUrl);
    escrowVerified.push({
      purpose: t.purpose,
      function: t.function,
      tx_hash: t.tx_hash,
      explorer_url: `${EXPLORER}${t.tx_hash}`,
      verified_onchain: check.verified,
      verification: check.reason,
      block_number: check.block_number ?? null
    });
  }

  const count = (fn) => entries.filter(fn).length;
  const artifact = {
    captured_at: batchStartedAt,
    kind: 'mcp_batch',
    endpoint: url,
    client: { name: client, version: client.split('/')[1] || null },
    network_label: 'paid_on_testnet',
    network: 'ethereum-sepolia',
    chain_id: 11155111,
    settlement_token: 'test-USDC',
    payment_for_this_run: false,
    payment_note: 'Every call in this artifact was free. Tiers describe settlement evidence that exists for the tool intent from prior paid missions; they are not receipts for these calls.',
    summary: {
      tools_listed: tools.length,
      calls_attempted: entries.length,
      transport_ok: count((e) => e.transport_ok),
      tool_ok: count((e) => e.tool_ok),
      tool_refused: count((e) => e.tool_refused),
      transport_errors: count((e) => Boolean(e.transport_error)),
      jsonrpc_errors: count((e) => Boolean(e.jsonrpc_error)),
      tiers: {
        http_ok_only: count((e) => e.evidence_tier === 'http_ok_only'),
        paid_escrow_receipt: count((e) => e.evidence_tier === 'paid_escrow_receipt'),
        onchain_tx_confirmed: count((e) => e.evidence_tier === 'onchain_tx_confirmed')
      },
      linked_settlements: count((e) => Boolean(e.linked_settlement)),
      onchain_verified_settlement_txs: count((e) => e.linked_settlement?.verified_onchain === true)
    },
    settlement_evidence: {
      source: 'evidence/production-settlement-receipts.json',
      total_recorded: settlements.length,
      intents_recorded: [...new Set(settlements.map((s) => s.intent))].sort(),
      escrow_v2: {
        source: 'evidence/praman-escrow-v2-receipts.json',
        contract: escrow?.contractAddress ?? null,
        deals: (escrow?.deals || []).length,
        transactions_recorded: escrowTxs.length,
        transactions_verified: escrowVerified.filter((t) => t.verified_onchain).length,
        transactions: escrowVerified
      }
    },
    tools: entries,
    environment: {
      node: process.version,
      git_commit: (() => { try { return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim(); } catch { return null; } })(),
      host: process.env.GITHUB_ACTIONS ? 'github-actions' : 'local',
      rpc: rpcUrl
    }
  };

  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${batchStartedAt.replace(/[:.]/g, '-')}-batch.json`);
  fs.writeFileSync(file, `${JSON.stringify(artifact, null, 2)}\n`);

  console.log(`\n${artifact.summary.transport_ok}/${artifact.summary.calls_attempted} calls answered, `
    + `${artifact.summary.tool_ok} with a usable answer, ${artifact.summary.transport_errors} transport errors`);
  console.log(`tiers: ${JSON.stringify(artifact.summary.tiers)}`);
  console.log(`escrow transactions confirmed on-chain: `
    + `${artifact.settlement_evidence.escrow_v2.transactions_verified}/${artifact.settlement_evidence.escrow_v2.transactions_recorded}`);
  console.log(`payment for this run: none (all calls free) -> ${file}`);
  return 0;
}

async function captureSingle() {
const startedAt = new Date().toISOString();
const requestUrl = question ? `${url}${url.includes('?') ? '&' : '?'}question=${encodeURIComponent(question)}` : url;
const request = {
  method,
  url: requestUrl,
  headers: { 'user-agent': client, accept: 'application/json' },
  body: bodyArg ? JSON.parse(bodyArg) : null
};

const t0 = Date.now();
let status = 0;
let responseBody = null;
let raw = '';
let error = null;
try {
  const res = await fetch(requestUrl, {
    method,
    headers: request.headers,
    body: method === 'GET' ? undefined : JSON.stringify(request.body ?? {}),
    signal: AbortSignal.timeout(30000)
  });
  status = res.status;
  raw = await res.text();
  try { responseBody = JSON.parse(raw); } catch { /* keep raw only */ }
} catch (e) {
  error = `${e.constructor.name}: ${e.message}`;
}
const ms = Date.now() - t0;

const find = (obj, keys) => {
  for (const k of keys) if (obj && obj[k] !== undefined && obj[k] !== null) return { key: k, value: obj[k] };
  return null;
};
const network = find(responseBody, ['chain', 'chain_id', 'network', 'network_id']);
// "amount" is not accounting: on a purchase-order answer it is the order value, not
// a fee, and counting it would report a settled mission that never settled.
const accounting = find(responseBody, ['cost', 'fee', 'fee_usd', 'fee_wei', 'paid', 'price', 'payment']);
const verdict = find(responseBody, ['verdict', 'match_label', 'status', 'answer']);
const confidence = find(responseBody, ['confidence', 'score']);

const evidence = {
  captured_at: startedAt,
  label,
  client: { name: client, version: client.split('/')[1] || null },
  request,
  response: { status, ms, body: responseBody, raw_head: responseBody ? undefined : raw.slice(0, 500), error },
  network,
  accounting,
  verdict,
  confidence,
  environment: {
    node: process.version,
    git_commit: (() => { try { return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim(); } catch { return null; } })(),
    host: process.env.GITHUB_ACTIONS ? 'github-actions' : 'local'
  }
};

const checklist = [
  ['mission request captured', Boolean(request.url && request.method)],
  ['mission response captured', status > 0 && Boolean(responseBody || raw)],
  ['response is a verdict, not an error', status === 200 && !error && Boolean(verdict)],
  ['client name and version recorded', Boolean(client && client.includes('/'))],
  ['network or chain id present in the response', Boolean(network)],
  ['accounting present in the response', Boolean(accounting)],
  ['confidence or score present in the response', Boolean(confidence)]
];
evidence.checklist = checklist.map(([item, ok]) => ({ item, ok }));

fs.mkdirSync(outDir, { recursive: true });
const file = path.join(outDir, `${startedAt.replace(/[:.]/g, '-')}-${label}.json`);
fs.writeFileSync(file, `${JSON.stringify(evidence, null, 2)}\n`);

for (const { item, ok } of evidence.checklist) console.log(`${ok ? 'PASS ' : 'MISSING'} ${item}`);
console.log(`\n${status} in ${ms} ms -> ${file}`);
console.log('Note: a miner endpoint answers with verdict, confidence and reason; chain id and fee');
console.log('are only present on a real Telegraph mission, so those two items stay MISSING until');
console.log('the specialist miners are registered and called through the protocol.');
process.exitCode = status === 200 && !error ? 0 : 1;
}

if (BATCH) process.exitCode = await runBatch();
else await captureSingle();
