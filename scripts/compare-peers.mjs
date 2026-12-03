#!/usr/bin/env node
/**
 * Compare our answer with the top-scoring Devnode peers for one intent.
 * Usage: node scripts/compare-peers.mjs <INTENT_ID> "<query-string as sent by grader, e.g. query=...&ip=...>" [topN]
 * Finds the peers with the best latest-epoch score for the intent, picks the endpoint whose
 * description names the intent family, and calls it with the same query string.
 */
const [intent, qs = '', topN = '3'] = process.argv.slice(2);
if (!intent) { console.error('usage: compare-peers.mjs INTENT "query=..." [topN]'); process.exit(1); }
const j = await (await fetch('https://devnode.telegraphprotocol.com/api/miners?limit=10000')).json();
const miners = j.miners || j.data || j;
const family = intent.replace(/_GENERAL$/, '');
const scored = [];
for (const m of miners) {
  const s = (m.scores || []).filter(x => x.intent_id === intent).sort((a, b) => b.epoch_id - a.epoch_id)[0];
  if (s) scored.push({ m, s });
}
scored.sort((a, b) => b.s.epoch_id - a.s.epoch_id || b.s.score - a.s.score);
const pick = scored.filter(x => x.m.id !== '6314').slice(0, Number(topN));
const mine = scored.find(x => x.m.id === '6314');
console.log(`# ${intent}: ours ${mine ? `${mine.s.score} (rank ${mine.s.rank}, epoch ${mine.s.epoch_id})` : 'unscored'}`);
for (const { m, s } of [...pick, ...(mine ? [mine] : [])]) {
  const ep = (m.endpoints || []).find(e => new RegExp(`\\b${family}\\b`).test(e.description || '')) || (m.endpoints || [])[0];
  if (!ep) continue;
  const url = `${String(m.base_url).replace(/\/$/, '')}${ep.path}${qs ? `?${qs}` : ''}`;
  let body = '';
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'Go-http-client/2.0', Accept: 'application/json' } });
    body = await r.text();
    try {
      const o = JSON.parse(body);
      const map = m.signal_mapping || {};
      const pickF = k => (k && o[k] !== undefined ? o[k] : undefined);
      body = JSON.stringify({ answer: pickF(map.label_field) ?? o.answer ?? o.verdict, confidence: pickF(map.confidence_field) ?? o.confidence, summary: pickF(map.reason_field) ?? o.summary ?? o.explanation }).slice(0, 1400);
    } catch { body = body.slice(0, 600); }
    console.log(`\n## ${m.slug} (#${m.id}) score ${s.score} rank ${s.rank} -> ${ep.path} [${r.status}]\n${body}`);
  } catch (e) {
    console.log(`\n## ${m.slug} (#${m.id}) ERR ${e.message}`);
  }
}
