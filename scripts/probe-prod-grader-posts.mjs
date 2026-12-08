#!/usr/bin/env node
const cases = [
  ['vendor-verify', '/api/miner/vendor-verify', { company_name: 'Siemens AG', vat_id: 'DE129274202' }],
  ['cve-lookup', '/api/miner/cve-lookup', { cve_id: 'CVE-2024-3094' }],
  ['url-scan', '/api/miner/url-scan', { url: 'https://paypa1.com/login' }],
];
const base = process.argv[2] || 'https://praman-desk-live.vercel.app';
for (const [name, path, body] of cases) {
  const r = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    j = { raw: text.slice(0, 120) };
  }
  console.log(name, r.status, j.error || j.ok || j.valid || j.verdict || j.safe);
}