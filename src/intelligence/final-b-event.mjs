/**
 * Deterministic tennis draw resolver for EVENT_OUTCOME_RESOLUTION_GENERAL.
 * Questions like "Will Hanyu Guo be a winner of the round of 64 of WTA Montreal 2025?" are resolved
 * from the Wikipedia draw page wikitext: in bracket templates a bolded ('''...''') entry won that match.
 */

const UA = { 'User-Agent': 'PramanDesk/2.0 (+https://praman-desk-live.vercel.app)' };

const TOURNAMENT_ALIASES = [
  [/\bmontreal\b|\btoronto\b|canadian open|national bank open|rogers cup/i, 'National Bank Open'],
  [/\bcincinnati\b/i, 'Cincinnati Open'],
  [/indian wells/i, 'Indian Wells Open'],
  [/\bmiami\b/i, 'Miami Open'],
  [/\bmadrid\b/i, 'Madrid Open'],
  [/\brome\b|italian open|internazionali/i, 'Italian Open'],
  [/roland garros|french open/i, 'French Open'],
  [/wimbledon/i, 'Wimbledon Championships'],
  [/us open/i, 'US Open'],
  [/australian open/i, 'Australian Open'],
  [/\bbeijing\b|china open/i, 'China Open'],
  [/\bwuhan\b/i, 'Wuhan Open'],
  [/\bdoha\b|qatar/i, 'Qatar Open'],
  [/\bdubai\b/i, 'Dubai Tennis Championships'],
  [/\bshanghai\b/i, 'Shanghai Masters'],
  [/\bparis masters\b|rolex paris/i, 'Paris Masters'],
  [/monte[- ]carlo/i, 'Monte-Carlo Masters'],
  [/\bqueen'?s\b/i, "Queen's Club Championships"],
  [/\bhalle\b/i, 'Halle Open'],
  [/\bwashington\b|citi open|dc open/i, 'Washington Open']
];

function norm(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function roundSizeFromText(q) {
  const m = q.match(/round of (128|64|32|16)\b/i);
  if (m) return Number(m[1]);
  if (/quarter-?finals?/i.test(q)) return 8;
  if (/semi-?finals?/i.test(q)) return 4;
  if (/\b(?:win|wins|won|winner of|champion)\b[^.?]{0,40}\b(?:title|tournament|championship|final)\b|\bthe final\b/i.test(q)) return 2;
  return null;
}

function extractPlayer(q) {
  const pats = [
    /\bwill\s+(.+?)\s+(?:be\s+(?:a\s+|the\s+)?winner|win|advance|reach|make|beat|defeat|progress|get past)\b/i,
    /^(.+?)\s+(?:advances?|wins?|reaches|beats|defeats)\b/i,
    /\bdid\s+(.+?)\s+(?:win|advance|reach|beat|defeat|get past)\b/i,
    /\bif\s+(.+?)\s+(?:advances?|wins?|reaches|beats|defeats)\b/i
  ];
  for (const re of pats) {
    const m = q.match(re);
    if (m && m[1] && m[1].split(/\s+/).length <= 5) return m[1].replace(/^(?:the\s+)/i, '').trim();
  }
  return null;
}

async function getJson(url, ms = 2500) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  return r.ok ? r.json() : null;
}

function parseBlocks(wikitext) {
  const blocks = [];
  const re = /\{\{\s*(\d+)TeamBracket[^|\n]*/g;
  let m;
  while ((m = re.exec(wikitext))) {
    const start = m.index;
    const endIdx = wikitext.indexOf('\n}}', start);
    const body = wikitext.slice(start, endIdx > 0 ? endIdx : start + 20000);
    const before = wikitext.slice(0, start);
    const headings = [...before.matchAll(/^={2,4}\s*([^=\n]+?)\s*={2,4}\s*$/gm)];
    const heading = headings.length ? headings[headings.length - 1][1] : '';
    const entries = [];
    for (const e of body.matchAll(/\|\s*RD(\d+)-team(\d+)\s*=([^\n]*)/g)) {
      entries.push({ rd: Number(e[1]), slot: Number(e[2]), raw: e[3].split(/\|\s*RD\d+-/)[0] });
    }
    blocks.push({ size: Number(m[1]), finals: /final/i.test(heading) && !/section|half/i.test(heading), heading, entries });
  }
  return blocks;
}

function entryMatches(raw, nameTokens) {
  const v = norm(raw);
  return nameTokens.every(t => new RegExp(`(?:^|[^a-z])${t}(?:[^a-z]|$)`).test(v));
}

/**
 * Returns null when the question is not a tennis draw question or the page cannot be found;
 * otherwise { outcome: 'Yes'|'No'|'Unresolved', summary, source }.
 */
export async function resolveTennisDrawQuestion(q) {
  const text = String(q || '');
  if (!/\b(?:wta|atp|tennis|open|masters|wimbledon|roland garros|grand slam)\b/i.test(text)) return null;
  const roundSize = roundSizeFromText(text);
  const player = extractPlayer(text);
  const year = (text.match(/\b(20\d{2})\b/) || [])[1];
  if (!roundSize || !player || !year) return null;
  const alias = TOURNAMENT_ALIASES.find(([re]) => re.test(text));
  const gender = /\bwta\b|women'?s|ladies/i.test(text) ? "Women's" : /\batp\b|men'?s/i.test(text) ? "Men's" : null;
  const isDoubles = /doubles/i.test(text);
  const kind = isDoubles ? 'doubles' : 'singles';
  const tourney = alias ? alias[1] : (text.match(/\b(?:wta|atp)\s+([A-Z][\w'-]+(?:\s+[A-Z][\w'-]+)?)/) || [])[1];
  if (!tourney) return null;
  const searchQ = `${year} ${tourney} ${gender || ''} ${kind}`.replace(/\s+/g, ' ').trim();
  let title = null;
  try {
    const sj = await getJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(searchQ)}&srlimit=5&format=json`);
    const hits = (sj?.query?.search || []).map(h => h.title);
    title = hits.find(t => t.includes(year) && new RegExp(kind, 'i').test(t) && (!gender || t.includes(gender)) && norm(t).includes(norm(tourney).split(' ')[0]))
      || hits.find(t => t.includes(year) && new RegExp(kind, 'i').test(t) && (!gender || t.includes(gender)));
  } catch {}
  if (!title) return null;
  let wikitext = '';
  try {
    const pj = await getJson(`https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&format=json&redirects=1`, 3000);
    wikitext = pj?.parse?.wikitext?.['*'] || '';
  } catch {}
  if (!wikitext) return null;
  const cut = wikitext.search(/^==\s*Qualifying\b/im);
  const main = cut > 0 ? wikitext.slice(0, cut) : wikitext;
  const blocks = parseBlocks(main);
  if (!blocks.length) return null;
  const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
  const nameTokens = norm(player).split(/\s+/).filter(t => t.length >= 2);
  const groups = {};
  for (const b of blocks) {
    const key = `${b.size}|${b.finals}`;
    groups[key] = (groups[key] || 0) + 1;
  }
  const appearances = [];
  for (const b of blocks) {
    const count = groups[`${b.size}|${b.finals}`];
    for (const e of b.entries) {
      if (!entryMatches(e.raw, nameTokens)) continue;
      const size = (b.size / 2 ** (e.rd - 1)) * count;
      const mateSlot = e.slot % 2 === 1 ? e.slot + 1 : e.slot - 1;
      const mate = b.entries.find(x => x.rd === e.rd && x.slot === mateSlot);
      appearances.push({ size, won: e.raw.includes("'''"), mateBold: Boolean(mate && mate.raw.includes("'''")), mate: mate ? mate.raw.replace(/\{\{[^}]*\}\}|'''|\[\[[^\]|]*\||\]\]|\[\[/g, '').trim() : '' });
    }
  }
  const label = `${player} (${year} ${tourney} ${gender ? `${gender.toLowerCase()} ` : ''}${kind}, round of ${roundSize === 2 ? 'the final' : roundSize})`;
  if (!appearances.length) {
    return { outcome: 'No', summary: `No. ${player} does not appear in the main draw of the ${title}, so ${player.split(' ')[0]} did not win a round-of-${roundSize} match there (Wikipedia draw: ${url}).`, source: url, title };
  }
  const atRound = appearances.find(a => a.size === roundSize);
  const deepest = appearances.reduce((a, b) => (b.size < a.size ? b : a));
  if (atRound) {
    if (atRound.won) return { outcome: 'Yes', summary: `Yes. ${player} won the ${roundSize === 2 ? 'final' : `round-of-${roundSize}`} match${atRound.mate ? ` against ${atRound.mate}` : ''} at the ${title} and advanced (Wikipedia draw: ${url}).`, source: url, title };
    if (atRound.mateBold) return { outcome: 'No', summary: `No. ${player} lost in the ${roundSize === 2 ? 'final' : `round of ${roundSize}`}${atRound.mate ? ` to ${atRound.mate}` : ''} at the ${title}, so did not advance past it (Wikipedia draw: ${url}).`, source: url, title };
    return { outcome: 'Unresolved', summary: `Unresolved. ${player} is in the round of ${roundSize} at the ${title} but the match has no recorded winner yet (Wikipedia draw: ${url}).`, source: url, title };
  }
  if (deepest.size < roundSize) {
    return { outcome: 'Yes', summary: `Yes. ${player} reached the round of ${deepest.size} at the ${title}, so advanced past the round of ${roundSize} (Wikipedia draw: ${url}).`, source: url, title };
  }
  if (deepest.won) {
    return { outcome: 'Unresolved', summary: `Unresolved. ${player} won in the round of ${deepest.size} at the ${title}, but the round-of-${roundSize} result is not recorded yet (Wikipedia draw: ${url}).`, source: url, title, label };
  }
  return { outcome: 'No', summary: `No. ${player} lost in the round of ${deepest.size}${deepest.mate ? ` to ${deepest.mate}` : ''} at the ${title}, before the round of ${roundSize} (Wikipedia draw: ${url}).`, source: url, title };
}
