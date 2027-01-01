/**
 * News items for NEWS_SEARCH_GENERAL.
 *
 * The contract declares answer, result_count, sources and brief. `sources` is the field that has to
 * carry a reader to the story, so an item only counts when its link is the publisher's own address.
 * Bing News RSS hands out a real article URL inside its click wrapper, Google News RSS hands out
 * only a JavaScript redirect, so the two feeds are used for different jobs: Bing supplies the links,
 * Google supplies titles for the freshness note.
 *
 * Everything here is pure so the parsing, the deduplication and the ranking are testable without
 * the network.
 */

const NAMED = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };

export function decodeEntities(text) {
  return String(text || '')
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => NAMED[name.toLowerCase()] ?? m)
    // A feed that encodes a NUL or another control code leaves a character no renderer shows but
    // every reader echoes back, and a headline carrying it cannot be quoted or matched.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pull the publisher URL out of a Bing click wrapper, or return the link unchanged. */
export function unwrapArticleUrl(link) {
  const raw = decodeEntities(link);
  if (!raw) return '';
  try {
    const u = new URL(raw);
    const inner = u.searchParams.get('url') || u.searchParams.get('u') || '';
    if (/bing\.com$/i.test(u.hostname) && /(?:apiclick|news\/apiclick)/i.test(u.pathname) && inner) {
      const target = decodeURIComponent(inner);
      return /^https?:\/\//i.test(target) ? target : '';
    }
    return raw;
  } catch {
    return '';
  }
}

/** True when a link is a search engine redirect rather than the publisher's page. */
export function isRedirectWrapper(url) {
  try {
    const u = new URL(url);
    return /(^|\.)(bing\.com|news\.google\.com|google\.com|duckduckgo\.com|r\.search\.yahoo\.com)$/i.test(u.hostname)
      || /\/rss\/articles\//i.test(u.pathname);
  } catch {
    return true;
  }
}

const stripTags = (t) => decodeEntities(String(t || '').replace(/<[^>]+>/g, ' '));

/** Parse a Bing News RSS document into items that carry a publisher URL. */
export function parseBingNews(xml, now = Date.now()) {
  const items = [];
  for (const m of String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const blk = m[1];
    const title = stripTags((blk.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
    const url = unwrapArticleUrl((blk.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
    const publisher = stripTags((blk.match(/<News:Source>([\s\S]*?)<\/News:Source>/) || [])[1])
      || stripTags((blk.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1]);
    const published = parseDate((blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]);
    const snippet = stripTags((blk.match(/<description>([\s\S]*?)<\/description>/) || [])[1]).slice(0, 240);
    if (!title || !url || isRedirectWrapper(url)) continue;
    items.push({ title, url, publisher: publisher || hostOf(url), published, snippet, source: 'Bing News RSS' });
  }
  return items.filter((i) => !i.published || i.published <= now + 864e5);
}

/** Parse a Google News RSS document. Links are redirects, so they are kept out of the URL field. */
export function parseGoogleNews(xml) {
  const items = [];
  for (const m of String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const blk = m[1];
    const full = stripTags((blk.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
    const publisher = stripTags((blk.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1]);
    const title = publisher && full.endsWith(` - ${publisher}`) ? full.slice(0, -(publisher.length + 3)) : full;
    const link = decodeEntities((blk.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
    const published = parseDate((blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]);
    if (!title) continue;
    items.push({ title, url: isRedirectWrapper(link) ? '' : link, publisher, published, snippet: '', source: 'Google News RSS' });
  }
  return items;
}

function parseDate(value) {
  const t = Date.parse(decodeEntities(value));
  return Number.isFinite(t) ? t : null;
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./i, ''); } catch { return ''; }
}

const STOP = new Set(('a an the of and or for to in on at from with about into over after before is are was were be been '
  + 'latest recent news update updates today now new says said this that these those its it their his her '
  + 'what who when where why how which me tell show give find get please any all some regarding story stories '
  + 'article articles report reports coverage happening going on').split(/\s+/));

export function queryTerms(q) {
  return [...new Set(String(q || '').toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/)
    .filter((w) => w && w.length > 1 && !STOP.has(w)))];
}

/** Title key that ignores case, punctuation, publisher suffixes and the leading "Live"/"Update" noise. */
export function titleKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/\s+[-|]\s+[^-|]{2,40}$/, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w))
    .join(' ')
    .slice(0, 90);
}

/**
 * Merge items from several feeds, drop the same story twice, and rank what is left.
 * A story scores on how many query terms its title and snippet carry, then on recency; a tie keeps
 * the item that has a publisher URL, because that is the one a reader can open.
 */
export function rankNewsItems(items, q, { limit = 8, now = Date.now() } = {}) {
  const terms = queryTerms(q);
  const seenTitle = new Set();
  const seenUrl = new Set();
  const kept = [];
  for (const item of items) {
    if (!item || !item.title) continue;
    const key = titleKey(item.title);
    const urlKey = item.url ? item.url.replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase() : '';
    if (key && seenTitle.has(key)) continue;
    if (urlKey && seenUrl.has(urlKey)) continue;
    if (key) seenTitle.add(key);
    if (urlKey) seenUrl.add(urlKey);
    const text = `${item.title} ${item.snippet || ''}`.toLowerCase();
    const hits = terms.filter((t) => text.includes(t)).length;
    const coverage = terms.length ? hits / terms.length : 0;
    const ageDays = item.published ? Math.max(0, (now - item.published) / 864e5) : 30;
    // An item a reader can open outranks one that only names the story: the declared `sources`
    // field is the one a caller acts on.
    const openable = item.url && !isRedirectWrapper(item.url) ? 15 : 0;
    kept.push({ ...item, coverage, ageDays, score: coverage * 100 + openable - Math.min(ageDays, 30) });
  }
  kept.sort((a, b) => b.score - a.score);
  // One outlet should not fill the list when other publishers covered the same story.
  const picked = [];
  const seenPublisher = new Map();
  const pool = [...kept];
  while (picked.length < limit && pool.length) {
    let bestAt = 0;
    let best = -Infinity;
    pool.forEach((item, i) => {
      const penalty = 12 * (seenPublisher.get(item.publisher || hostOf(item.url)) || 0);
      const adjusted = item.score - penalty;
      if (adjusted > best) { best = adjusted; bestAt = i; }
    });
    const [chosen] = pool.splice(bestAt, 1);
    const key = chosen.publisher || hostOf(chosen.url);
    seenPublisher.set(key, (seenPublisher.get(key) || 0) + 1);
    picked.push(chosen);
  }
  return picked;
}

/** Items that carry a publisher URL, in rank order, shaped for the declared `sources` field. */
export function sourcesOf(items) {
  return items.filter((i) => i.url && !isRedirectWrapper(i.url)).map((i) => ({
    title: i.title,
    url: i.url,
    publisher: i.publisher || hostOf(i.url),
    published: i.published ? new Date(i.published).toISOString().slice(0, 10) : null
  }));
}

/** Age in hours of the newest item, or null when nothing is dated. */
export function newestAgeHours(items, now = Date.now()) {
  const times = items.map((i) => i.published).filter(Boolean);
  if (!times.length) return null;
  return Math.max(0, Math.round(((now - Math.max(...times)) / 36e5) * 10) / 10);
}

/** A two or three sentence brief over the ranked items. No claim is made beyond what they carry. */
export function newsBrief(q, items, now = Date.now()) {
  if (!items.length) {
    return `No dated news item for "${q}" was returned by Bing News or Google News when this ran, so no coverage is claimed. Try a narrower subject, a named organisation, or a city.`;
  }
  const sources = sourcesOf(items);
  const age = newestAgeHours(items, now);
  const publishers = [...new Set(items.map((i) => i.publisher).filter(Boolean))];
  const top = items[0];
  const when = top.published ? new Date(top.published).toISOString().slice(0, 10) : 'undated';
  const freshness = age == null
    ? 'The feed carried no usable dates, so freshness is not claimed.'
    : age <= 48
      ? `The newest item is ${age < 24 ? `${Math.round(age)} hours` : `${Math.round(age / 24)} days`} old.`
      : `The newest item is ${Math.round(age / 24)} days old, so this is background coverage rather than today's news.`;
  const linkNote = sources.length
    ? `${sources.length} of ${items.length} items carry the publisher's own article URL.`
    : 'None of the items carried a publisher article URL, only an aggregator redirect, so links are withheld.';
  return `${items.length} item(s) on "${q}" from ${publishers.slice(0, 4).join(', ') || 'aggregated feeds'}. `
    + `Newest: "${top.title}" (${top.publisher || hostOf(top.url) || 'unknown publisher'}, ${when}). ${freshness} ${linkNote}`;
}
