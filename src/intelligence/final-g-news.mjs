// Topic-aware news headline lookup (Google News RSS) used by NEWS_HEADLINES_GENERAL and NEWS_SEARCH_GENERAL.
const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)' };

export function topicFromQuery(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/^(?:what(?:'s| is| are)|show me|give me|find|get|tell me)\s+(?:the\s+)?(?:latest|current|recent|top)?\s*(?:update|updates|news|headlines?)?\s*(?:on|about|for|regarding)?\s*/i, '')
    .replace(/\b(?:and\s+)?its\s+stated\s+subject\b/gi, ' ')
    .replace(/\b(?:the\s+)?(?:news\s+)?headlines?\b/gi, ' ')
    .replace(/\b(?:naming|mentioning|stating)\b/gi, ' ')
    .replace(/[?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

const decode = t => String(t || '')
  .replace(/<!\[CDATA\[|\]\]>/g, '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .trim();

export async function googleNewsItems(topic, region = 'US', ms = 3200) {
  const feedUrl = topic
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=en-${region}&gl=${region}&ceid=${region}:en`
    : `https://news.google.com/rss?hl=en-${region}&gl=${region}&ceid=${region}:en`;
  try {
    const res = await fetch(feedUrl, { headers: UA, signal: AbortSignal.timeout(ms) });
    if (!res.ok) return [];
    const xml = await res.text();
    const items = [];
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const blk = m[1];
      const full = decode((blk.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
      const source = decode((blk.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1]);
      const title = source && full.endsWith(` - ${source}`) ? full.slice(0, -(source.length + 3)) : full;
      const date = decode((blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]);
      const link = decode((blk.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
      if (title) items.push({ title, source, published: date, url: link });
    }
    return items;
  } catch {
    return [];
  }
}

export async function googleNewsItemsRetry(topic, region = 'US') {
  const variants = [topic, topic.replace(/\b(?:the|a|an|of|and|its|center|centre)\b/gi, ' ').replace(/\s+/g, ' ').trim()];
  for (const v of [...new Set(variants)].filter(Boolean)) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const items = await googleNewsItems(v, region, 3000);
      if (items.length) return items;
    }
  }
  return [];
}

/**
 * The window a headline set covers, as the feed states its own publication times. Null when no item
 * carries a parseable date, which is an answer too: the caller then says the window is unknown.
 */
export function newsWindow(items = []) {
  const times = items.map(i => Date.parse(i?.published || '')).filter(t => Number.isFinite(t)).sort((a, b) => a - b);
  if (!times.length) return null;
  const iso = (t) => new Date(t).toISOString().replace('.000Z', 'Z');
  return `${iso(times[0])} to ${iso(times[times.length - 1])}`;
}

export function newsSummary(topic, items, label = 'headline') {
  const top = items[0];
  const fmt = i => `"${i.title}"${i.source ? ` (${i.source}${i.published ? `, ${new Date(i.published).toISOString().slice(0, 10)}` : ''})` : ''}`;
  const rest = items.slice(1, 4).map(fmt);
  return `${topic ? `Top ${label} for "${topic}"` : `Top ${label}`}: ${fmt(top)}.${rest.length ? ` Other recent coverage: ${rest.join('; ')}.` : ''} Source: Google News RSS, read ${new Date().toISOString()}.`;
}
