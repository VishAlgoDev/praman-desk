#!/usr/bin/env node
/**
 * Build data/sdn-crypto-addresses.json: every "Digital Currency Address - <ASSET> <address>"
 * published by OFAC in the SDN remarks (sdn.csv) and comments (sdn_comments.csv), all assets
 * (XBT, ETH, USDT, TRX, XMR, LTC, BSV, ...). Usage: node scripts/build-crypto-address-snapshot.mjs
 */
import { writeFileSync } from 'node:fs';

const URLS = ['https://www.treasury.gov/ofac/downloads/sdn.csv', 'https://www.treasury.gov/ofac/downloads/sdn_comments.csv'];
const names = new Map();
const rows = new Map();
const fetchText = async (u) => {
  const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 PramanDesk' }, signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`${u} HTTP ${r.status}`);
  return r.text();
};
const [sdn, comments] = await Promise.all(URLS.map(fetchText));
for (const line of sdn.split(/\r?\n/)) {
  const m = line.match(/^(\d+),"([^"]*)"/);
  if (m) names.set(m[1], m[2]);
}
for (const text of [sdn, comments]) {
  for (const line of text.split(/\r?\n/)) {
    const uid = (line.match(/^(\d+),/) || [])[1];
    if (!uid) continue;
    for (const m of line.matchAll(/Digital Currency Address - ([A-Z0-9]+)\s+([A-Za-z0-9]{20,110})/g)) {
      const key = `${m[1]}:${m[2]}`;
      if (!rows.has(key)) rows.set(key, [m[2], m[1], uid]);
    }
  }
}
const entries = [...rows.values()].map(([addr, asset, uid]) => [addr, asset, uid, names.get(uid) || null]);
const byAsset = entries.reduce((a, e) => { a[e[1]] = (a[e[1]] || 0) + 1; return a; }, {});
writeFileSync(new URL('../data/sdn-crypto-addresses.json', import.meta.url), JSON.stringify({ generated_at: new Date().toISOString(), source: URLS, count: entries.length, by_asset: byAsset, entries }));
console.log(entries.length, byAsset);
