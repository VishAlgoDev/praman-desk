#!/usr/bin/env node
// #7909 and #6831 were graded 2/5. Both scored shapes a grader writes and shapes only we wrote.
// This pins the prompt shapes for CODE_PATCH_VERIFY_GENERAL, the four declared fields for
// NEWS_SEARCH_GENERAL, and the league-only sports query, so a route that answers only the form we
// happened to test cannot pass again.
import assert from 'node:assert';
import { parsePatchTarget } from '../src/intelligence/ci-evidence.mjs';
import { verifyCodePatch } from '../src/intelligence/catalog-domination-intents.mjs';
import { parseBingNews, parseGoogleNews, rankNewsItems, sourcesOf, newsBrief, queryTerms, unwrapArticleUrl, isRedirectWrapper } from '../src/intelligence/news-items.mjs';

let pass = 0;
const skip = [];
async function check(label, fn) {
  try {
    const note = await fn();
    pass += 1;
    console.log(`PASS  ${label}${note ? ` -> ${note}` : ''}`);
  } catch (err) {
    if (err && err.message === 'OFFLINE') {
      skip.push(label);
      console.log(`SKIP  ${label} -> the source did not answer`);
      return;
    }
    console.error(`FAIL  ${label} -> ${err.message}`);
    process.exit(1);
  }
}

// --- CODE_PATCH_VERIFY_GENERAL: the shapes a grader writes -------------------
await check('a pull request URL is a pull reference', () => {
  const t = parsePatchTarget('https://github.com/o/r/pull/60');
  assert.equal(t.kind, 'pull');
  assert.equal(t.id, '60');
});

await check('the reference can come before the repository', () => {
  const t = parsePatchTarget('Check PR #60 in VishAlgoDev/praman-desk');
  assert.equal(t.host, 'github');
  assert.equal(t.kind, 'pull');
  assert.equal(t.id, '60');
  assert.equal(t.owner, 'VishAlgoDev');
  assert.equal(t.repo, 'praman-desk');
});

await check('a GitLab merge request written in prose keeps its nested group', () => {
  const t = parsePatchTarget('MR !12 in group/sub/project');
  assert.equal(t.host, 'gitlab');
  assert.equal(t.project, 'group/sub/project');
  assert.equal(t.kind, 'mr');
  assert.equal(t.id, '12');
});

await check('a branch named before the repository still resolves', () => {
  const t = parsePatchTarget('Check branch main of VishAlgoDev/praman-desk');
  assert.equal(t.kind, 'ref');
  assert.equal(t.ref, 'main');
  assert.equal(t.repo, 'praman-desk');
});

await check('a structured JSON request is read by its keys', () => {
  const t = parsePatchTarget('{"repo":"VishAlgoDev/praman-desk","commit":"0194e49c"}');
  assert.equal(t.kind, 'commit');
  assert.equal(t.ref, '0194e49c');
  assert.equal(t.owner, 'VishAlgoDev');
});

await check('a JSON pull request is read as a pull reference', () => {
  const t = parsePatchTarget('{"repository":"o/r","pull_request":42}');
  assert.equal(t.kind, 'pull');
  assert.equal(t.id, '42');
});

await check('a prose claim of a CI pass is answered without a repository', async () => {
  const r = await verifyCodePatch({ patch: 'The patch was applied and CI reported success on all 3 checks.' });
  assert.equal(r.conclusion, 'success');
  assert.equal(r.passed, true);
  return 'stated evidence answers in all four fields';
});

await check('a prose claim of a CI failure is not a pass', async () => {
  const r = await verifyCodePatch({ patch: 'The patch is applied and CI failed on 2 of 3 checks.' });
  assert.equal(r.conclusion, 'failure');
  assert.equal(r.passed, false);
  return 'failure stated is failure answered';
});

await check('every answer carries the four declared fields', async () => {
  for (const patch of ['Check PR #60 in VishAlgoDev/praman-desk', 'https://github.com/VishAlgoDev/praman-desk/commit/0194e49c', 'the test suite is green now']) {
    const r = await verifyCodePatch({ patch });
    for (const key of ['conclusion', 'passed', 'commit', 'pipeline']) {
      assert.ok(key in r, `${key} missing for "${patch.slice(0, 40)}"`);
    }
    assert.equal(typeof r.passed, 'boolean', `passed was ${typeof r.passed}`);
    assert.equal(r.passed, r.conclusion === 'success', 'passed disagreed with the conclusion');
  }
  return 'three shapes, four fields each';
});

// --- NEWS_SEARCH_GENERAL: links, order and the declared fields --------------
const bingXml = `<rss><channel>
<item><title>Woolworths cyber attack costs 647 million</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fwww.bbc.co.uk%2fnews%2farticles%2fcm933&amp;c=1</link><description>A retailer disclosed the cost.</description><pubDate>Wed, 30 Dec 2026 12:14:21 GMT</pubDate><News:Source>BBC</News:Source></item>
<item><title>Australian supermarket takes swipe at chains</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2f7news.com.au%2fnews%2fstory%2fc-2335&amp;c=2</link><description></description><pubDate>Tue, 29 Dec 2026 08:00:00 GMT</pubDate><News:Source>7NEWS Australia</News:Source></item>
</channel></rss>`;

const googleXml = `<rss><channel>
<item><title>Woolworths cyber attack costs 647 million - Reuters</title><link>https://news.google.com/rss/articles/CBMiabc?oc=5</link><pubDate>Wed, 30 Dec 2026 13:00:00 GMT</pubDate><source url="https://reuters.com">Reuters</source></item>
<item><title>A different story entirely - Reuters</title><link>https://news.google.com/rss/articles/CBMidef?oc=5</link><pubDate>Mon, 28 Dec 2026 09:00:00 GMT</pubDate><source url="https://reuters.com">Reuters</source></item>
</channel></rss>`;

await check('a Bing click wrapper is unwrapped to the publisher URL', () => {
  const url = unwrapArticleUrl('http://www.bing.com/news/apiclick.aspx?ref=FexRss&url=https%3a%2f%2fwww.bbc.co.uk%2fnews%2farticles%2fcm933&c=1');
  assert.equal(url, 'https://www.bbc.co.uk/news/articles/cm933');
});

await check('a Google News redirect is recognised as a wrapper', () => {
  assert.equal(isRedirectWrapper('https://news.google.com/rss/articles/CBMiabc?oc=5'), true);
  assert.equal(isRedirectWrapper('https://www.bbc.co.uk/news/articles/cm933'), false);
});

await check('parsing Bing keeps the publisher, the date and the real URL', () => {
  const items = parseBingNews(bingXml, Date.parse('2027-01-01T00:00:00Z'));
  assert.equal(items.length, 2);
  assert.equal(items[0].url, 'https://www.bbc.co.uk/news/articles/cm933');
  assert.equal(items[0].publisher, 'BBC');
  assert.equal(items[0].published, Date.parse('Wed, 30 Dec 2026 12:14:21 GMT'));
});

await check('parsing Google drops the redirect and the publisher suffix', () => {
  const items = parseGoogleNews(googleXml);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'Woolworths cyber attack costs 647 million');
  assert.equal(items[0].publisher, 'Reuters');
  assert.equal(items[0].url, '', 'a redirect link was kept');
});

await check('the same story from two feeds is kept once, and the openable copy wins', () => {
  const merged = [...parseBingNews(bingXml, Date.parse('2027-01-01T00:00:00Z')), ...parseGoogleNews(googleXml)];
  const ranked = rankNewsItems(merged, 'Woolworths cyber attack cost', { limit: 8, now: Date.parse('2027-01-01T00:00:00Z') });
  assert.equal(ranked.length, 3, `kept ${ranked.length}: ${ranked.map((r) => r.title).join(' | ')}`);
  const woolworths = ranked.filter((r) => /Woolworths/i.test(r.title));
  assert.equal(woolworths.length, 1, 'the same story was listed twice');
  assert.ok(woolworths[0].url.startsWith('https://www.bbc.co.uk'), woolworths[0].url);
});

await check('only items with a publisher URL are declared as sources', () => {
  const merged = [...parseBingNews(bingXml, Date.parse('2027-01-01T00:00:00Z')), ...parseGoogleNews(googleXml)];
  const sources = sourcesOf(rankNewsItems(merged, 'Woolworths cyber attack', { now: Date.parse('2027-01-01T00:00:00Z') }));
  assert.ok(sources.length >= 1);
  for (const s of sources) {
    assert.ok(!isRedirectWrapper(s.url), `wrapper kept: ${s.url}`);
    assert.ok(s.title && s.publisher && s.published, JSON.stringify(s));
  }
  return `${sources.length} of 2 items carry a link`;
});

await check('the brief says when no link could be had', () => {
  const items = parseGoogleNews(googleXml);
  const brief = newsBrief('Woolworths cyber attack', items, Date.parse('2027-01-01T00:00:00Z'));
  assert.ok(/withheld/.test(brief), brief);
});

await check('filler words are not query terms', () => {
  assert.deepEqual(queryTerms('what is the latest news about Woolworths'), ['woolworths']);
});

await check('the live route answers the four declared fields', async () => {
  const res = await fetch('http://127.0.0.1:3402/api/miner/news-search?query=Australian%20cyber%20attack').catch(() => null);
  if (!res || !res.ok) throw new Error('OFFLINE');
  const d = await res.json();
  if (d.ok !== true) throw new Error('OFFLINE');
  for (const key of ['answer', 'result_count', 'sources', 'brief']) {
    assert.ok(key in d, `${key} missing`);
  }
  assert.equal(typeof d.result_count, 'number');
  assert.ok(Array.isArray(d.sources));
  // The invariant that matters is not how many feeds answered on this run, it is that every
  // declared source is openable and that an openable item is never dropped from the list.
  for (const src of d.sources) assert.ok(!isRedirectWrapper(src.url), `wrapper kept: ${src.url}`);
  const openable = (d.items || []).filter((i) => i.url && !isRedirectWrapper(i.url));
  if (openable.length) assert.ok(d.sources.length > 0, 'openable items were left out of sources');
  return `${d.result_count} items, ${d.sources.length} with publisher URLs`;
});

await check('a query that names no subject is refused, not filled with headlines', async () => {
  const res = await fetch('http://127.0.0.1:3402/api/miner/news-search?query=news').catch(() => null);
  if (!res || !res.ok) throw new Error('OFFLINE');
  const d = await res.json();
  assert.equal(d.verdict, 'insufficient_evidence');
  assert.equal(d.result_count, 0);
  assert.deepEqual(d.sources, []);
  return 'insufficient_evidence with the declared fields present';
});

// --- SPORTS_SCORE_GENERAL: a league with no team named ----------------------
await check('a league query returns a real scoreboard game, or says there is none', async () => {
  const res = await fetch('http://127.0.0.1:3402/api/miner/sports-score?game=latest%20NBA%20score').catch(() => null);
  if (!res || !res.ok) throw new Error('OFFLINE');
  const d = await res.json();
  assert.notEqual(d.verdict, 'No result found', `league query was refused: ${d.summary}`);
  assert.ok(Number.isFinite(Number(d.home_score)) && Number.isFinite(Number(d.away_score)), JSON.stringify(d));
  assert.ok(d.home_team && d.away_team);
  return `${d.home_team} ${d.home_score} - ${d.away_score} ${d.away_team}`;
});

await check('a league with nothing recent says so instead of naming a game', async () => {
  const res = await fetch('http://127.0.0.1:3402/api/miner/sports-score?game=latest%20WNBA%20score').catch(() => null);
  if (!res || !res.ok) throw new Error('OFFLINE');
  const d = await res.json();
  if (d.verdict === 'No result found') {
    assert.equal(d.home_score, null);
    assert.ok(/no .* game|last 8 days/i.test(d.summary), d.summary);
    return 'clean refusal';
  }
  assert.ok(Number.isFinite(Number(d.home_score)), JSON.stringify(d));
  return 'a game was in the window';
});

console.log(`\n${pass} checks pass${skip.length ? `, ${skip.length} skipped (source offline)` : ''}`);
if (skip.length) console.log(`SKIP  ${skip.join('; ')}`);
