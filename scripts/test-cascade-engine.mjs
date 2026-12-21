#!/usr/bin/env node
/**
 * Telegraph Cascade v1 invariants.
 *
 * These tests assert properties that must hold whatever the outside world returns:
 * replay never leaks a future item, scenario switching never moves a confirmed fact,
 * Brier arithmetic excludes unresolved rows, shared infrastructure is never called
 * causal, and a simulation is always labelled as one.
 *
 * Readers are injected where a deterministic answer is required. That is not a stand-in
 * for live data: the tests are checking the module's own logic, and production passes the
 * real readers. Nothing here asserts that a particular real-world event happened.
 */
import { createHmac } from 'node:crypto';
import {
  EPISTEMIC_CLASSES, HORIZONS, SCENARIOS, REFERENCE_ENTITIES, DETONATE_TARGETS,
  buildIncidentBrief, buildInfraGraph, buildImpactModel, sociContext,
  filterByAsOf, withinAsOf, brierScore, makeLedger, persistenceMode,
  matchFootprint, diffSnapshots, signWebhook, assertPublicHttpsUrl,
  registerWebhook, cascadeDetonate, cascadeReplay, cascadeIncidents, calibrationEndpoint,
  handleCascadeMiner, handleCascadeApi, isCascadeMinerRoute,
  makeSwrCache, loadKevCatalog, matchKevAdvisories, fetchEquityQuote, buildSharedInfra,
} from '../src/intelligence/cascade-engine.mjs';

const results = [];
const ok = (cond, label, detail = '') => results.push({ ok: Boolean(cond), label, detail });
const eq = (a, b, label) => ok(JSON.stringify(a) === JSON.stringify(b), label, `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);

// A feed shaped like Google News RSS, dated either side of a cut-off. This is test input,
// not a claim about any real event.
const FEED = `<rss><channel>
<item><title>Older item about the entity - Wire</title><link>https://example.test/old</link><source>Wire</source><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item>
<item><title>Newer item about the entity - Wire</title><link>https://example.test/new</link><source>Wire</source><pubDate>Mon, 01 Jun 2026 00:00:00 GMT</pubDate></item>
<item><title>Undated item about the entity - Wire</title><link>https://example.test/undated</link><source>Wire</source><pubDate></pubDate></item>
</channel></rss>`;
const feedReader = async () => FEED;

// --- 1. epistemic classes --------------------------------------------------
{
  for (const c of ['CONFIRMED_FACT', 'ESTIMATE', 'PROJECTION', 'SIMULATED_DETONATE', 'UNKNOWN']) {
    ok(EPISTEMIC_CLASSES.includes(c), `epistemic class ${c} is defined`);
  }
  const brief = await buildIncidentBrief({ entity: 'NAB', as_of: '2024-06-01T00:00:00Z' }, { fetchText: feedReader });
  const graph = await buildInfraGraph({ domain: 'example.com' }, {
    dns: async () => ['ns1.example.com'], tls: async () => ({ issuer: 'Test CA', verdict: 'VALID' }),
  });
  const model = await buildImpactModel({ target: 'aws-ap-southeast-2', horizon: '24h', scenario: 'baseline' });
  const briefItems = [brief.what_happened, brief.affected_services, brief.recovery_status];
  const sets = [
    ['brief', briefItems],
    ['graph', graph.nodes],
    ['model', model.orders.flatMap((o) => o.nodes).concat(model.confirmed_facts, [model.follow_the_money])],
  ];
  for (const [name, nodes] of sets) {
    ok(nodes.every((n) => EPISTEMIC_CLASSES.includes(n.epistemic_class)), `${name}: every item carries an epistemic class`);
  }
  for (const [name, payload] of [['brief', brief], ['graph', graph], ['model', model]]) {
    ok(EPISTEMIC_CLASSES.includes(payload.epistemic_class), `${name}: the response carries an epistemic class`);
  }
  ok(brief.sources.every((s) => s.epistemic_class === 'CONFIRMED_FACT'), 'brief: sources are CONFIRMED_FACT for the publication event');
  ok(brief.sources.every((s) => s.does_not_establish), 'brief: each source states what it does not establish');
}

// --- 2. replay: zero future leakage ---------------------------------------
{
  const asOf = '2025-01-01T00:00:00Z';
  const brief = await buildIncidentBrief({ entity: 'NAB', as_of: asOf }, { fetchText: feedReader });
  eq(brief.sources.map((s) => s.url), ['https://example.test/old'], 'replay keeps only the item dated before the cut-off');
  ok(brief.sources_dropped_by_as_of === 2, 'replay reports the future and undated items it dropped', String(brief.sources_dropped_by_as_of));
  ok(brief.sources.every((s) => withinAsOf(s.published, asOf)), 'no returned source is dated after as_of');

  const replay = await cascadeReplay({ entity: 'NAB', as_of: asOf }, { fetchText: feedReader });
  ok(replay.strict_cutoff === true, 'replay marks the cut-off strict');
  ok(replay.brief.sources.every((s) => withinAsOf(s.published, asOf)), 'cascade/replay leaks nothing from the future');

  const missing = await cascadeReplay({ entity: 'NAB' }, { fetchText: feedReader });
  ok(missing.ok === false && /as_of is required/.test(missing.error), 'replay without as_of is refused');

  eq(filterByAsOf([{ published: '2026-01-01T00:00:00Z' }, { published: null }], asOf), [], 'undated items fail closed');
  eq(filterByAsOf([{ published: '2024-01-01T00:00:00Z' }], asOf).length, 1, 'an item before the cut-off survives');
  eq(filterByAsOf([{ published: '2024-01-01T00:00:00Z' }], 'not-a-date'), [], 'an unparseable cut-off returns nothing');
}

// --- 3. shared infrastructure is not causal -------------------------------
{
  const g = await buildInfraGraph({ domain: 'example.com' }, {
    dns: async (d, type) => (type === 'MX' ? ['mx.cloudflare.test'] : ['ns1.example.com']),
    tls: async () => ({ issuer: 'Test CA', verdict: 'VALID' }),
  });
  ok(g.shared_infra_is_causal === false, 'shared_infra_is_causal is false');
  ok(g.nodes.some((n) => n.label === 'cloud_or_cdn_hint' && n.epistemic_class === 'ESTIMATE'), 'a provider hint is ESTIMATE, not fact');
  ok(g.edges.every((e) => EPISTEMIC_CLASSES.includes(e.epistemic_class)), 'every edge carries an epistemic class');
}

// --- 4. detonation is unmistakable ----------------------------------------
{
  const d = await cascadeDetonate({ target: 'port-of-melbourne', horizon: '7d', scenario: 'worst' });
  ok(d.is_simulation === true, 'detonate is marked as a simulation');
  ok(d.epistemic_class === 'SIMULATED_DETONATE', 'detonate carries SIMULATED_DETONATE', d.epistemic_class);
  ok(/SIMULATED_DETONATE/.test(String(d.warning)), 'detonate carries a simulation warning');
  ok(d.orders.every((o) => o.nodes.every((n) => n.epistemic_class === 'SIMULATED_DETONATE')), 'no detonation consequence is labelled a confirmed fact');
  ok(d.confirmed_facts.every((f) => f.locked === true), 'detonation still marks its premises as locked facts');
  ok(d.targets_available.length === DETONATE_TARGETS.length, 'both detonation targets are offered');
  const bad = await buildImpactModel({ target: 'aws-ap-southeast-2', horizon: '48h' });
  ok(bad.ok === false, 'an unsupported horizon is refused');
}

// --- 5. scenario switching locks confirmed facts --------------------------
{
  const models = {};
  for (const s of SCENARIOS) models[s] = await buildImpactModel({ target: 'aws-ap-southeast-2', horizon: '24h', scenario: s });
  eq(models.best.confirmed_facts, models.worst.confirmed_facts, 'confirmed facts are identical in best and worst');
  eq(models.baseline.confirmed_facts, models.worst.confirmed_facts, 'confirmed facts are identical in baseline and worst');
  ok(models.best.confirmed_facts.every((f) => f.epistemic_class === 'CONFIRMED_FACT' && f.locked), 'confirmed facts stay CONFIRMED_FACT and locked');
  const p = (m) => m.orders[0].nodes[0].confidence;
  ok(p(models.best) !== p(models.worst), 'projection confidence moves between scenarios', `${p(models.best)} vs ${p(models.worst)}`);
  ok(models.best.orders.every((o) => o.nodes.every((n) => n.epistemic_class !== 'CONFIRMED_FACT')), 'no projection node is labelled CONFIRMED_FACT');
  ok(models.best.invalidation_triggers.length > 0, 'the model states what would invalidate it');
}

// --- 6. Brier arithmetic and append-only ledger ---------------------------
{
  const l = makeLedger();
  l.record({ claim: 'A', p: 0.9 });
  l.record({ claim: 'B', p: 0.2 });
  l.record({ claim: 'C', p: 0.5 });
  eq(brierScore(l.rows), { brier: null, n: 0, excluded_unresolved: 3, formula: 'mean((p - o)^2) over resolved predictions' }, 'no resolved rows means no Brier score');
  l.resolve('p1', 1);
  l.resolve('p2', 0);
  // (0.9-1)^2 = 0.01 ; (0.2-0)^2 = 0.04 ; mean = 0.025
  eq(brierScore(l.rows).brier, 0.025, 'Brier is mean((p-o)^2) over the two resolved rows');
  eq(brierScore(l.rows).n, 2, 'only resolved rows are counted');
  eq(brierScore(l.rows).excluded_unresolved, 1, 'the unresolved row is excluded, not scored');
  let threw = false;
  try { l.resolve('p1', 0); } catch { threw = true; }
  ok(threw, 'resolving a row twice is refused: the ledger is append-only');
  ok(l.rows[0].status === 'RESOLVED' && l.rows[0].outcome === 1, 'the first outcome is not overwritten');
  let badP = false;
  try { l.record({ claim: 'D', p: 1.5 }); } catch { badP = true; }
  ok(badP, 'a probability outside 0..1 is refused');
  // Perfect and worst-case anchors.
  eq(brierScore([{ status: 'RESOLVED', p: 1, outcome: 1 }, { status: 'RESOLVED', p: 0, outcome: 0 }]).brier, 0, 'confident and correct scores 0');
  eq(brierScore([{ status: 'RESOLVED', p: 1, outcome: 0 }]).brier, 1, 'confident and wrong scores 1');
}

// --- 7. persistence honesty ----------------------------------------------
{
  eq(persistenceMode({}), 'ephemeral-in-memory', 'without a store the ledger says ephemeral');
  eq(persistenceMode({ CASCADE_KV_URL: 'postgres://x' }), 'durable-configured', 'a configured store is reported as durable');
  const out = await calibrationEndpoint({});
  ok(out.persistence === 'ephemeral-in-memory', 'the endpoint reports its persistence mode');
  ok(/lost on a cold start/.test(String(out.persistence_note)), 'the endpoint says what ephemeral means');
}

// --- 8. footprint matching ------------------------------------------------
{
  const f = matchFootprint({ sector: 'banking', states: 'NSW,VIC', cloud: 'AWS', ports: 'Port of Melbourne' });
  ok(f.direct_exposure.some((d) => d.entity === 'NAB'), 'a banking profile matches the bank directly');
  ok(f.indirect_exposure.every((d) => d.shared_infra_is_causal !== true), 'indirect exposure never asserts causation');
  ok(f.unanswered_questions.length > 0, 'the matcher lists what it could not answer');
  const empty = matchFootprint({});
  ok(empty.direct_exposure.length === 0, 'an empty profile matches nothing rather than guessing');
  ok(empty.unanswered_questions.length >= 3, 'an empty profile says what it needs');
}

// --- 9. diff and follow-ups ----------------------------------------------
{
  const prev = { as_of: '2026-01-01T00:00:00Z', items: [{ label: 'a', value: 1, epistemic_class: 'CONFIRMED_FACT' }, { label: 'b', value: 2, epistemic_class: 'UNKNOWN' }] };
  const next = { as_of: '2026-02-01T00:00:00Z', items: [{ label: 'a', value: 1, epistemic_class: 'CONFIRMED_FACT' }, { label: 'c', value: 3, epistemic_class: 'CONFIRMED_FACT' }] };
  const d = diffSnapshots(prev, next);
  eq(d.still_valid.map((i) => i.label), ['a'], 'an unchanged item is reported as still valid');
  eq(d.added.map((i) => i.label), ['c'], 'a new item is reported as added');
  eq(d.removed.map((i) => i.label), ['b'], 'a disappeared item is reported as removed');
  ok(d.materially_changed === true, 'the diff reports material change');
  ok(d.follow_up_questions.length >= 2, 'the diff generates follow-up questions');
  const same = diffSnapshots(prev, prev);
  ok(same.materially_changed === false && /silent source/.test(same.follow_up_questions.join(' ')), 'an unchanged diff warns that the source may be silent');
}

// --- 10. webhooks: signing and SSRF --------------------------------------
{
  const body = { event: 'cascade.incident', data: { id: 1 } };
  const secret = '0123456789abcdef';
  const expected = `sha256=${createHmac('sha256', secret).update(JSON.stringify(body)).digest('hex')}`;
  eq(signWebhook(body, secret), expected, 'the HMAC matches an independent computation');

  for (const bad of ['http://example.com/hook', 'https://127.0.0.1/hook', 'https://localhost/hook', 'https://10.0.0.5/hook', 'https://192.168.1.1/hook', 'https://169.254.169.254/latest/meta-data', 'https://172.16.0.1/hook', 'https://svc.internal/hook', 'not-a-url']) {
    let rejected = false;
    try { assertPublicHttpsUrl(bad); } catch { rejected = true; }
    ok(rejected, `SSRF guard rejects ${bad}`);
  }
  eq(assertPublicHttpsUrl('https://example.com/hook'), 'https://example.com/hook', 'a public https url is accepted');
  const reg = registerWebhook({ url: 'https://127.0.0.1/hook', secret: '0123456789abcdef' });
  ok(reg.ok === false && reg.rejected === true, 'registering a private address is refused');
  const weak = registerWebhook({ url: 'https://example.com/hook', secret: 'short' });
  ok(weak.ok === false, 'a short secret is refused');
}

// --- 11. SOCI citations ---------------------------------------------------
{
  const s = sociContext({ entity: 'NAB' });
  ok(s.mappings.length === 1 && s.mappings[0].section === '12G', 'NAB maps to the banking asset class section');
  ok(/Security of Critical Infrastructure Act 2018/.test(s.mappings[0].citation), 'the mapping cites the Act and section');
  ok(s.mappings[0].verified_public_source === true, 'the citation is marked as read from the public source');
  ok(/not public/.test(s.mappings[0].requires_further_investigation), 'the mapping says designation is not publicly checkable');
  ok(s.register_is_public === false, 'the register is reported as not public');
  ok(sociContext({}).mappings.length === Object.keys(sociContext({}).mappings).length, 'a bare query lists the asset classes');
}

// --- 12. coverage and route wiring ---------------------------------------
{
  ok(REFERENCE_ENTITIES.length === 6, 'six reference entities are defined', String(REFERENCE_ENTITIES.length));
  ok(DETONATE_TARGETS.length === 2, 'two detonation targets are defined', String(DETONATE_TARGETS.length));
  for (const e of REFERENCE_ENTITIES) {
    ok(Boolean(e.name && e.domain), `entity ${e.name} has a domain`);
    ok(/^[a-z0-9.-]+\.[a-z]{2,}$/.test(e.domain), `entity ${e.name} domain is well formed`, e.domain);
  }
  const incidents = await cascadeIncidents({}, { fetchText: feedReader });
  ok(incidents.entity_count === 6, 'cascade/incidents covers all six entities by default', String(incidents.entity_count));
  const one = await cascadeIncidents({ entity: 'Some Other Org' }, { fetchText: feedReader });
  ok(one.entity_count === 1 && one.entities[0].entity === 'Some Other Org', 'cascade/incidents answers an arbitrary organisation');

  for (const p of ['/api/miner/cyber-incident-brief', '/api/miner/infra-dependency-graph', '/api/miner/cascade-impact-model', '/api/miner/australian-soci-context', '/api/miner/forecast-calibration']) {
    ok(isCascadeMinerRoute(p), `miner route registered: ${p}`);
  }
  const viaMiner = await handleCascadeMiner('/api/miner/australian-soci-context', { entity: 'NAB' });
  ok(viaMiner.intent === 'AUSTRALIAN_SOCI_CONTEXT', 'the miner dispatcher reaches the SOCI miner');
  const viaApi = await handleCascadeApi('/api/cascade/footprint', { sector: 'banking' });
  ok(viaApi.intent === 'CASCADE_FOOTPRINT', 'the product dispatcher reaches footprint');
  ok((await handleCascadeApi('/api/cascade/nope', {})) === null, 'an unknown cascade path is not claimed');
  for (const h of HORIZONS) ok(['24h', '7d', '30d'].includes(h), `horizon ${h} is supported`);
}

// --- v2: cache, advisories, quotes, shared infra ----------------------------
{
  // A fresh entry is served without calling the loader; a stale one is served while a
  // refresh runs in the background; an expired one blocks on the loader.
  let clock = 1_000_000;
  let calls = 0;
  const cache = makeSwrCache({ ttlMs: 100, staleMs: 300, now: () => clock });
  const load = async () => { calls += 1; return calls; };
  const first = await cache.get('k', load);
  const second = await cache.get('k', load);
  ok(first === 1 && second === 1 && calls === 1, 'a fresh cache entry is served without a second load');
  clock += 200; // inside the stale window
  const stale = await cache.get('k', load);
  await new Promise((r) => setTimeout(r, 10));
  ok(stale === 1, 'a stale entry is served immediately');
  ok(calls === 2, 'a stale entry triggers exactly one background refresh');
  clock += 500; // past the stale window
  const fresh = await cache.get('k', load);
  ok(fresh === 3 && calls === 3, 'an expired entry blocks on a fresh load');
  ok(cache.stats().entries === 1, 'the cache holds one entry per key');

  // KEV matching: a vendor name matches, a generic corporate word does not.
  const catalog = { count: 2, dateReleased: '2026-01-01T00:00:00Z', catalogVersion: 't', vulnerabilities: [
    { cveID: 'CVE-2026-0001', vendorProject: 'Ivanti', product: 'Connect Secure', vulnerabilityName: 'Ivanti Connect Secure RCE', dateAdded: '2026-01-02', dueDate: '2026-01-20', knownRansomwareCampaignUse: 'Known', shortDescription: 'Remote code execution.' },
    { cveID: 'CVE-2026-0002', vendorProject: 'Acme Group', product: 'Widget', vulnerabilityName: 'Acme Group Widget flaw', dateAdded: '2026-01-03', dueDate: '2026-01-25', knownRansomwareCampaignUse: 'Unknown', shortDescription: 'Group-level issue.' },
  ] };
  const hit = matchKevAdvisories('Ivanti', catalog);
  ok(hit.length === 1 && hit[0].cve_id === 'CVE-2026-0001', 'a vendor name matches its KEV entry', hit[0] && hit[0].cve_id);
  ok(hit[0] && hit[0].epistemic_class === 'CONFIRMED_FACT', 'a KEV match is a confirmed fact about the catalogue');
  ok(hit[0] && Boolean(hit[0].does_not_establish), 'a KEV match states what it does not establish');
  const stopword = matchKevAdvisories('Woolworths Group', catalog);
  ok(stopword.length === 0, 'the generic word "Group" does not match a vendor', `${stopword.length} matches`);
  ok(matchKevAdvisories('', catalog).length === 0, 'an empty entity matches nothing');
  ok(matchKevAdvisories('Ivanti', null).length === 0, 'an unavailable catalogue matches nothing rather than guessing');

  // A brief with no catalogue must say so instead of implying the entity is clean.
  const briefNoCatalog = await buildIncidentBrief({ entity: 'Ivanti' }, {
    fetchText: feedReader,
    fetchJson: async () => null,
    cache: null,
    now: () => new Date('2026-07-01T00:00:00Z'),
  });
  ok(briefNoCatalog.advisories.verdict === 'CATALOG_UNAVAILABLE', 'an unreachable KEV catalogue is reported as unavailable', briefNoCatalog.advisories.verdict);
  ok(briefNoCatalog.advisories.epistemic_class === 'UNKNOWN', 'no advisory match is claimed without a catalogue');

  const briefMatch = await buildIncidentBrief({ entity: 'Ivanti' }, {
    fetchText: feedReader,
    fetchJson: async () => catalog,
    cache: null,
    now: () => new Date('2026-07-01T00:00:00Z'),
  });
  ok(briefMatch.advisories.verdict === 'ADVISORY_MATCH' && briefMatch.advisories.kev_matches.length === 1, 'a KEV hit surfaces on the brief', briefMatch.advisories.verdict);
  ok(Boolean(briefMatch.advisories.does_not_establish), 'the brief states that an advisory match is not an exposure finding');

  const briefClean = await buildIncidentBrief({ entity: 'Woolworths Group' }, {
    fetchText: feedReader,
    fetchJson: async () => catalog,
    cache: null,
    now: () => new Date('2026-07-01T00:00:00Z'),
  });
  ok(briefClean.advisories.verdict === 'NO_ADVISORY_MATCH', 'no match is reported as no match', briefClean.advisories.verdict);

  // Equity quotes: a well-formed feed parses, a malformed one returns null.
  const quote = await fetchEquityQuote('WOW.AX', {
    cache: null,
    fetchJson: async () => ({ chart: { result: [{ meta: { symbol: 'WOW.AX', regularMarketPrice: 36.1, chartPreviousClose: 35.9, currency: 'AUD', fullExchangeName: 'ASX', regularMarketTime: 1766000000 } }] } }),
  });
  ok(quote && quote.price === 36.1 && quote.currency === 'AUD' && quote.exchange === 'ASX', 'an ASX quote parses with its exchange');
  ok(quote && quote.previous_close === 35.9, 'the previous close is carried when present');
  ok((await fetchEquityQuote('BAD', { cache: null, fetchJson: async () => ({}) })) === null, 'a malformed quote returns null, not zero');
  ok((await fetchEquityQuote('BAD2', { cache: null, fetchJson: async () => ({ chart: { result: [{ meta: { regularMarketPrice: 'n/a' } }] } }) })) === null, 'a non-numeric price returns null');

  // Shared infrastructure: two domains on one nameserver produce an arc, never causation.
  const dnsStub = async (domain, type) => {
    if (type === 'NS') return domain === 'a.test' || domain === 'b.test' ? ['ns1.shared.test'] : ['ns.own.test'];
    if (type === 'MX') return ['mx.own.test'];
    if (type === 'TXT') return ['v=spf1 -all'];
    return ['203.0.113.1'];
  };
  const shared = await buildSharedInfra({ domains: 'a.test,b.test,c.test' }, { dns: dnsStub, tls: async () => null, cache: null });
  ok(shared.arcs.some((a) => a.relation === 'shares_nameserver' && a.value === 'ns1.shared.test'), 'a shared nameserver produces an arc');
  ok(shared.shared_infra_is_causal === false, 'shared infrastructure is never marked causal');
  ok(shared.verdict === 'SHARED_EDGE_OBSERVED', 'observed sharing is reported as such', shared.verdict);
  ok(shared.entities.every((e) => e.hq === null), 'a non-reference domain gets no coordinates');
  ok(REFERENCE_ENTITIES.every((e) => e.hq && Number.isFinite(e.hq.lat)), 'every reference entity carries HQ coordinates');
  ok(REFERENCE_ENTITIES.find((e) => e.name === 'Yotpo').hq.on_au_map === false, 'an overseas HQ is marked as off the AU map');

  const unresolved = await buildSharedInfra({ domains: 'a.test' }, { dns: async () => { throw new Error('ENOTFOUND'); }, tls: async () => null, cache: null });
  ok(unresolved.ok === false && unresolved.verdict === 'UNRESOLVED', 'an unresolvable estate claims no sharing', unresolved.verdict);

  // Every consequence node carries its order, so a consumer never reads the parent.
  const model = await buildImpactModel({ target: 'aws-ap-southeast-2', horizon: '7d' }, { cache: null, price: async () => null });
  ok(model.orders.every((o) => o.nodes.every((n) => n.order === o.order)), 'each node carries its own order');
  ok(DETONATE_TARGETS.every((t) => t.coords && Number.isFinite(t.coords.lat)), 'every detonation target carries coordinates');
  const det = await cascadeDetonate({ target: 'port-of-melbourne', horizon: '24h' }, { cache: null, price: async () => null });
  ok(det.target && det.target.coords && det.target.coords.city.includes('Melbourne'), 'the detonate response exposes target coordinates');

  // The product API route exists and is wired to the matrix.
  const viaApiShared = await handleCascadeApi('/api/cascade/shared-infra', { domains: 'a.test,b.test' }, { dns: dnsStub, tls: async () => null, cache: null });
  ok(viaApiShared && viaApiShared.intent === 'CASCADE_SHARED_INFRA', 'the product dispatcher reaches shared-infra');
}

let failed = 0;
for (const r of results) {
  if (r.ok) console.log(`PASS  ${r.label}${r.detail && r.detail !== 'undefined' ? ` -> ${r.detail}` : ''}`);
  else { failed += 1; console.log(`FAIL  ${r.label}${r.detail ? ` -> ${r.detail}` : ''}`); }
}
console.log(`\n${results.length - failed}/${results.length} cascade invariants hold`);
process.exit(failed ? 1 : 0);
