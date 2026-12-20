#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadOrCreateWallet } from './init-wallet.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const bundlePath = path.join(rootDir, 'eval', 'truth-sources', 'upload-bundle-21.jsonl');
const evidencePath = path.join(rootDir, 'evidence', 'evalpool-truth-sources-21-receipt.json');

const NODE_URL = process.env.TELEGRAPH_NODE_URL || 'https://devnode.telegraphprotocol.com';
const CHAIN_ID = '11155111';
const probeOnly = process.argv.includes('--probe-one');
const filterIntent = process.argv.find((a) => a.startsWith('--intent='))?.split('=')[1] || null;

async function submitRow(account, address, intentId, rowLine) {
  const bodyBuffer = Buffer.from(rowLine.trim() + '\n', 'utf8');
  const bodySha256 = crypto.createHash('sha256').update(bodyBuffer).digest('hex').toLowerCase();
  const nonce = crypto.randomBytes(16).toString('hex');
  const message = [
    'Telegraph eval-pool submission v1',
    `intent_id: ${intentId}`,
    `body_sha256: ${bodySha256}`,
    `nonce: ${nonce}`,
    `chain_id: ${CHAIN_ID}`,
  ].join('\n');

  const signature = await account.signMessage({ message });
  const url = `${NODE_URL}/api/evalpool/submissions?intent_id=${encodeURIComponent(intentId)}&submitter=${encodeURIComponent(address)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-ndjson',
      'X-Evalpool-Signature': signature,
      'X-Evalpool-Nonce': nonce,
    },
    body: bodyBuffer,
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 500) }; }
  return { intentId, status: res.status, ok: res.ok, bodySha256, nonce, response: json };
}

async function main() {
  const { account, address } = loadOrCreateWallet();
  const lines = fs.readFileSync(bundlePath, 'utf8').split(/\r?\n/).filter((l) => l.trim());
  const rows = lines.map((line) => {
    const parsed = JSON.parse(line);
    const intentId = parsed?.source?.semantics?.supported_intents?.[0];
    if (!intentId) throw new Error('Row missing supported_intents[0]');
    return { intentId, line };
  });

  const targetRows = probeOnly
    ? [rows.find((r) => r.intentId === (filterIntent || 'FX_NOW_EUR')) || rows[0]]
    : rows;

  console.log(`Submitting ${targetRows.length} truth-source row(s) as ${address} to ${NODE_URL}...`);
  const results = [];
  for (const row of targetRows) {
    const r = await submitRow(account, address, row.intentId, row.line);
    console.log(`[${r.intentId}] HTTP ${r.status} -> ${JSON.stringify(r.response)}`);
    results.push(r);
    if (probeOnly && !r.ok) process.exit(1);
  }

  if (!probeOnly) {
    fs.writeFileSync(evidencePath, JSON.stringify({
      timestamp: new Date().toISOString(),
      submitter: address,
      chainId: CHAIN_ID,
      nodeUrl: NODE_URL,
      total: results.length,
      succeeded: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      results,
    }, null, 2));
    console.log(`Saved ${evidencePath}: ${results.filter((r) => r.ok).length}/${results.length} succeeded`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
