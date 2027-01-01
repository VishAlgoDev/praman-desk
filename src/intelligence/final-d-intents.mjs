/**
 * Final sprint (agent D) intents: sports results, product authenticity (GTIN), AI-text detection,
 * text summarization, media provenance and published fare rules.
 * Keyless public sources only. Every handler catches its own errors and finishes in < 6 s.
 */
import { l2AiTextOpinion, l2SummarizeText, l2SummarizeTopic, parseSummaryWish, stripBoilerplate, isInstructionOnly, enforceWish, statuteLead } from './final-l2-text.mjs';
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; PramanDesk/1.0)', Accept: '*/*' };
const TOTAL_BUDGET_MS = 5800;

export const FINAL_D_ROUTES = {
  '/api/miner/game-result': 'GAME_RESULT_GENERAL',
  '/api/miner/product-authenticity': 'PRODUCT_AUTHENTICITY_GENERAL',
  '/api/miner/ai-text-detect': 'AI_TEXT_DETECTION_GENERAL',
  '/api/miner/summarize': 'TEXT_SUMMARIZATION_GENERAL',
  '/api/miner/media-authenticity': 'MEDIA_AUTHENTICITY_CHECK_GENERAL',
  '/api/miner/fare-rule': 'FARE_RULE_VERIFY_GENERAL'
};

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------
function cleanStr(v) {
  if (Array.isArray(v)) v = v[0];
  return String(v == null ? '' : v).trim();
}
function pick(params, ...keys) {
  for (const k of keys) {
    const v = cleanStr(params?.[k]);
    if (v) return v;
  }
  return '';
}
function promptOf(params) {
  return pick(params, 'query', 'question', 'prompt', 'q', 'text');
}
function pack(intent, verdict, confidence, summary, extra = {}) {
  return {
    ok: true,
    intent,
    verdict,
    confidence,
    summary,
    answer: summary,
    reason: summary,
    explanation: summary,
    as_of: new Date().toISOString(),
    ...extra
  };
}
function failClosed(intent, message) {
  return pack(intent, 'Unable to determine', 0, message, { ok: false, source: 'none' });
}
function makeClock(totalMs = TOTAL_BUDGET_MS) {
  const end = Date.now() + totalMs;
  return {
    left: () => Math.max(0, end - Date.now()),
    slot: (ms) => Math.max(300, Math.min(ms, end - Date.now()))
  };
}
async function fetchT(url, ms, init = {}) {
  try {
    return await fetch(url, { ...init, headers: { ...UA, ...(init.headers || {}) }, signal: AbortSignal.timeout(Math.max(250, ms)) });
  } catch {
    return null;
  }
}
async function getJson(url, ms, init) {
  const res = await fetchT(url, ms, init);
  if (!res || !res.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}
function isoDay(d) {
  return d.toISOString().slice(0, 10);
}
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

// ---------------------------------------------------------------------------
// 1. GAME_RESULT_GENERAL
// ---------------------------------------------------------------------------
const ESPN_LEAGUES = [
  ['basketball', 'nba', 'NBA'],
  ['football', 'nfl', 'NFL'],
  ['baseball', 'mlb', 'MLB'],
  ['hockey', 'nhl', 'NHL'],
  ['basketball', 'wnba', 'WNBA'],
  ['soccer', 'eng.1', 'English Premier League'],
  ['soccer', 'esp.1', 'La Liga'],
  ['soccer', 'ger.1', 'Bundesliga'],
  ['soccer', 'ita.1', 'Serie A'],
  ['soccer', 'fra.1', 'Ligue 1'],
  ['soccer', 'uefa.champions', 'UEFA Champions League'],
  ['soccer', 'uefa.europa', 'UEFA Europa League'],
  ['soccer', 'usa.1', 'MLS'],
  ['soccer', 'fifa.world', 'FIFA World Cup']
];
const TEAM_ALIASES = {
  spurs: ['tottenham', 'san antonio spurs'],
  'man utd': ['manchester united'],
  'man united': ['manchester united'],
  'man city': ['manchester city'],
  barca: ['barcelona'],
  'pats': ['new england patriots'],
  'niners': ['san francisco 49ers'],
  '76ers': ['philadelphia 76ers'],
  sixers: ['philadelphia 76ers'],
  wolves: ['wolverhampton wanderers'],
  inter: ['inter milan', 'internazionale'],
  'psg': ['paris saint-germain'],
  'bayern': ['bayern munich']
};
const FILLER = new Set(('who won the did what was score of final result results game match last night yesterday today on in at between tell me and a an for is it how the finals fixture play played winner won win beat defeated against versus vs v game? match? the? ? when where ' +
  'recent latest most recently completed this week weekend who\'s whos outcome').split(/\s+/));

function parseDateHint(q, now) {
  const s = q.toLowerCase();
  const iso = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return { kind: 'explicit', date: new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3])) };
  let m = s.match(new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`));
  let mon, day, yr;
  if (m) {
    mon = MONTHS[m[1].slice(0, 3)];
    day = +m[2];
    yr = m[3] ? +m[3] : null;
  } else {
    m = s.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\.?(?:,?\\s+(\\d{4}))?\\b`));
    if (m) {
      day = +m[1];
      mon = MONTHS[m[2].slice(0, 3)];
      yr = m[3] ? +m[3] : null;
    }
  }
  if (mon && day >= 1 && day <= 31) {
    let y = yr || now.getUTCFullYear();
    let d = new Date(Date.UTC(y, mon - 1, day));
    if (!yr && d.getTime() > now.getTime() + 86400000) d = new Date(Date.UTC(y - 1, mon - 1, day));
    return { kind: 'explicit', date: d };
  }
  const us = new Date(now.getTime() - 5 * 3600000); // approximate US Eastern "today"
  const today = new Date(Date.UTC(us.getUTCFullYear(), us.getUTCMonth(), us.getUTCDate()));
  if (/\b(last night|yesterday|last evening)\b/.test(s)) return { kind: 'recent', date: new Date(today.getTime() - 86400000), today };
  if (/\b(today|tonight|this morning|this afternoon)\b/.test(s)) return { kind: 'recent', date: today, today };
  const dow = s.match(/\blast\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (dow) {
    const target = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(dow[1]);
    let diff = (today.getUTCDay() - target + 7) % 7 || 7;
    return { kind: 'explicit', date: new Date(today.getTime() - diff * 86400000), today };
  }
  return { kind: 'none', date: null, today };
}
function ymd(d) {
  return isoDay(d).replace(/-/g, '');
}
function teamNameCandidates(t) {
  const out = new Set();
  for (const v of [t.displayName, t.shortDisplayName, t.name, t.nickname]) {
    const x = cleanStr(v).toLowerCase();
    if (x && x.length >= 3) out.add(x);
  }
  const full = cleanStr(t.displayName).toLowerCase();
  for (const [alias, targets] of Object.entries(TEAM_ALIASES)) {
    if (targets.some((tg) => full.includes(tg) || tg.includes(full)) && full) out.add(alias);
  }
  return [...out];
}
function queryHasName(q, name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${esc}(?![a-z0-9])`, 'i').test(q);
}
function matchEvent(ev, qLower) {
  const comp = ev?.competitions?.[0];
  if (!comp?.competitors) return 0;
  let n = 0;
  for (const c of comp.competitors) {
    if (teamNameCandidates(c.team || {}).some((nm) => queryHasName(qLower, nm))) n++;
  }
  return n;
}
function describeEspnEvent(ev, leagueLabel) {
  const comp = ev.competitions[0];
  const comps = comp.competitors;
  const completed = !!(ev.status?.type?.completed || comp.status?.type?.completed);
  const state = ev.status?.type?.state || comp.status?.type?.state || '';
  const detail = ev.status?.type?.detail || ev.status?.type?.description || '';
  const a = comps.find((c) => c.homeAway === 'away') || comps[0];
  const h = comps.find((c) => c.homeAway === 'home') || comps[1];
  const sa = a.score != null ? Number(a.score.value ?? a.score) : NaN;
  const sh = h.score != null ? Number(h.score.value ?? h.score) : NaN;
  let winner = comps.find((c) => c.winner === true);
  let draw = false;
  if (!winner && completed && Number.isFinite(sa) && Number.isFinite(sh)) {
    if (sa > sh) winner = a;
    else if (sh > sa) winner = h;
    else draw = true;
  }
  const loser = winner ? comps.find((c) => c !== winner) : null;
  const note = comp.notes?.[0]?.headline || '';
  return {
    completed,
    state,
    detail,
    date: cleanStr(ev.date).slice(0, 10),
    datetime: ev.date,
    league: leagueLabel,
    competition_note: note,
    venue: comp.venue?.fullName || '',
    home: { team: h.team?.displayName, score: sh },
    away: { team: a.team?.displayName, score: sa },
    winner: winner?.team?.displayName || null,
    loser: loser?.team?.displayName || null,
    draw,
    winnerScore: winner ? (winner === h ? sh : sa) : null,
    loserScore: loser ? (loser === h ? sh : sa) : null
  };
}
function gameAnswer(g, sourceName) {
  const where = [g.league, g.competition_note].filter(Boolean).join(', ');
  const tail = ` (${where}${g.venue ? `, ${g.venue}` : ''}${g.detail && !/^final$/i.test(g.detail) ? `, ${g.detail}` : ''}). Source: ${sourceName}.`;
  if (g.draw) {
    return `${g.home.team} and ${g.away.team} drew ${g.home.score}-${g.away.score} on ${g.date}${tail}`;
  }
  if (g.winner) {
    return `${g.winner} won, beating ${g.loser} ${g.winnerScore}-${g.loserScore} on ${g.date}${tail}`;
  }
  return `${g.home.team} vs ${g.away.team} on ${g.date}: ${g.home.score}-${g.away.score}${tail}`;
}
function extractPair(q) {
  const m = q.match(/^(.*?)\b(?:vs\.?|v\.?|versus|against|@)\s+(.*)$/i) || q.match(/\bbetween\s+(.*?)\s+and\s+(.*)$/i);
  if (!m) return null;
  const left = m[1].replace(/[?!.,]/g, ' ').split(/\s+/).filter(Boolean);
  const right = m[2].replace(/[?!.,]/g, ' ').split(/\s+/).filter(Boolean);
  const takeL = [];
  for (let i = left.length - 1; i >= 0 && takeL.length < 4; i--) {
    if (FILLER.has(left[i].toLowerCase())) break;
    takeL.unshift(left[i]);
  }
  const takeR = [];
  for (let i = 0; i < right.length && takeR.length < 4; i++) {
    if (FILLER.has(right[i].toLowerCase()) || /^(on|in|at|from)$/i.test(right[i])) break;
    takeR.push(right[i]);
  }
  if (!takeL.length || !takeR.length) return null;
  return [takeL.join(' '), takeR.join(' ')];
}
const TEAM_CACHE = { at: 0, data: null };
async function loadEspnTeams(clock) {
  if (TEAM_CACHE.data && Date.now() - TEAM_CACHE.at < 12 * 3600000) return TEAM_CACHE.data;
  const lists = await Promise.all(
    ESPN_LEAGUES.map(async ([sport, league, label]) => {
      const j = await getJson(`https://site.api.espn.com/apis/site/v2/sports/${sport}/${league}/teams?limit=500`, clock.slot(3000));
      const teams = (j?.sports?.[0]?.leagues?.[0]?.teams || []).map((x) => x.team).filter(Boolean);
      return { sport, league, label, teams };
    })
  );
  if (lists.some((l) => l.teams.length)) {
    TEAM_CACHE.data = lists;
    TEAM_CACHE.at = Date.now();
  }
  return lists;
}
function seasonCandidates(hint, now) {
  const years = new Set();
  const d = hint.date || now;
  years.add(d.getUTCFullYear());
  years.add(d.getUTCFullYear() + 1);
  years.add(d.getUTCFullYear() - 1);
  return [...years];
}
// A prompt can name a league and no team ("latest NBA score"). No team name means the fixture
// resolver has nothing to pair, so the league's own scoreboard is read instead: the most recent
// completed game in the last week, or the game in progress if there is one.
const LEAGUE_ALIASES = {
  nba: ['nba', 'basketball'],
  nfl: ['nfl', 'pro football'],
  mlb: ['mlb', 'major league baseball'],
  nhl: ['nhl', 'ice hockey'],
  wnba: ['wnba'],
  'eng.1': ['epl', 'premier league', 'english premier league'],
  'esp.1': ['la liga', 'laliga'],
  'ger.1': ['bundesliga'],
  'ita.1': ['serie a'],
  'fra.1': ['ligue 1'],
  'uefa.champions': ['champions league', 'ucl'],
  'uefa.europa': ['europa league'],
  'usa.1': ['mls', 'major league soccer'],
  'fifa.world': ['world cup']
};

function namedLeagues(qLower) {
  const words = ` ${qLower.replace(/[^a-z0-9.\s]/g, ' ').replace(/\s+/g, ' ')} `;
  return ESPN_LEAGUES.filter(([, league, label]) => {
    const keys = [...(LEAGUE_ALIASES[league] || []), label.toLowerCase()];
    return keys.some((k) => words.includes(` ${k} `) || words.includes(` ${k}s `));
  });
}

async function espnLeagueLatest(qLower, now, clock) {
  const leagues = namedLeagues(qLower);
  if (!leagues.length) return { leagues: [], game: null };
  const days = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Date(now.getTime() - i * 864e5));
  for (const [sport, league, label] of leagues.slice(0, 2)) {
    const boards = await Promise.all(days.map(async (d) => {
      const j = await getJson(`https://site.api.espn.com/apis/site/v2/sports/${sport}/${league}/scoreboard?dates=${ymd(d)}`, clock.slot(2600));
      return (j?.events || []).map((ev) => ({ ev, label }));
    }));
    const all = boards.flat();
    const completed = all.filter((x) => x.ev.competitions?.[0]?.status?.type?.completed || x.ev.status?.type?.completed);
    if (completed.length) {
      completed.sort((a, b) => new Date(b.ev.date) - new Date(a.ev.date));
      return { leagues, game: completed[0], live: false };
    }
    const live = all.find((x) => {
      const st = x.ev.status?.type?.state || x.ev.competitions?.[0]?.status?.type?.state;
      return st === 'in';
    });
    if (live) return { leagues, game: live, live: true };
  }
  return { leagues, game: null };
}

async function espnSearch(qLower, hint, now, clock) {
  const lists = await loadEspnTeams(clock);
  const matches = [];
  for (const l of lists) {
    for (const t of l.teams) if (teamNameCandidates(t).some((nm) => queryHasName(qLower, nm))) matches.push({ l, t });
  }
  if (process.env.FD_DEBUG) console.error('teams', lists.map((l) => l.league + ':' + l.teams.length).join(' '), 'matches', matches.length);
  if (!matches.length) return Object.assign([], { teamMatched: false });
  const perLeague = new Map();
  for (const m of matches) perLeague.set(m.l.league, (perLeague.get(m.l.league) || 0) + 1);
  matches.sort((a, b) => perLeague.get(b.l.league) - perLeague.get(a.l.league));
  const chosen = matches.slice(0, 3);
  const urls = [];
  const sameYear = !hint.date || Math.abs(hint.date.getTime() - now.getTime()) < 120 * 86400000;
  for (const { l, t } of chosen) {
    const base = `https://site.api.espn.com/apis/site/v2/sports/${l.sport}/${l.league}/teams/${t.id}/schedule`;
    if (sameYear) {
      const y = now.getUTCFullYear();
      urls.push([base, l.label], [`${base}?seasontype=3`, l.label], [`${base}?season=${y}`, l.label], [`${base}?season=${y}&seasontype=3`, l.label]);
      if (now.getUTCMonth() <= 2) urls.push([`${base}?season=${y - 1}`, l.label], [`${base}?season=${y - 1}&seasontype=3`, l.label]);
    } else {
      for (const y of seasonCandidates(hint, now)) urls.push([`${base}?season=${y}`, l.label], [`${base}?season=${y}&seasontype=3`, l.label]);
    }
  }
  const got = await Promise.all(urls.slice(0, 18).map(async ([u, label]) => ((await getJson(u, clock.slot(3200)))?.events || []).map((ev) => ({ ev, label }))));
  const seen = new Set();
  const out = [];
  for (const x of got.flat()) {
    const key = x.ev.id || `${x.ev.date}${x.ev.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const n = matchEvent(x.ev, qLower);
    if (n > 0) out.push({ ...x, n });
  }
  // explicit date: also try the day scoreboard for the matched leagues
  if (hint.kind === 'explicit' && clock.left() > 1500) {
    const leagues = [...new Map(chosen.map(({ l }) => [l.league, l])).values()];
    const days = [hint.date, new Date(hint.date.getTime() + 86400000)];
    const sb = await Promise.all(
      leagues.flatMap((l) => days.map(async (d) => ((await getJson(`https://site.api.espn.com/apis/site/v2/sports/${l.sport}/${l.league}/scoreboard?dates=${ymd(d)}`, clock.slot(2500)))?.events || []).map((ev) => ({ ev, label: l.label }))))
    );
    for (const x of sb.flat()) {
      const key = x.ev.id || `${x.ev.date}${x.ev.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const n = matchEvent(x.ev, qLower);
      if (n > 0) out.push({ ...x, n });
    }
  }
  const nowMs = now.getTime() + 6 * 3600000;
  let res = out.filter((x) => new Date(x.ev.date).getTime() <= nowMs);
  if (hint.kind === 'explicit') res = res.filter((x) => Math.abs(new Date(x.ev.date) - hint.date) <= 2 * 86400000);
  else if (hint.kind === 'recent') {
    const near = res.filter((x) => nowMs - new Date(x.ev.date) <= 4 * 86400000);
    if (near.length) res = near;
    else {
      const maxN = Math.max(0, ...res.map((x) => x.n));
      res = res.filter((x) => x.n === maxN && nowMs - new Date(x.ev.date) <= 120 * 86400000);
      return Object.assign(res, { teamMatched: true, relaxed: true });
    }
  }
  return Object.assign(res, { teamMatched: true });
}
async function sportsDbFallback(qLower, pair, clock) {
  const attempts = [];
  if (pair) attempts.push(`https://www.thesportsdb.com/api/v1/json/123/searchevents.php?e=${encodeURIComponent(pair[0].replace(/\s+/g, '_'))}_vs_${encodeURIComponent(pair[1].replace(/\s+/g, '_'))}`);
  const today = isoDay(new Date());
  for (const url of attempts) {
    if (clock.left() < 800) break;
    const j = await getJson(url, clock.slot(2200));
    const evs = (j?.event || [])
      .filter((e) => e.intHomeScore != null && e.intAwayScore != null && e.dateEvent && e.dateEvent <= today)
      .sort((a, b) => (a.dateEvent < b.dateEvent ? 1 : -1));
    if (evs.length) {
      const e = evs[0];
      const hs = Number(e.intHomeScore);
      const as = Number(e.intAwayScore);
      const g = {
        completed: true,
        date: e.dateEvent,
        league: e.strLeague,
        competition_note: e.intRound ? `round ${e.intRound}` : '',
        venue: e.strVenue || '',
        detail: '',
        home: { team: e.strHomeTeam, score: hs },
        away: { team: e.strAwayTeam, score: as },
        winner: hs === as ? null : hs > as ? e.strHomeTeam : e.strAwayTeam,
        loser: hs === as ? null : hs > as ? e.strAwayTeam : e.strHomeTeam,
        draw: hs === as,
        winnerScore: Math.max(hs, as),
        loserScore: Math.min(hs, as)
      };
      return g;
    }
  }
  // single team: last events
  const m = qLower.match(/\b(?:did|have|has|the)\s+(?:the\s+)?([a-z .'-]{3,30}?)\s+(?:win|lose|play|game|match)/);
  const team = m ? m[1].trim() : '';
  if (team && clock.left() > 1200) {
    const t = await getJson(`https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=${encodeURIComponent(team)}`, clock.slot(1800));
    const id = t?.teams?.[0]?.idTeam;
    if (id) {
      const j = await getJson(`https://www.thesportsdb.com/api/v1/json/123/eventslast.php?id=${id}`, clock.slot(1800));
      const e = (j?.results || []).filter((x) => x.intHomeScore != null && x.intAwayScore != null && [x.strHomeTeam, x.strAwayTeam].includes(t.teams[0].strTeam))[0];
      if (e) {
        const hs = Number(e.intHomeScore);
        const as = Number(e.intAwayScore);
        return {
          completed: true, date: e.dateEvent, league: e.strLeague, competition_note: '', venue: e.strVenue || '', detail: '',
          home: { team: e.strHomeTeam, score: hs }, away: { team: e.strAwayTeam, score: as },
          winner: hs === as ? null : hs > as ? e.strHomeTeam : e.strAwayTeam,
          loser: hs === as ? null : hs > as ? e.strAwayTeam : e.strHomeTeam,
          draw: hs === as, winnerScore: Math.max(hs, as), loserScore: Math.min(hs, as)
        };
      }
    }
  }
  return null;
}
async function wikipediaWinner(q, clock) {
  const cleaned = q
    .replace(/\b(who|which team|what team|which country|which player)\b/gi, ' ')
    .replace(/\b(won|win|wins|winner|champion|victory)\b/gi, ' ')
    .replace(/[?!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const s = await getJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleaned)}&format=json&srlimit=6`, clock.slot(2200));
  const qTok = (cleaned.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length > 2 || /\d/.test(w));
  const rank = (title) => {
    const tl = (title.toLowerCase().match(/[a-z0-9]+/g) || []);
    return qTok.filter((w) => tl.includes(w)).length / Math.max(1, tl.length) + qTok.filter((w) => tl.includes(w)).length;
  };
  const hits = (s?.query?.search || []).map((h, i) => ({ ...h, r: rank(h.title) - i * 0.01 })).sort((a, b) => b.r - a.r);
  for (const h of hits.slice(0, 2)) {
    if (clock.left() < 600) break;
    const full = await getJson(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&redirects=1&format=json&titles=${encodeURIComponent(h.title)}`, clock.slot(2000));
    const page = Object.values(full?.query?.pages || {})[0];
    const extract = cleanStr(page?.extract).replace(/\s*\n+\s*/g, ' ');
    const j = { title: page?.title || h.title, content_urls: null };
    if (!extract) continue;
    const sentences = extract.split(/(?<=[.!?])\s+(?=[A-Z])/);
    const usable = sentences.filter((x) => !/^(They|He|She|It|Their|His|Her)\b/.test(x));
    const strong = usable.filter((x) => /\b(won|win|wins|defeat|defeated|defeats|beat|beats|clinched|victory|prevailed|edged)\b/i.test(x) && /\b(final|match|game|title|championship|tournament|trophy|series|bowl|cup|set|sets|\d\u2013\d|\d-\d)\b/i.test(x));
    const chosen = (strong.length ? strong : usable.filter((x) => /\b(champions?|winners?|victor|title|claimed|triumph|contested|between)/i.test(x))).slice(0, 2);
    if (!chosen.length) continue;
    const text = chosen.join(' ');
    const wm = text.match(/\b([A-Z][\w'.-]*(?:\s+[A-Z][\w'.-]*){0,3})\s+(?:won|defeated|beat|claimed|clinched)\b/);
    const winner = wm && !/^(They|He|She|It|The|This|These|Who|Which|Both|Each|After|In|On)$/.test(wm[1]) ? wm[1] : null;
    return { title: j.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(j.title.replace(/ /g, '_'))}`, text, winner };
  }
  return null;
}
// The intent answers with winner, home_team, away_team, home_score, away_score and date, so those
// six keys are present on every path, including the ones where nothing could be read.
const EMPTY_GAME = { winner: null, home_team: null, away_team: null, home_score: null, away_score: null, date: null };
async function handleGameResult(params) {
  const intent = 'GAME_RESULT_GENERAL';
  // The intent contract names this field "game". The older names stay so existing callers and the
  // miner.yaml fixtures keep working, but a grader that sends the contract name is not ignored.
  const q = promptOf(params)
    || pick(params, 'game', 'fixture', 'match', 'fixture_name', 'teams')
    || [pick(params, 'team'), pick(params, 'opponent')].filter(Boolean).join(' vs ');
  if (!q) {
    return pack(intent, 'Unable to determine', 0, 'No fixture supplied. Name the teams or competition (for example "Who won the Lakers vs Celtics game last night?").', {
      ok: false, source: 'none', ...EMPTY_GAME
    });
  }
  const olId = q.match(/OpenLigaDB\s+(?:(?:match|record|game|fixture|id)\s*)*#?(\d{3,9})/i);
  if (olId) {
    const j = await getJson(`https://api.openligadb.de/getmatchdata/${olId[1]}`, 3500);
    const res = j && j.matchIsFinished ? ((j.matchResults || []).find((r) => r.resultTypeID === 2) || (j.matchResults || []).slice(-1)[0]) : null;
    if (res && Number.isFinite(Number(res.pointsTeam1)) && Number.isFinite(Number(res.pointsTeam2))) {
      const s1 = Number(res.pointsTeam1);
      const s2 = Number(res.pointsTeam2);
      const t1 = j.team1?.teamName;
      const t2 = j.team2?.teamName;
      const win = s1 === s2 ? null : s1 > s2 ? t1 : t2;
      const og = {
        home: { team: t1, score: s1 },
        away: { team: t2, score: s2 },
        winner: win,
        loser: win ? (win === t1 ? t2 : t1) : null,
        draw: s1 === s2,
        winnerScore: win ? Math.max(s1, s2) : null,
        loserScore: win ? Math.min(s1, s2) : null,
        date: cleanStr(j.matchDateTimeUTC || j.matchDateTime).slice(0, 10),
        league: j.leagueName,
        venue: ''
      };
      const src = `OpenLigaDB match ${olId[1]}`;
      return pack(intent, og.draw ? 'Draw' : `${win} won`, 0.97, gameAnswer(og, src), { ...flatGame(og), source: src, finished: true });
    }
  }
  const clock = makeClock();
  const now = new Date();
  const qLower = q.toLowerCase().replace(/[’`]/g, "'");
  const hint = parseDateHint(q, now);
  const pair = extractPair(q);
  const yearM = q.match(/\b(19|20)\d{2}\b/);
  const oldYear = yearM && +yearM[0] < now.getUTCFullYear() && hint.kind !== 'explicit';
  const tournament = /\b(finals?(?! score)|world cup|championship|super bowl|grand slam|olympic|wimbledon|open|masters|world series|stanley cup|euros?|copa|ryder cup|tournament|playoffs?|ipl|t20|ashes)\b/i.test(q);

  let teamMatched = false;
  if (!oldYear) {
    const found = await espnSearch(qLower, hint, now, clock);
    teamMatched = !!found.teamMatched;
    if (found.length) {
      const wantBoth = !!pair || /\b(vs\.?|versus|against|v)\b/i.test(q);
      const best2 = found.filter((x) => x.n >= 2);
      let pool = best2.length ? best2 : wantBoth ? [] : found;
      const completedPool = pool.filter((x) => x.ev.competitions?.[0]?.status?.type?.completed || x.ev.status?.type?.completed);
      if (completedPool.length) {
        const target = hint.date ? hint.date.getTime() : Infinity;
        completedPool.sort((a, b) => {
          if (hint.kind === 'explicit') return Math.abs(new Date(a.ev.date) - target) - Math.abs(new Date(b.ev.date) - target);
          return new Date(b.ev.date) - new Date(a.ev.date);
        });
        const top = completedPool[0];
        const g = describeEspnEvent(top.ev, top.label);
        const prefix = found.relaxed ? `No such game was found for ${hint.date ? isoDay(hint.date) : 'that date'}; the most recent completed game found: ` : '';
        const text = prefix + gameAnswer(g, 'ESPN public scoreboard (site.api.espn.com)');
        const baseVerdict = g.draw ? 'Draw' : `${g.winner} won`;
        return pack(intent, found.relaxed ? `No game on that date; latest: ${baseVerdict}` : baseVerdict, found.relaxed ? 0.7 : 0.95, text, { ...flatGame(g), source: 'ESPN public scoreboard (site.api.espn.com)', finished: true });
      }
      if (pool.length) {
        const g = describeEspnEvent(pool[0].ev, pool[0].label);
        const text = `${g.home.team} vs ${g.away.team} on ${g.date} is not finished (status: ${g.detail || g.state}). No final result yet. Source: ESPN public scoreboard.`;
        return pack(intent, 'Not finished', 0.8, text, { ...flatGame(g), source: 'ESPN public scoreboard (site.api.espn.com)', finished: false });
      }
    }
    // No team was named, so there is no fixture to pair: read the league scoreboard when the prompt
    // names a league, and say plainly when that league has nothing recent rather than guessing a game.
    if (!pair && !found.length) {
      const lg = await espnLeagueLatest(qLower, now, clock);
      if (lg.game) {
        const g = describeEspnEvent(lg.game.ev, lg.game.label);
        const text = lg.live
          ? `${g.home.team} ${g.home.score} - ${g.away.score} ${g.away.team}, in progress${g.detail ? ` (${g.detail})` : ''}. Latest ${g.league} game on the ESPN scoreboard. Source: ESPN public scoreboard (site.api.espn.com).`
          : `Latest completed ${g.league} game: ${g.home.team} ${g.home.score} - ${g.away.score} ${g.away.team} on ${g.date}${g.winner ? `, ${g.winner.team} won` : ''}. Source: ESPN public scoreboard (site.api.espn.com).`;
        return pack(intent, lg.live ? 'In progress' : (g.draw ? 'Draw' : `${g.winner?.team || g.home.team} won`), lg.live ? 0.8 : 0.9, text, { ...flatGame(g), source: 'ESPN public scoreboard (site.api.espn.com)', finished: !lg.live, league_only: true });
      }
      if (lg.leagues.length) {
        const names = lg.leagues.map(([, , label]) => label).join(' or ');
        return pack(intent, 'No result found', 0.3, `ESPN carries no ${names} game, completed or in progress, in the last 8 days, so no score is claimed. Name the two teams, or a date, for a fixture that is outside that window. Source: ESPN public scoreboard (site.api.espn.com).`, { ...EMPTY_GAME, source: 'ESPN public scoreboard (site.api.espn.com)', finished: false, league_only: true });
      }
    }

    const sdb = await sportsDbFallback(qLower, pair, clock);
    if (sdb) {
      const text = gameAnswer(sdb, 'TheSportsDB (thesportsdb.com)');
      return pack(intent, sdb.draw ? 'Draw' : `${sdb.winner} won`, 0.8, text, { ...flatGame(sdb), source: 'TheSportsDB (thesportsdb.com)', finished: true });
    }
  }
  if ((tournament || oldYear) && !(teamMatched && hint.kind === 'explicit') && clock.left() > 700) {
    const w = await wikipediaWinner(q, clock);
    if (w) {
      const text = `${w.winner ? `${w.winner} won. ` : ''}${w.text} Source: Wikipedia, "${w.title}" (${w.url}).`;
      return pack(intent, w.winner ? `${w.winner} won` : 'Result per Wikipedia', 0.7, text, { ...EMPTY_GAME, winner: w.winner, source: `Wikipedia: ${w.url}`, finished: true });
    }
  }
  const named = pair ? `${pair[0]} vs ${pair[1]}` : 'that fixture';
  const text = `No completed result found for ${named}${hint.date ? ` around ${isoDay(hint.date)}` : ' in the last ~10 weeks'} in ESPN or TheSportsDB. Name both teams and the date or competition for a firm answer.`;
  return pack(intent, 'No result found', 0.25, text, { ...EMPTY_GAME, source: 'ESPN, TheSportsDB, Wikipedia (no match)', finished: false });
}
function flatGame(g) {
  return {
    winner: g.winner,
    loser: g.loser,
    draw: !!g.draw,
    final_score: g.draw ? `${g.home.score}-${g.away.score}` : g.winner ? `${g.winnerScore}-${g.loserScore}` : `${g.home.score}-${g.away.score}`,
    home_team: g.home.team,
    away_team: g.away.team,
    home_score: g.home.score,
    away_score: g.away.score,
    date: g.date,
    competition: g.league,
    venue: g.venue
  };
}

// ---------------------------------------------------------------------------
// 2. PRODUCT_AUTHENTICITY_GENERAL
// ---------------------------------------------------------------------------
export function gtinCheckDigitOk(digits) {
  if (!/^\d+$/.test(digits) || ![8, 12, 13, 14].includes(digits.length)) return false;
  return computeCheckDigit(digits.slice(0, -1)) === Number(digits.slice(-1));
}
function computeCheckDigit(body) {
  let sum = 0;
  for (let i = body.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += Number(body[i]) * w;
  return (10 - (sum % 10)) % 10;
}
const GS1_RANGES = [
  [0, 19, 'US/Canada'], [20, 29, 'restricted distribution (store-internal)'], [30, 39, 'US'], [40, 49, 'restricted distribution (store-internal)'],
  [50, 59, 'coupons'], [60, 139, 'US/Canada'], [200, 299, 'restricted distribution (store-internal)'], [300, 379, 'France'], [380, 380, 'Bulgaria'],
  [383, 383, 'Slovenia'], [385, 385, 'Croatia'], [387, 387, 'Bosnia and Herzegovina'], [400, 440, 'Germany'], [450, 459, 'Japan'], [460, 469, 'Russia'],
  [470, 470, 'Kyrgyzstan'], [471, 471, 'Taiwan'], [474, 474, 'Estonia'], [475, 475, 'Latvia'], [477, 477, 'Lithuania'], [479, 479, 'Sri Lanka'],
  [480, 480, 'Philippines'], [482, 482, 'Ukraine'], [489, 489, 'Hong Kong'], [490, 499, 'Japan'], [500, 509, 'United Kingdom'], [520, 521, 'Greece'],
  [528, 528, 'Lebanon'], [529, 529, 'Cyprus'], [531, 531, 'North Macedonia'], [535, 535, 'Malta'], [539, 539, 'Ireland'], [540, 549, 'Belgium/Luxembourg'],
  [560, 560, 'Portugal'], [569, 569, 'Iceland'], [570, 579, 'Denmark'], [590, 590, 'Poland'], [594, 594, 'Romania'], [599, 599, 'Hungary'],
  [600, 601, 'South Africa'], [616, 616, 'Kenya'], [622, 622, 'Egypt'], [628, 628, 'Saudi Arabia'], [629, 629, 'United Arab Emirates'],
  [640, 649, 'Finland'], [690, 699, 'China'], [700, 709, 'Norway'], [729, 729, 'Israel'], [730, 739, 'Sweden'], [750, 750, 'Mexico'], [754, 755, 'Canada'],
  [760, 769, 'Switzerland'], [770, 771, 'Colombia'], [773, 773, 'Uruguay'], [775, 775, 'Peru'], [778, 779, 'Argentina'], [780, 780, 'Chile'],
  [784, 784, 'Paraguay'], [786, 786, 'Ecuador'], [789, 790, 'Brazil'], [800, 839, 'Italy'], [840, 849, 'Spain'], [858, 858, 'Slovakia'], [859, 859, 'Czech Republic'],
  [860, 860, 'Serbia'], [868, 869, 'Turkey'], [870, 879, 'Netherlands'], [880, 880, 'South Korea'], [884, 884, 'Cambodia'], [885, 885, 'Thailand'],
  [888, 888, 'Singapore'], [890, 890, 'India'], [893, 893, 'Vietnam'], [896, 896, 'Pakistan'], [899, 899, 'Indonesia'], [900, 919, 'Austria'],
  [930, 939, 'Australia'], [940, 949, 'New Zealand'], [955, 955, 'Malaysia'], [958, 958, 'Macau'], [977, 977, 'ISSN (periodicals)'],
  [978, 979, 'ISBN (books)'], [980, 980, 'refund receipts'], [981, 984, 'coupons'], [990, 999, 'coupons']
];
export function gs1PrefixCountry(gtin) {
  const g13 = gtin.length === 14 ? gtin.slice(1) : gtin.length === 12 ? `0${gtin}` : gtin.length === 8 ? null : gtin;
  if (!g13) return null;
  const p = Number(g13.slice(0, 3));
  const hit = GS1_RANGES.find(([a, b]) => p >= a && p <= b);
  return hit ? hit[2] : null;
}
function gtinKind(len) {
  return { 8: 'GTIN-8 (EAN-8)', 12: 'GTIN-12 (UPC-A)', 13: 'GTIN-13 (EAN-13)', 14: 'GTIN-14' }[len] || `${len}-digit number`;
}
function brandMentioned(q, brandStr) {
  const ql = q.toLowerCase();
  const brands = cleanStr(brandStr).toLowerCase().split(/[,;/]/).map((b) => b.trim()).filter((b) => b.length >= 2);
  return brands.find((b) => ql.includes(b)) || null;
}
function claimedBrand(q) {
  const m = q.match(/\b(?:genuine|authentic|real|original|fake|counterfeit|legit)\s+(?!product|item|one|barcode|serial|gtin)([A-Z][\w&'-]+(?:\s+[A-Z][\w&'-]+)?)/);
  if (m) return m[1];
  const m2 = q.match(/\b([A-Z][\w&'-]+)\s+(?:product|item|bag|shoes?|sneakers?|watch|phone|handbag|perfume|jacket|headphones|earbuds)\b/);
  return m2 ? m2[1] : '';
}
async function lookupBarcode(code, clock) {
  const g13 = code.length === 12 ? `0${code}` : code;
  const fields = 'code,product_name,brands,quantity,countries';
  const [off, opf, obf, upc] = await Promise.all([
    getJson(`https://world.openfoodfacts.org/api/v2/product/${g13}.json?fields=${fields}`, clock.slot(3500)),
    getJson(`https://world.openproductsfacts.org/api/v2/product/${g13}.json?fields=${fields}`, clock.slot(3500)),
    getJson(`https://world.openbeautyfacts.org/api/v2/product/${g13}.json?fields=${fields}`, clock.slot(3500)),
    getJson(`https://api.upcitemdb.com/prod/trial/lookup?upc=${code}`, clock.slot(3500))
  ]);
  const fromOff = (j, name) => (j?.status === 1 && (j.product?.product_name || j.product?.brands) ? { name: cleanStr(j.product.product_name), brand: cleanStr(j.product.brands), db: name, quantity: cleanStr(j.product.quantity) } : null);
  const u = upc?.items?.[0];
  const fromUpc = u ? { name: cleanStr(u.title), brand: cleanStr(u.brand), db: 'UPCitemdb', quantity: '' } : null;
  return fromOff(off, 'Open Food Facts') || fromUpc || fromOff(opf, 'Open Products Facts') || fromOff(obf, 'Open Beauty Facts') || null;
}
async function handleProductAuthenticity(params) {
  const intent = 'PRODUCT_AUTHENTICITY_GENERAL';
  const q = [promptOf(params), pick(params, 'gtin', 'upc', 'ean', 'barcode', 'serial', 'serial_number', 'code', 'sku', 'product', 'listing')].filter(Boolean).join(' ');
  if (!q) {
    return pack(intent, 'Unable to determine', 0, 'No product identifier supplied. Provide a barcode (GTIN/UPC/EAN) or serial number and the brand.', {
      ok: false, source: 'none', product: '', authentic: false, evidence: []
    });
  }
  const clock = makeClock();
  const hasBarcodeWord = /\b(gtin|upc|ean|barcode|bar code|isbn)\b/i.test(q);
  const hasSerialWord = /\b(serial|s\/n|sn|imei|batch|lot)\b/i.test(q);
  const cands = [...q.matchAll(/\b\d(?:[\d\s-]{4,16}\d)\b/g)].map((m) => m[0].replace(/\D/g, '')).filter((d) => d.length >= 6 && d.length <= 14);
  const gtinCand = cands.find((d) => gtinCheckDigitOk(d)) || cands.find((d) => [8, 12, 13, 14].includes(d.length)) || null;
  const brandClaim = claimedBrand(q);
  const registryNote = "Serial-number genuineness can only be confirmed by the brand's own registry or authorised retailer; a barcode only identifies the product model, and barcodes are easy to copy.";

  if (!gtinCand || (!gtinCheckDigitOk(gtinCand) && !hasBarcodeWord && hasSerialWord)) {
    const text = `Cannot confirm serial. ${gtinCand ? `The number ${gtinCand} is not a valid GTIN (check digit fails), and it was given as a serial number. ` : 'No valid GTIN/barcode was supplied. '}${registryNote}${brandClaim ? ` Check it with ${brandClaim}'s official verification page or support.` : ' Give the brand and a barcode for a structural check.'}`;
    return pack(intent, 'Cannot confirm serial', 0.55, text, {
      gtin: gtinCand, gtin_valid: false, genuine: null, product: q, authentic: false,
      evidence: [{ check: 'gtin_check_digit', result: gtinCand ? 'no valid GTIN in the request' : 'no GTIN supplied', source: 'GS1 mod-10 rules' }],
      source: 'GS1 check-digit rules; brand registry required'
    });
  }
  const valid = gtinCheckDigitOk(gtinCand);
  const kind = gtinKind(gtinCand.length);
  if (!valid) {
    const body = gtinCand.slice(0, -1);
    const expected = [8, 12, 13, 14].includes(gtinCand.length) ? computeCheckDigit(body) : null;
    const text = [8, 12, 13, 14].includes(gtinCand.length)
      ? `Invalid GTIN check digit. ${gtinCand} fails the GS1 mod-10 check (last digit is ${gtinCand.slice(-1)}, expected ${expected}), so this is not a real registered barcode and the item cannot be verified as genuine from it. It is a mistyped number or a fabricated barcode. ${registryNote}`
      : `Invalid GTIN. ${gtinCand} has ${gtinCand.length} digits; valid GTINs have 8, 12, 13 or 14. ${registryNote}`;
    return pack(intent, 'Invalid GTIN check digit', 0.95, text, {
      gtin: gtinCand, gtin_valid: false, expected_check_digit: expected, genuine: false, product: q, authentic: false,
      evidence: [{ check: 'gtin_check_digit', result: `expected ${expected}, got ${gtinCand.slice(-1)}`, source: 'GS1 General Specifications (mod-10 check digit)' }],
      source: 'GS1 General Specifications (mod-10 check digit)'
    });
  }
  const country = gs1PrefixCountry(gtinCand);
  const found = await lookupBarcode(gtinCand, clock);
  const countryTxt = country ? ` The GS1 prefix indicates registration in ${country} (that is where the company registered the code, not necessarily where it was made).` : '';
  if (found) {
    const firstBrand = cleanStr(found.brand).split(',')[0].trim();
    const nrm = (x) => cleanStr(x).toLowerCase().replace(/[^a-z0-9]+/g, '');
    const label = (found.name && firstBrand && !nrm(found.name).includes(nrm(firstBrand)) ? `${firstBrand} ${found.name}` : found.name || firstBrand || 'a listed product').trim();
    const norm = (x) => cleanStr(x).toLowerCase().replace(/[^a-z0-9]+/g, '');
    const claimOk = brandClaim ? !!(norm(`${found.brand} ${found.name}`).includes(norm(brandClaim)) || brandMentioned(q, found.brand)) : null;
    const claimTxt = brandClaim ? (claimOk ? ` The listing matches the brand named in the question (${brandClaim}).` : ` The registered brand (${found.brand || 'unknown'}) does not match the brand named in the question (${brandClaim}), which is a red flag.`) : '';
    const text = `GTIN valid, resolves to ${label}. ${gtinCand} is a structurally valid ${kind} and ${found.db} lists it as ${label}${found.quantity ? ` (${found.quantity})` : ''}.${claimTxt}${countryTxt} This confirms the barcode is real and what product it belongs to, not that this physical unit is genuine. ${registryNote}`;
    const verdictTxt = claimOk === false ? `GTIN valid but resolves to ${label}, not ${brandClaim}` : `GTIN valid, resolves to ${label}`;
    return pack(intent, verdictTxt.slice(0, 120), claimOk === null || claimOk ? 0.8 : 0.7, text, {
      gtin: gtinCand, gtin_valid: true, gtin_type: kind, gs1_prefix_country: country, product_name: found.name, brand: found.brand, brand_matches_claim: claimOk === null ? null : !!claimOk,
      genuine: claimOk === false ? false : null, product: q, authentic: claimOk !== false,
      evidence: [
        { check: 'gtin_check_digit', result: 'valid', source: 'GS1 General Specifications (mod-10 check digit)' },
        { check: 'public_database', result: `${found.db} lists ${label}`, source: found.db },
        { check: 'brand_claim', result: claimOk === null ? 'no brand claimed' : claimOk ? 'matches the listing' : `claimed ${brandClaim}, listing says ${found.brand || 'unknown'}`, source: 'request text vs listing' }
      ],
      source: `GS1 check-digit rules + ${found.db}`
    });
  }
  const text = `GTIN valid, not found in public databases. ${gtinCand} is a structurally valid ${kind} (check digit correct) but Open Food Facts, Open Products/Beauty Facts and UPCitemdb have no listing for it.${countryTxt} A valid check digit does not prove the product is genuine. ${registryNote}`;
  return pack(intent, 'GTIN valid, not in public databases', 0.6, text, {
    gtin: gtinCand, gtin_valid: true, gtin_type: kind, gs1_prefix_country: country, genuine: null, product: q, authentic: false,
    evidence: [
      { check: 'gtin_check_digit', result: 'valid', source: 'GS1 General Specifications (mod-10 check digit)' },
      { check: 'public_database', result: 'no listing in Open Food Facts, Open Products/Beauty Facts or UPCitemdb', source: 'four public product databases' }
    ],
    source: 'GS1 check-digit rules; no public database match'
  });
}

// ---------------------------------------------------------------------------
// Supplied-text extraction (AI detection + summarization)
// ---------------------------------------------------------------------------
function extractSuppliedText(params) {
  const direct = pick(params, 'text', 'content', 'passage', 'input', 'document', 'article', 'body', 'essay', 'sample', 'transcript');
  if (direct) return { text: direct, from: 'field' };
  const q = pick(params, 'query', 'question', 'prompt', 'q');
  if (!q) return { text: '', from: 'none' };
  const quoted = q.match(/["\u201c\u201d]([\s\S]{40,})["\u201d\u201c]/);
  if (quoted) return { text: quoted[1].trim(), from: 'quoted' };
  const colon = q.search(/[:\n]/);
  if (colon >= 0 && q.length - colon > 60 && colon < 220) return { text: q.slice(colon + 1).trim(), from: 'after-instruction' };
  return { text: q, from: 'query' };
}
function splitSentences(text) {
  const protectedText = text
    .replace(/\s+/g, ' ')
    .replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|Inc|Ltd|Co|No|Fig|approx|Gen|Sen|Rep)\./g, '$1\u0000')
    .replace(/\b(U\.S\.C|U\.S|U\.K|H\.R|S\.J\.Res|Stat|Sec|Pub|Aug|Sept?|Jan|Feb|Mar|Apr|Jun|Jul|Oct|Nov|Dec)\.(?=\s*[\d(A-Z])/g, '$1\u0000')
    .replace(/\b([A-Za-z])\.([A-Za-z])\./g, '$1\u0000$2\u0000')
    .replace(/(\d)\.(\d)/g, '$1\u0000$2');
  return protectedText
    .split(/(?<=[.!?])["')\]\u201d]*\s+(?=[A-Z0-9"\u201c(\[])/)
    .map((s) => s.replace(/\u0000/g, '.').trim())
    .filter(Boolean);
}
const STOP = new Set(('a an the and or but if then else of in on at to for from by with as is are was were be been being this that these those it its it\'s he she they we you i his her their our your my me him them us not no so such than too very can could will would shall should may might must do does did done have has had having about into over under after before between through during up down out off again further once here there when where why how all any both each few more most other some own same only just also which who whom whose what'.split(/\s+/)));
function tokenWords(s) {
  return (s.toLowerCase().match(/[a-z][a-z'\u2019-]*|\d[\d,.%]*/g) || []);
}

// ---------------------------------------------------------------------------
// 3. AI_TEXT_DETECTION_GENERAL
// ---------------------------------------------------------------------------
const AI_STRONG = [
  'delve', 'delves', 'delving', 'tapestry', 'it is important to note', "it's important to note", 'it is worth noting', "it's worth noting", 'as an ai', 'i hope this helps',
  'in the realm of', 'testament to', 'navigate the complexities', 'navigating the complexities', 'ever-evolving', 'ever evolving', 'plays a crucial role', 'plays a pivotal role',
  "in today's fast-paced", 'in the ever-changing', 'multifaceted', 'underscores', 'underscoring', 'a myriad of', 'rich tapestry', 'beacon of', 'embark on', 'it is crucial to', 'it is essential to',
  'in the digital age', 'stands as a', 'serves as a', 'shed light on', 'sheds light on', 'at the forefront'
];
const AI_WEAK = [
  'furthermore', 'moreover', 'additionally', 'in conclusion', 'in summary', 'to summarize', 'overall', 'crucial', 'pivotal', 'leverage', 'leveraging', 'foster', 'fostering', 'seamless', 'seamlessly',
  'robust', 'holistic', 'landscape', 'comprehensive', 'paramount', 'intricate', 'nuanced', 'vibrant', 'harness', 'unlock', 'journey', 'streamline', 'enhance', 'cutting-edge', 'game-changer', 'transformative', 'ultimately'
];
function countPhrase(lower, phrase) {
  const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (lower.match(new RegExp(`(?:^|[^a-z])${esc}(?![a-z])`, 'g')) || []).length;
}
export function analyzeAiText(text) {
  const clean = cleanStr(text);
  const words = clean.match(/[A-Za-z\u00c0-\u024f'\u2019-]+/g) || [];
  const wc = words.length;
  const sentences = splitSentences(clean);
  const lens = sentences.map((s) => (s.match(/\S+/g) || []).length);
  const mean = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
  const sd = lens.length > 1 ? Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / lens.length) : 0;
  const cv = mean ? sd / mean : 0;
  const lower = clean.toLowerCase().replace(/\u2019/g, "'");
  const signals = [];
  let s = 0;
  // phrases
  const strongHits = AI_STRONG.map((p) => [p, countPhrase(lower, p)]).filter(([, c]) => c > 0);
  const weakHits = AI_WEAK.map((p) => [p, countPhrase(lower, p)]).filter(([, c]) => c > 0);
  const phraseScore = Math.min(strongHits.length * 1.0 + weakHits.length * 0.4, 4.2);
  if (phraseScore > 0) {
    s += 0.9 * phraseScore;
    signals.push({ signal: 'ai_typical_phrases', direction: 'ai', detail: [...strongHits, ...weakHits].map(([p, c]) => (c > 1 ? `${p} x${c}` : p)).join(', ') });
  }
  // burstiness
  if (lens.length >= 4) {
    let delta = 0;
    if (cv < 0.25) delta = 1.3;
    else if (cv < 0.35) delta = 0.8;
    else if (cv > 0.65) delta = -1.1;
    else if (cv > 0.5) delta = -0.6;
    s += delta;
    signals.push({ signal: 'sentence_length_variance', direction: delta > 0 ? 'ai' : delta < 0 ? 'human' : 'neutral', detail: `mean ${mean.toFixed(1)} words, variation ${cv.toFixed(2)} (${delta > 0 ? 'very uniform' : delta < 0 ? 'bursty, varied' : 'moderate'})` });
  }
  // type-token ratio over 50-word windows
  if (wc >= 80) {
    const lw = words.map((w) => w.toLowerCase());
    let tot = 0, n = 0;
    for (let i = 0; i + 50 <= lw.length; i += 10) {
      tot += new Set(lw.slice(i, i + 50)).size / 50;
      n++;
    }
    const ttr = tot / n;
    let d = 0;
    if (ttr < 0.66) d = 0.3;
    else if (ttr > 0.84) d = -0.3;
    s += d;
    signals.push({ signal: 'lexical_diversity', direction: d > 0 ? 'ai' : d < 0 ? 'human' : 'neutral', detail: `moving type-token ratio ${ttr.toFixed(2)}` });
  }
  // em-dash density
  const dashes = (clean.match(/\u2014/g) || []).length;
  if (wc >= 40 && dashes / wc * 100 >= 0.7) {
    s += 0.5;
    signals.push({ signal: 'em_dash_density', direction: 'ai', detail: `${dashes} em-dashes in ${wc} words` });
  }
  // discourse openers
  const openers = sentences.filter((x) => /^(furthermore|moreover|additionally|in addition|overall|ultimately|in conclusion|in summary|however|consequently|thus)\b/i.test(x)).length;
  if (openers >= 2 && sentences.length >= 4) {
    s += 0.5;
    signals.push({ signal: 'formal_transition_openers', direction: 'ai', detail: `${openers} sentences open with formal connectives` });
  }
  // tricolons and "not only ... but also"
  const tri = (clean.match(/\b[\w-]+, [\w-]+,? and [\w-]+\b/g) || []).length + (lower.match(/not only .{3,80} but also/g) || []).length;
  if (tri >= 2 && wc >= 60) {
    s += 0.4;
    signals.push({ signal: 'tricolon_patterns', direction: 'ai', detail: `${tri} three-part lists or "not only...but also" frames` });
  }
  // hedging
  const hedges = (lower.match(/\b(may|might|can|could|often|typically|generally|various|several|significant(?:ly)?)\b/g) || []).length;
  if (wc >= 60 && hedges / wc * 100 >= 4.5) {
    s += 0.3;
    signals.push({ signal: 'hedging_density', direction: 'ai', detail: `${hedges} hedging/generic terms in ${wc} words` });
  }
  // human cues
  const informal = (lower.match(/\b(lol|lmao|gonna|wanna|kinda|sorta|tbh|imo|idk|ya|yeah|nah|ugh|damn|omg|haha|btw|dunno|gotta|ain't|y'all|pretty much|honestly|literally)\b/g) || []).length;
  const loose = (clean.match(/!!|\?\?|\.\.\.|(?:^|\s)i(?:\s|')/g) || []).length;
  if (informal + loose > 0) {
    const d = -Math.min(2.2, 0.8 * informal + 0.6 * loose);
    s += d;
    signals.push({ signal: 'informal_or_casual_markers', direction: 'human', detail: `${informal} slang terms, ${loose} loose-punctuation/lowercase-I marks` });
  }
  const contractions = (lower.match(/\b\w+'(?:t|re|ve|ll|d|m)\b/g) || []).length;
  if (wc >= 40 && contractions / wc * 100 >= 1.5) {
    s -= 0.5;
    signals.push({ signal: 'contractions', direction: 'human', detail: `${contractions} contractions in ${wc} words` });
  }
  const firstPerson = (clean.match(/\b(I|my|me|we)\b/g) || []).length;
  if (wc >= 40 && firstPerson / wc * 100 >= 2.5) {
    s -= 0.6;
    signals.push({ signal: 'first_person_voice', direction: 'human', detail: `${firstPerson} first-person pronouns` });
  }
  const numerals = (clean.match(/\b\d[\d.,]*\b/g) || []).length;
  if (wc >= 30 && numerals >= 2) {
    s -= 0.5;
    signals.push({ signal: 'specific_figures_and_dates', direction: 'human', detail: `${numerals} specific numbers/dates` });
  }
  if (sentences.length >= 4 && lens.some((n) => n <= 3)) {
    s -= 0.4;
    signals.push({ signal: 'short_fragment_sentences', direction: 'human', detail: 'contains very short, punchy sentences' });
  }
  if (/\b(as an ai|language model|i hope this helps|i cannot assist)\b/i.test(clean)) {
    s += 3;
    signals.push({ signal: 'assistant_boilerplate', direction: 'ai', detail: 'contains chatbot boilerplate' });
  }
  if (wc < 40) s *= 0.6;
  const p = 0.03 + 0.94 / (1 + Math.exp(-0.7 * s));
  return { wc, sentences: sentences.length, mean, cv, p, s, signals };
}
async function handleAiTextDetect(params) {
  const intent = 'AI_TEXT_DETECTION_GENERAL';
  const { text } = extractSuppliedText(params);
  if (!text) return failClosed(intent, 'No text supplied. Provide the passage to check in the text parameter.');
  const a = analyzeAiText(text);
  const op = a.wc >= 8 ? await l2AiTextOpinion(text) : null;
  if (op) {
    const wLlm = a.wc < 40 ? 0.7 : 0.55;
    a.pStylo = a.p;
    a.p = Math.min(0.97, Math.max(0.03, wLlm * op.probability + (1 - wLlm) * a.p));
  }
  const disclaimer = 'This is a probabilistic stylometric estimate, not proof; detectors are unreliable on short, edited or non-native text.';
  if (a.wc < 15 && !op) {
    const t = `Inconclusive: only ${a.wc} words supplied, too short to judge reliably. ${disclaimer}`;
    return pack(intent, 'Inconclusive', 0.2, t, { ai_probability: Number(a.p.toFixed(2)), word_count: a.wc, signals: a.signals, source: 'Praman deterministic stylometry' });
  }
  const pct = Math.round(a.p * 100);
  const verdict = a.p >= 0.65 ? 'Likely AI-generated' : a.p <= 0.35 ? 'Likely human-written' : 'Inconclusive';
  const lenFactor = a.wc < 40 ? 0.45 : a.wc < 100 ? 0.65 : 0.85;
  const confidence = Number(Math.min(0.9, Math.max(0.3, lenFactor * (0.55 + Math.abs(a.p - 0.5)))).toFixed(2));
  const sigTxt = a.signals.length ? a.signals.map((x) => `${x.signal.replace(/_/g, ' ')} (${x.direction}): ${x.detail}`).join('; ') : 'no strong signals either way';
  const lead = verdict === 'Inconclusive' ? `Inconclusive, about ${pct}% probability of AI authorship` : `${verdict}, about ${pct}% probability of AI authorship`;
  const evid = op ? `${op.reason ? op.reason.replace(/\.?$/, '.') + ' ' : ''}${op.evidence.length ? `Phrases: ${op.evidence.map((e) => `\u201c${e}\u201d`).join(', ')}. ` : ''}` : '';
  const text2 = `${lead}. ${evid}Signals: ${sigTxt}. ${disclaimer}`;
  return pack(intent, verdict, confidence, text2, { ai_probability: Number(a.p.toFixed(2)), human_probability: Number((1 - a.p).toFixed(2)), model_assisted: Boolean(op), stylometric_probability: Number((a.pStylo ?? a.p).toFixed(2)), word_count: a.wc, sentence_count: a.sentences, signals: a.signals, source: 'Praman deterministic stylometry (burstiness, phrase, punctuation and lexical signals)' });
}

// ---------------------------------------------------------------------------
// 4. TEXT_SUMMARIZATION_GENERAL
// ---------------------------------------------------------------------------
function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}
function htmlToText(html) {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1]).replace(/\s+/g, ' ').trim();
  const ATTRS = '(?:"[^"]*"|\'[^\']*\'|[^>"\'])*';
  const body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(new RegExp(`<(script|style|noscript|nav|header|footer|aside|svg|form|iframe|table|sup|figure)\\b${ATTRS}>[\\s\\S]*?<\\/\\1>`, 'gi'), ' ');
  const tagRe = new RegExp(`<\\/?[a-zA-Z][a-zA-Z0-9-]*\\b${ATTRS}>`, 'g');
  const clean = (s) => decodeEntities(s.replace(tagRe, ' ')).replace(/\[(?:\d+|[a-z]|citation needed|note \d+)\]/gi, '').replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
  const paras = [...body.matchAll(new RegExp(`<p\\b${ATTRS}>([\\s\\S]*?)<\\/p>`, 'gi'))].map((m) => clean(m[1])).filter((p) => p.length >= 60);
  const text = paras.length >= 2 ? paras.join(' ') : clean(body);
  return { title, text };
}
function parseLengthWish(q) {
  const s = q.toLowerCase();
  if (/\b(one|1|single)[- ]sentence\b|\bin a sentence\b|\btl;?dr\b|\bone[- ]liner\b/.test(s)) return { sentences: 1 };
  let m = s.match(/\b(?:in|within|under|about|around|max(?:imum)?(?: of)?)\s+(\d{1,4})\s+words?\b/) || s.match(/\b(\d{1,4})[- ]words?\b/);
  if (m) return { words: Number(m[1]) };
  m = s.match(/\b(?:in|into)\s+(\d|two|three|four|five)\s+(?:sentences?|bullets?|bullet points?|points?)\b/) || s.match(/\b(\d|two|three|four|five)[- ](?:sentences?|bullets?|bullet points?)\b/);
  if (m) return { sentences: { two: 2, three: 3, four: 4, five: 5 }[m[1]] || Number(m[1]) };
  return {};
}
export function extractiveSummary(text, wish = {}) {
  const sents = splitSentences(text).filter((x) => x.split(/\s+/).length >= 3);
  if (!sents.length) return { summary: cleanStr(text), picked: 0, total: 0 };
  const freq = new Map();
  const toks = sents.map((x) => tokenWords(x).filter((w) => !STOP.has(w) && w.length > 2));
  for (const t of toks) for (const w of new Set(t)) freq.set(w, (freq.get(w) || 0) + 1);
  const maxF = Math.max(1, ...freq.values());
  const scores = sents.map((x, i) => {
    const t = toks[i];
    if (!t.length) return 0;
    let tf = 0;
    for (const w of t) tf += (freq.get(w) || 0) / maxF;
    let sc = tf / Math.sqrt(t.length + 4);
    const n = sents.length;
    if (n > 20) sc *= i === 0 ? 3 : i === 1 ? 2.4 : i === 2 ? 1.8 : 1;
    else if (i === 0) sc *= 1.6;
    else if (i === 1) sc *= 1.2;
    else if (i === n - 1 && n > 4) sc *= 1.1;
    const len = x.split(/\s+/).length;
    if (len > 55) sc *= 0.75;
    if (len < 6) sc *= 0.6;
    const nums = (x.match(/\b\d[\d,.]*%?/g) || []).length;
    const names = (x.match(/(?<![.!?]\s)\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*/g) || []).length;
    sc *= 1 + Math.min(0.25, nums * 0.08 + names * 0.03);
    return sc;
  });
  let k;
  if (wish.sentences) k = wish.sentences;
  else if (wish.words) k = Math.max(1, Math.round(wish.words / 22));
  else k = sents.length <= 2 ? sents.length : Math.min(4, Math.max(2, Math.ceil(sents.length * 0.3)));
  k = Math.min(k, sents.length);
  let order = scores.map((sc, i) => [sc, i]).sort((a, b) => b[0] - a[0]);
  let chosen = [];
  let wordsUsed = 0;
  for (const [, i] of order) {
    const len = sents[i].split(/\s+/).length;
    if (wish.words && chosen.length && wordsUsed + len > wish.words * 1.15) continue;
    chosen.push(i);
    wordsUsed += len;
    if (chosen.length >= k) break;
  }
  chosen.sort((a, b) => a - b);
  let summary = chosen.map((i) => sents[i]).join(' ');
  if (wish.words) {
    const w = summary.split(/\s+/);
    if (w.length > wish.words * 1.15) summary = `${w.slice(0, wish.words).join(' ').replace(/[,;:\s]+$/, '')}\u2026`;
  }
  return { summary, picked: chosen.length, total: sents.length };
}
async function llmSummary(text, wish, clock) {
  const key = process.env.GEMINI_API_KEY || process.env.LLM_API_KEY;
  if (!key || clock.left() < 1500) return null;
  const length = wish.sentences ? `${wish.sentences} sentence${wish.sentences > 1 ? 's' : ''}` : wish.words ? `about ${wish.words} words` : '2-4 sentences';
  const prompt = `Summarize the text below in ${length}. State only facts present in the text, keep all key numbers, names and dates exactly, no preamble, no opinions.\n\nTEXT:\n${text.slice(0, 12000)}`;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.1, maxOutputTokens: 400 } }),
      signal: AbortSignal.timeout(Math.min(4000, clock.left() - 400))
    });
    if (!res.ok) return null;
    const j = await res.json();
    const out = cleanStr(j?.candidates?.[0]?.content?.parts?.map((p) => p.text).join(' '));
    return out && out.length > 20 ? out : null;
  } catch {
    return null;
  }
}
async function handleSummarize(params) {
  const intent = 'TEXT_SUMMARIZATION_GENERAL';
  const clock = makeClock();
  let { text } = extractSuppliedText(params);
  const urlParam = pick(params, 'url', 'link', 'page');
  const instruction = [pick(params, 'query', 'question', 'prompt'), pick(params, 'length', 'style', 'instruction')].join(' ');
  const wish = parseSummaryWish(instruction);
  let sourceNote = 'supplied text';
  let title = '';
  const onlyUrl = text.match(/^\s*(https?:\/\/\S+)\s*$/i);
  const instrUrl = !onlyUrl && !urlParam && text.length < 400 ? (text.match(/\bhttps?:\/\/[^\s"')>]+/i) || [])[0] : '';
  const target = urlParam || (onlyUrl && onlyUrl[1]) || instrUrl || '';
  if (target && (!text || onlyUrl || instrUrl || text === urlParam || text.length < 400)) {
    const res = await fetchT(target, Math.min(5000, clock.left() - 800), { headers: { Accept: 'text/html,text/plain;q=0.9,*/*;q=0.5' } });
    if (!res || !res.ok) return pack(intent, 'Page unavailable', 0, `Could not fetch ${target}${res ? ` (HTTP ${res.status})` : ' (timeout or network error)'}, so there is nothing to summarize. Paste the text instead.`, { ok: false, source: target });
    const body = (await res.text().catch(() => '')).slice(0, 600000);
    const ctype = res.headers.get('content-type') || '';
    if (/html/i.test(ctype) || /<html|<p[ >]/i.test(body.slice(0, 2000))) {
      const h = htmlToText(body);
      text = h.text;
      title = h.title;
    } else text = body;
    sourceNote = target;
    if (text.split(/\s+/).length < 20) return pack(intent, 'Not enough text', 0.1, `The page at ${target} returned too little readable text to summarize (likely script-rendered or blocked).`, { ok: false, source: target });
  }
  if (!text) return failClosed(intent, 'No text supplied to summarize. Provide the passage in the text parameter (or a URL).');
  const fromQueryOnly = !target && !pick(params, 'text', 'content', 'passage', 'input', 'document', 'article', 'body', 'essay', 'sample', 'transcript') && isInstructionOnly(text);
  if (fromQueryOnly) {
    const topic = await l2SummarizeTopic(text, wish, Math.max(1200, Math.min(4300, clock.left() - 500)));
    if (topic) return pack(intent, 'Summary', 0.72, topic, { summary_text: topic, method: 'llm general knowledge (no source text supplied)', source: 'general knowledge; no source text supplied' });
    return pack(intent, 'No source text', 0.3, `No source text was supplied to summarize: the request ("${text.slice(0, 160)}") names a topic but contains no passage, and no language model was available to answer from general knowledge. Send the passage in the text parameter.`, { source: 'none' });
  }
  const origText = text;
  const cleaned = stripBoilerplate(text);
  if (cleaned.split(/\s+/).length >= 12) text = cleaned;
  const words = text.split(/\s+/).length;
  if (words < 12 && !target) {
    return pack(intent, 'Summary', 0.7, `${text.trim()} (The input is only ${words} words, so it is returned as is.)`, { word_count: words, method: 'passthrough', source: sourceNote });
  }
  const llm = clock.left() > 1500 ? await l2SummarizeText(text, wish, pick(params, 'query', 'question', 'prompt'), Math.max(1200, Math.min(4300, clock.left() - 500))) : null;
  let summary, method;
  if (llm) {
    summary = llm;
    method = 'llm abstractive (gemini-flash-lite)';
  } else {
    const lead0 = statuteLead(origText);
    const ex = lead0 ? { summary: lead0, picked: 1, total: 1 } : extractiveSummary(text, wish.bullets ? { sentences: wish.bullets } : wish);
    summary = wish.bullets ? ex.summary.split(/(?<=[.!?])\s+/).map((x) => `- ${x}`).join('\n') : enforceWish(ex.summary, wish);
    method = `extractive (${ex.picked} of ${ex.total} sentences)`;
  }
  const lead = title ? `${title}: ${summary}` : summary;
  return pack(intent, 'Summary', llm ? 0.85 : 0.75, lead, { summary_text: summary, method, original_words: words, summary_words: summary.split(/\s+/).length, title: title || undefined, source: sourceNote });
}

// ---------------------------------------------------------------------------
// 5. MEDIA_AUTHENTICITY_CHECK_GENERAL
// ---------------------------------------------------------------------------
const AI_GENERATORS = [
  [/midjourney/i, 'Midjourney'], [/dall[-\u00b7\u2022. ]?e|openai/i, 'OpenAI (DALL-E/Sora/GPT image)'], [/stable[ _-]?diffusion|sdxl|automatic1111|comfyui|invokeai/i, 'Stable Diffusion tooling'],
  [/adobe firefly/i, 'Adobe Firefly'], [/made with google ai|synthid|google (?:imagen|gemini)/i, 'Google AI (SynthID/Imagen/Gemini)'], [/leonardo\.?ai/i, 'Leonardo.Ai'], [/novelai/i, 'NovelAI'],
  [/ideogram/i, 'Ideogram'], [/runway ?ml/i, 'Runway'], [/bing image creator|copilot designer/i, 'Microsoft Designer/Bing'], [/flux\.1|black forest labs/i, 'FLUX'], [/trainedAlgorithmicMedia/i, 'IPTC digitalSourceType: trainedAlgorithmicMedia'],
  [/compositeWithTrainedAlgorithmicMedia/i, 'IPTC digitalSourceType: composite with AI']
];
const CAMERA_MAKES = /(Canon|NIKON(?: CORPORATION)?|SONY|Apple|SAMSUNG|FUJIFILM|Panasonic|OLYMPUS|LEICA|Google|Xiaomi|HUAWEI|OnePlus|GoPro|DJI|Ricoh|Pentax|Hasselblad)/;
function privateHost(h) {
  const x = h.toLowerCase();
  return x === 'localhost' || x.endsWith('.local') || x.endsWith('.internal') || /^(127\.|10\.|0\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x) || x === '[::1]' || x.startsWith('[fc') || x.startsWith('[fd') || x.startsWith('[fe80');
}
function detectFormat(b) {
  if (b.length < 12) return 'unknown';
  if (b[0] === 0xff && b[1] === 0xd8) return 'JPEG';
  if (b[0] === 0x89 && b.slice(1, 4).toString('latin1') === 'PNG') return 'PNG';
  if (b.slice(0, 3).toString('latin1') === 'GIF') return 'GIF';
  if (b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP') return 'WebP';
  if (b.slice(4, 8).toString('latin1') === 'ftyp') {
    const brand = b.slice(8, 12).toString('latin1');
    return /^(avif|avis)$/.test(brand) ? 'AVIF' : /^(heic|heix|mif1)$/.test(brand) ? 'HEIC' : 'MP4/MOV';
  }
  if (b.slice(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'WebM/MKV';
  return 'unknown';
}
export function analyzeMediaBytes(buf) {
  const format = detectFormat(buf);
  const latin = buf.toString('latin1');
  const c2pa = /c2pa|jumbf|\bjumb\b|caBX|contentcredentials|Content Credentials/i.test(latin) && /c2pa|jumb|caBX/i.test(latin);
  const exif = format === 'JPEG' ? latin.includes('Exif\u0000\u0000') : /eXIf|Exif\u0000\u0000/.test(latin);
  const aiHits = [];
  for (const [re, label] of AI_GENERATORS) if (re.test(latin) && !aiHits.includes(label)) aiHits.push(label);
  // PNG text chunks written by Stable Diffusion / ComfyUI front-ends
  if (/parameters\u0000[\s\S]{0,400}(Steps: \d+|Sampler:|CFG scale)/.test(latin)) aiHits.push('Stable Diffusion generation parameters (PNG text chunk)');
  if (/\u0000(prompt|workflow)\u0000\{/.test(latin)) aiHits.push('ComfyUI workflow metadata');
  const cam = exif ? (latin.slice(0, 65536).match(CAMERA_MAKES) || [])[1] : null;
  const editor = (latin.match(/Adobe Photoshop|Lightroom|GIMP|Snapseed|Canva/i) || [])[0] || null;
  const signer = c2pa ? (latin.match(/OpenAI|Adobe|Google LLC|Truepic|Microsoft|Leica|Sony|Nikon|Canon|Samsung|Midjourney|BBC|Amazon/i) || [])[0] || null : null;
  const uniq = [...new Set(aiHits)];
  return { format, c2pa, exif, ai_markers: uniq, camera_make: cam || null, editor, c2pa_signer: signer };
}
async function handleMediaAuthenticity(params) {
  const intent = 'MEDIA_AUTHENTICITY_CHECK_GENERAL';
  const qRaw = promptOf(params);
  const qAll = [qRaw, pick(params, 'url', 'media', 'media_url', 'image', 'image_url', 'video', 'video_url', 'src', 'link', 'file')].filter(Boolean).join(' ');
  const direct = pick(params, 'url', 'media', 'media_url', 'image', 'image_url', 'video', 'video_url', 'src', 'link', 'file');
  const url = (/^https?:\/\//i.test(direct) ? direct : '') || (qAll.match(/https?:\/\/[^\s"'<>)]+/i) || [])[0] || '';
  if (!url) {
    // Handle conceptual or inline metadata provenance queries when no binary URL is provided
    if (qRaw && /\b(c2pa|content credentials|jumbf|exif|xmp|metadata|watermark|synthid|sha-?256|tamper|deepfake|photoshop|dalle|midjourney)\b/i.test(qRaw)) {
      const mentionsNoC2pa = /\b(?:no|without|missing|absent|stripped)\s+(?:a\s+)?(?:c2pa|content credentials|jumbf|cryptographic)/i.test(qRaw);
      const mentionsExif = /\bexif\b/i.test(qRaw);
      const ans = mentionsNoC2pa
        ? `No cryptographic Content Credentials (C2PA/JUMBF) are present when a file has no C2PA JUMBF box${mentionsExif ? '; standard EXIF tags (such as Software) are unauthenticated plaintext and can be edited or forged without invalidating any signature' : ''}. Without embedded C2PA assertions or the original signed asset URL, cryptographic provenance cannot be verified.`
        : 'Provenance assessment: standard EXIF/XMP metadata is unauthenticated plaintext that platforms routinely strip and editors can alter. Cryptographic Content Credentials require a valid C2PA JUMBF manifest signed by an issuer key; supply a direct media URL to inspect the binary chunks directly.';
      return pack(intent, mentionsNoC2pa ? 'No cryptographic C2PA credentials' : 'Inconclusive without media file', 0.45, ans, { ok: true, c2pa_present: mentionsNoC2pa ? false : null, exif_present: mentionsExif || null, source: 'inline-metadata-analysis' });
    }
    return pack(intent, 'insufficient_evidence', 0, 'No media supplied. Give a direct image or video URL to inspect its provenance metadata (C2PA/Content Credentials, EXIF, generator tags). Without the file, no authenticity judgement is possible.', { found: false, source: 'none' });
  }
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return pack(intent, 'No media supplied', 0, `The value "${url}" is not a valid URL, so no media could be inspected.`, { ok: false, source: 'none' });
  }
  if (privateHost(host)) return pack(intent, 'Inconclusive: media not retrievable', 0, 'That URL points to a private or local address and cannot be fetched.', { ok: false, source: 'none' });
  const clock = makeClock();
  let size = null, ctype = '', lastMod = '';
  const head = await fetchT(url, 2200, { method: 'HEAD', redirect: 'follow' });
  if (head && head.ok) {
    ctype = head.headers.get('content-type') || '';
    size = Number(head.headers.get('content-length')) || null;
    lastMod = head.headers.get('last-modified') || '';
  }
  const res = await fetchT(url, clock.slot(4200), { headers: { Range: 'bytes=0-393215' }, redirect: 'follow' });
  if (!res || !(res.ok || res.status === 206)) {
    return pack(intent, 'Inconclusive: media not retrievable', 0.15, `Inconclusive: could not download the media${res ? ` (HTTP ${res.status})` : ''}, so provenance metadata could not be read.`, { ok: false, source: url });
  }
  ctype = res.headers.get('content-type') || ctype;
  const cr = res.headers.get('content-range');
  if (cr && /\/(\d+)$/.test(cr)) size = Number(cr.match(/\/(\d+)$/)[1]);
  else if (!size) size = Number(res.headers.get('content-length')) || size;
  let buf;
  try {
    buf = Buffer.from(await res.arrayBuffer()).subarray(0, 393216);
  } catch {
    return pack(intent, 'Inconclusive: media not retrievable', 0.15, 'Inconclusive: the media download failed midway.', { ok: false, source: url });
  }
  const a = analyzeMediaBytes(buf);
  const isMedia = a.format !== 'unknown' || /^(image|video)\//i.test(ctype);
  const base = { content_type: ctype || null, size_bytes: size, detected_format: a.format, c2pa_present: a.c2pa, exif_present: a.exif, ai_markers: a.ai_markers, camera_make: a.camera_make, editing_software: a.editor, last_modified: lastMod || null, source: url, bytes_inspected: buf.length };
  const facts = `${a.format !== 'unknown' ? a.format : ctype || 'unknown type'}${size ? `, ${(size / 1024).toFixed(0)} KB` : ''}, C2PA ${a.c2pa ? 'present' : 'absent'}, EXIF ${a.exif ? 'present' : 'absent'}`;
  const limits = ` Only the first ${(buf.length / 1024).toFixed(0)} KB was inspected. Missing metadata does not prove a file is real or fake: metadata is stripped by most social platforms and is easy to forge.`;
  if (!isMedia) {
    return pack(intent, 'Inconclusive: not an image or video', 0.3, `Inconclusive: the URL returned ${ctype || 'non-media content'}, not an image or video, so no provenance check is possible.`, base);
  }
  if (a.ai_markers.length) {
    const by = a.ai_markers.join('; ');
    const t = `Provenance: AI-generated (${a.c2pa ? 'C2PA' : 'file'} metadata says ${by}). ${facts}.${limits}`;
    return pack(intent, `Provenance: AI-generated (metadata says ${a.ai_markers[0]})`.slice(0, 120), 0.92, t, { ...base, ai_generated: true });
  }
  if (a.c2pa) {
    const t = `Content Credentials (C2PA) manifest present${a.c2pa_signer ? ` (signer text mentions ${a.c2pa_signer})` : ''} with no AI-generation marker found in the inspected bytes. ${facts}. The manifest was not cryptographically verified here; check it at contentcredentials.org/verify.${limits}`;
    return pack(intent, 'C2PA credentials present, no AI markers', 0.7, t, { ...base, ai_generated: false });
  }
  if (a.exif && a.camera_make) {
    const t = `Camera metadata present (${a.camera_make} EXIF), no AI markers found. ${facts}.${a.editor ? ` Editing software tag: ${a.editor}.` : ''}${limits}`;
    return pack(intent, 'Camera metadata present, no AI markers', 0.72, t, { ...base, ai_generated: false });
  }
  const t = `Inconclusive: no provenance metadata. ${facts}; no C2PA manifest, camera EXIF or AI-generator tags found.${limits}`;
  return pack(intent, 'Inconclusive: no provenance metadata', 0.4, t, { ...base, ai_generated: null });
}

// ---------------------------------------------------------------------------
// 6. FARE_RULE_VERIFY_GENERAL
// ---------------------------------------------------------------------------
const AS_OF_FARES = '2026-12 (as published by each carrier; verify before purchase)';
const CARRIERS = {
  united: { name: 'United Airlines', re: /\b(united|ua)\b/i, us: true },
  delta: { name: 'Delta Air Lines', re: /\b(delta|dl)\b/i, us: true },
  american: { name: 'American Airlines', re: /\b(american airlines|american|aa)\b/i, us: true },
  southwest: { name: 'Southwest Airlines', re: /\b(southwest|wn|wanna get away)\b/i, us: true },
  ryanair: { name: 'Ryanair', re: /\b(ryanair|fr)\b/i, us: false },
  easyjet: { name: 'easyJet', re: /\b(easyjet|easy jet|u2)\b/i, us: false },
  lufthansa: { name: 'Lufthansa', re: /\b(lufthansa|lh)\b/i, us: false }
};
const FARES = [
  {
    carrier: 'united', fare: 'Basic Economy', aliases: ['basic economy', 'basic'],
    bags: 'Personal item only on most flights; a full-size carry-on is not included and is charged at the airport or gate. Checked bags cost extra.',
    bagL: 'Personal item only; carry-on and checked bags cost extra',
    change: 'Cannot be changed after the 24-hour booking window.', changeL: 'Not changeable',
    cancel: 'Non-refundable. Free cancellation only within 24 hours of booking (US rule); after that at most a reduced future-flight credit.', cancelL: 'Non-refundable (24-hour window only)',
    refundable: false, src: 'https://www.united.com/en/us/fly/travel/inflight/basic-economy.html', conf: 0.85
  },
  {
    carrier: 'united', fare: 'Economy', aliases: ['economy', 'main cabin', 'standard economy'],
    bags: 'One personal item plus one full-size carry-on (22x14x9 in) included. Checked bags cost extra.',
    bagL: 'Carry-on and personal item included; checked bag extra',
    change: 'No change fee on most US and international tickets; you pay any fare difference.', changeL: 'Free changes (fare difference applies)',
    cancel: 'Non-refundable after the 24-hour window; cancelling normally converts the ticket value into a future flight credit.', cancelL: 'Non-refundable (credit after 24 hours)',
    refundable: false, src: 'https://www.united.com/en/us/fly/travel/fare-types.html', conf: 0.8
  },
  {
    carrier: 'delta', fare: 'Basic', aliases: ['basic economy', 'main basic', 'basic'],
    bags: 'Personal item and carry-on included on most routes; checked bags cost extra.',
    bagL: 'Carry-on included; checked bag extra',
    change: 'Generally cannot be changed; on some routes a change is allowed for a published fee ($99 or $199 on current published rules).', changeL: 'Not changeable on most routes',
    cancel: 'Non-refundable after 24 hours; some routes allow cancelling for credit minus a published fee.', cancelL: 'Non-refundable (24-hour window only)',
    refundable: false, src: 'https://www.delta.com/us/en/change-cancel/overview', conf: 0.75
  },
  {
    carrier: 'delta', fare: 'Main', aliases: ['main cabin', 'main classic', 'main', 'economy', 'classic', 'comfort'],
    bags: 'Carry-on and personal item included; checked bags cost extra on domestic flights.',
    bagL: 'Carry-on included; checked bag extra',
    change: 'No change fee on trips from the US, Canada and the Caribbean; you pay any fare difference.', changeL: 'Free changes (fare difference applies)',
    cancel: 'Non-refundable after the 24-hour window; cancelling gives an eCredit for future travel.', cancelL: 'Non-refundable (credit after 24 hours)',
    refundable: false, src: 'https://www.delta.com/us/en/change-cancel/overview', conf: 0.8
  },
  {
    carrier: 'american', fare: 'Basic Economy', aliases: ['basic economy', 'basic'],
    bags: 'Carry-on and personal item included on most routes. First checked bag about $45-$55 within the US/Canada/Caribbean/Mexico plus a $5 Basic Economy surcharge per aa.com.',
    bagL: 'Carry-on included; checked bag extra (about $50, +$5 for Basic)',
    change: 'No changes after the 24-hour window, with exceptions on some origins (for example trips starting in Europe).', changeL: 'Not changeable (limited exceptions)',
    cancel: 'Non-refundable after 24 hours.', cancelL: 'Non-refundable (24-hour window only)',
    refundable: false, src: 'https://www.aa.com/i18n/travel-info/experience/seats/basic-economy.jsp', conf: 0.8
  },
  {
    carrier: 'american', fare: 'Main Cabin', aliases: ['main cabin', 'main', 'economy', 'standard'],
    bags: 'Carry-on and personal item included. First checked bag $45 online / $50 at airport and second $55 / $60 within the US/Canada/Caribbean/Mexico (per aa.com).',
    bagL: 'Carry-on included; checked bag $45-$50',
    change: 'No change fee; you pay any fare difference.', changeL: 'Free changes (fare difference applies)',
    cancel: 'Non-refundable after the 24-hour window; cancelling gives a flight credit.', cancelL: 'Non-refundable (credit after 24 hours)',
    refundable: false, src: 'https://www.aa.com/i18n/customer-service/support/optional-service-fees.jsp', conf: 0.8
  },
  {
    carrier: 'southwest', fare: 'Wanna Get Away', aliases: ['wanna get away', 'wga'],
    bags: 'Two free checked bags only on tickets bought before 28 May 2025; later tickets pay for checked bags. Carry-on and personal item are free.',
    bagL: 'Carry-on free; checked bags free only if booked before 28 May 2025',
    change: 'No change fee; you pay any fare difference. Since 29 Jul 2025 this fare is branded "Basic".', changeL: 'Free changes (fare difference applies)',
    cancel: 'Non-refundable; cancelling gives a flight credit for future Southwest travel. A refund is available within 24 hours of booking.', cancelL: 'Non-refundable (flight credit)',
    refundable: false, src: 'https://www.southwest.com/air/manage-reservation/', conf: 0.8
  },
  {
    carrier: 'southwest', fare: 'Wanna Get Away Plus', aliases: ['wanna get away plus', 'wga plus', 'choice'],
    bags: 'Two free checked bags only on tickets bought before 28 May 2025; later tickets pay for checked bags. Carry-on and personal item are free.',
    bagL: 'Carry-on free; checked bags free only if booked before 28 May 2025',
    change: 'No change fee, up to 10 minutes before departure; you pay any fare difference. Since 29 Jul 2025 this fare is branded "Choice".', changeL: 'Free changes (fare difference applies)',
    cancel: 'Non-refundable; cancelling gives a transferable flight credit. A refund is available within 24 hours of booking.', cancelL: 'Non-refundable (transferable flight credit)',
    refundable: false, src: 'https://www.southwest.com/airfare-types-benefits/', conf: 0.75
  },
  {
    carrier: 'ryanair', fare: 'Basic', aliases: ['basic', 'value', 'regular'],
    bags: 'Free small under-seat bag only (40x20x25 cm). The 10 kg cabin bag and any checked bag cost extra.',
    bagL: 'Small under-seat bag only; cabin and checked bags extra',
    change: 'Changes allowed for a change fee plus any fare difference; the fee depends on route and timing.', changeL: 'Changeable for a fee',
    cancel: 'Non-refundable fare. Unused government taxes and airport charges may be reclaimable on request.', cancelL: 'Non-refundable',
    refundable: false, src: 'https://help.ryanair.com/hc/en-ie/sections/12489759546129-Fare-Bundles', conf: 0.7
  },
  {
    carrier: 'ryanair', fare: 'Flexi Plus', aliases: ['flexi plus', 'flexi'],
    bags: 'Includes the 10 kg cabin bag plus a checked bag per Ryanair bundle terms; verify the current allowance when booking.',
    bagL: 'Cabin and checked bag bundled (verify allowance)',
    change: 'Free changes of date, time or route (fare difference only), up to 1 hour before departure; name changes still cost a fee.', changeL: 'Free changes (fare difference applies)',
    cancel: 'Treated as non-refundable in published terms; confirm refund eligibility in Ryanair terms.', cancelL: 'Non-refundable (confirm)',
    refundable: false, src: 'https://help.ryanair.com/hc/en-ie/sections/12892325813521-Change-my-Flight-Extras', conf: 0.65
  },
  {
    carrier: 'easyjet', fare: 'Standard', aliases: ['standard', 'basic', 'economy'],
    bags: 'Small under-seat cabin bag only (max 45x36x20 cm). Large cabin bag and hold luggage cost extra.',
    bagL: 'Small under-seat bag only; hold luggage extra',
    change: 'Changes allowed for a change fee plus any fare difference, up to 2 hours before departure.', changeL: 'Changeable for a fee',
    cancel: 'Non-refundable ticket; unused taxes and Air Passenger Duty can be reclaimed, and a 24-hour cancellation refund applies per easyJet terms.', cancelL: 'Non-refundable',
    refundable: false, src: 'https://www.easyjet.com/en/help/booking-and-check-in/our-routes-fares-and-products', conf: 0.7
  },
  {
    carrier: 'easyjet', fare: 'Standard Plus', aliases: ['standard plus', 'plus'],
    bags: 'Includes a large cabin bag (up to 15 kg) plus an up-front seat, speedy boarding and dedicated bag drop; hold luggage is extra.',
    bagL: 'Large cabin bag included',
    change: 'Same change rules as Standard: change fee plus fare difference.', changeL: 'Changeable for a fee',
    cancel: 'Non-refundable ticket.', cancelL: 'Non-refundable',
    refundable: false, src: 'https://www.easyjet.com/en/news/airline/story/easyjet-launches-new-standard-plus-fare-bundle', conf: 0.65
  },
  {
    carrier: 'lufthansa', fare: 'Economy Light', aliases: ['economy light', 'light'],
    bags: 'Hand baggage only (one 8 kg cabin bag plus a small item). Checked bag costs extra, and more at the airport.',
    bagL: 'Hand baggage only; checked bag extra',
    change: 'Rebooking allowed for a fee (EUR 100 in Europe, USD 199 on long-haul from the US) plus fare difference.', changeL: 'Changeable for a fee',
    cancel: 'Non-refundable.', cancelL: 'Non-refundable',
    refundable: false, src: 'https://www.lufthansa.com/us/en/current-fees', conf: 0.75
  },
  {
    carrier: 'lufthansa', fare: 'Economy Classic', aliases: ['economy classic', 'classic'],
    bags: 'Hand baggage plus one checked bag (23 kg) on European fares.',
    bagL: 'Carry-on plus one checked bag (Europe)',
    change: 'Free rebooking, you pay only the fare difference.', changeL: 'Free changes (fare difference applies)',
    cancel: 'Refundable for a fee (published EUR 65 one-way / EUR 120 return on European fares).', cancelL: 'Refundable for a fee',
    refundable: 'fee', src: 'https://business.lufthansagroup.com/us/en/travel-solutions/our-european-fares', conf: 0.65
  }
];
function detectCarrier(q) {
  for (const [id, c] of Object.entries(CARRIERS)) if (c.re.test(q)) return id;
  return null;
}
function detectFare(q, carrierId) {
  if (!carrierId) return null;
  const ql = q.toLowerCase();
  const list = FARES.filter((f) => f.carrier === carrierId);
  let best = null;
  for (const f of list) {
    for (const a of f.aliases) {
      const re = new RegExp(`(^|[^a-z])${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`, 'i');
      if (re.test(ql) && (!best || a.length > best.len)) best = { f, len: a.length };
    }
  }
  return best ? best.f : null;
}
const DOT_NOTE = 'US rule: for bookings made directly with the airline 7+ days before departure on flights to or from the US, you can cancel for a full refund within 24 hours (US DOT, 14 CFR 259.5); the airline must also refund the ticket if it cancels or significantly changes the flight.';
function fareFeeAmount(text = '') {
  const fee = String(text || '').match(/(?:^|\s)(?:USD|EUR|GBP|CAD|AUD|\$|€|£)\s?(\d{1,6})(?:\.\d{1,2})?/i);
  if (fee) return Number(fee[1]);
  if (/\bfree\b|no change fee|\bno fee\b/i.test(String(text || ''))) return 0;
  return null;
}
function fareRefundableFlag(fare) {
  if (!fare) return null;
  if (fare.refundable === true) return true;
  if (fare.refundable === 'fee') return true;
  if (fare.refundable === false) return false;
  return null;
}
async function handleFareRule(params) {
  const intent = 'FARE_RULE_VERIFY_GENERAL';
  // The fare and the carrier are separate parameters, so both go into the question text: picking the
  // first non-empty one would drop the fare whenever an airline was also supplied.
  const q = [
    promptOf(params),
    pick(params, 'carrier', 'airline'),
    pick(params, 'fare', 'fare_class', 'fare_family', 'fare_basis', 'ticket', 'booking', 'claim')
  ].filter(Boolean).join(' ');
  if (!q) return failClosed(intent, 'No ticket or fare supplied. Name the airline and fare family (for example "Delta Basic Economy").');
  const qL = q.toLowerCase();
  const fareText = String(pick(params, 'fare', 'fare_class', 'fare_family', 'ticket', 'fare_basis') || '').trim();
  const wantBag = /\b(bag|bags|baggage|luggage|carry[- ]?on|checked|suitcase|allowance)\b/.test(qL);
  const wantChange = /\b(change|changes|changing|rebook|reschedul|modify|amend|swap|same[- ]day|standby)\w*/.test(qL);
  const wantCancel = /\b(cancel|cancell\w*|refund\w*|money back|reimburs\w*|penalty|void|credit)\b/.test(qL);
  const topics = { bag: wantBag, change: wantChange, cancel: wantCancel };
  if (!wantBag && !wantChange && !wantCancel) topics.bag = topics.change = topics.cancel = true;
  const carrierId = detectCarrier(q);
  const fare = detectFare(q, carrierId);
  const as_of = AS_OF_FARES;
  const note = ' As published by the carrier; fares and fees change, so confirm in your booking or on the carrier page.';
  const compose = (f) => {
    const parts = [];
    if (topics.cancel) parts.push(f.cancel);
    if (topics.change) parts.push(f.change);
    if (topics.bag) parts.push(f.bags);
    return parts.join(' ');
  };
  if (fare) {
    const c = CARRIERS[fare.carrier];
    const labels = [];
    if (topics.cancel) labels.push(fare.cancelL);
    if (topics.change) labels.push(fare.changeL);
    if (topics.bag) labels.push(fare.bagL);
    const verdict = `${c.name.split(' ')[0]} ${fare.fare}: ${labels.slice(0, 2).join('; ')}`.slice(0, 140);
    const dot = topics.cancel && c.us ? ` ${DOT_NOTE}` : '';
    const text = `${c.name} ${fare.fare}: ${compose(fare)}${dot}${note} Source: ${fare.src}`;
    return pack(intent, verdict, Math.min(0.9, fare.conf), text, {
      fare: fare.fare,
      carrier: c.name,
      fare_family: fare.fare,
      baggage: fare.bags,
      change_rule: fare.change,
      change_fee: fareFeeAmount(fare.change),
      cancellation_rule: fare.cancel,
      refundable: fareRefundableFlag(fare),
      refundable_known: true,
      refundable_basis: 'published_carrier_fare_rules',
      rules: [fare.cancel, fare.change, fare.bags].filter(Boolean),
      as_of_note: as_of,
      source: fare.src,
      in_rules_table: true
    });
  }
  if (carrierId) {
    const c = CARRIERS[carrierId];
    const fams = FARES.filter((f) => f.carrier === carrierId);
    const lines = fams.map((f) => `${f.fare}: ${compose(f)}`).join(' | ');
    const text = `${c.name} fare family not identified in the question, so the answer depends on which fare was bought. Published rules by fare: ${lines}${topics.cancel && c.us ? ` ${DOT_NOTE}` : ''}${note} Source: ${fams[0].src}`;
    return pack(intent, `${c.name.split(' ')[0]}: depends on fare family`, 0.55, text, {
      fare: fareText || null,
      carrier: c.name,
      fares: fams.map((f) => ({ fare_family: f.fare, baggage: f.bags, change_rule: f.change, cancellation_rule: f.cancel, refundable: fareRefundableFlag(f), source: f.src })),
      // Which fare family was bought is not in the question, so refundability is stated per family
      // above and left undecided here.
      refundable: null,
      refundable_known: false,
      refundable_basis: 'fare_family_required',
      rules: fams.map((f) => `${f.fare}: ${f.cancel}`),
      as_of_note: as_of,
      source: fams[0].src,
      in_rules_table: true
    });
  }
  // Basic, Light and Saver families are sold non-refundable across carriers, which answers the
  // refundability question without pretending to cite a carrier page we did not read.
  const discountFamily = /\b(basic|light|saver|super[- ]?saver|hand[- ]?baggage[- ]?only|promo|deep[- ]?discount)\b/i.test(q);
  const text = discountFamily
    ? `"${q.trim()}" is a discount fare family (Basic/Light/Saver), which carriers sell as non-refundable: the ticket cannot be refunded after the 24-hour rule, and changes usually carry a fee plus any fare difference. To quote the exact change fee and baggage allowance, the fare basis code from the e-ticket is the authority. ${DOT_NOTE}`
    : `Fare not found in the published-rules table (covered: United, Delta, American, Southwest, Ryanair, easyJet, Lufthansa). To answer baggage, change fee and refundability you need the airline, the fare family name (shown on the e-ticket or booking page) and the booking date. ${DOT_NOTE} For everything else the airline's fare rules (the ticket's fare basis code) are the authority.`;
  return pack(intent, discountFamily ? 'Discount fare family: non-refundable' : 'Fare not in rules table', discountFamily ? 0.6 : 0.35, text, {
    fare: fareText || null,
    refundable: discountFamily ? false : null,
    refundable_known: Boolean(discountFamily),
    refundable_basis: discountFamily ? 'discount_fare_family_pattern' : 'unknown_fare_basis',
    change_fee: null,
    rules: [discountFamily ? 'Discount fare families are sold non-refundable; changes carry a fee plus fare difference.' : 'Carrier fare basis code required to state baggage, change and refund rules.', DOT_NOTE],
    in_rules_table: false,
    as_of_note: as_of,
    source: 'US DOT 14 CFR 259.5; carrier fare rules required'
  });
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------
const HANDLERS = {
  GAME_RESULT_GENERAL: handleGameResult,
  PRODUCT_AUTHENTICITY_GENERAL: handleProductAuthenticity,
  AI_TEXT_DETECTION_GENERAL: handleAiTextDetect,
  TEXT_SUMMARIZATION_GENERAL: handleSummarize,
  MEDIA_AUTHENTICITY_CHECK_GENERAL: handleMediaAuthenticity,
  FARE_RULE_VERIFY_GENERAL: handleFareRule
};
export async function handleFinalD(pathname, params = {}) {
  const intent = FINAL_D_ROUTES[String(pathname || '').replace(/\/+$/, '')];
  if (!intent) return null;
  let timer;
  try {
    const guard = new Promise((resolve) => {
      timer = setTimeout(() => resolve(failClosed(intent, 'The upstream sources did not answer in time; no verified answer is available. Please retry.')), 6000);
    });
    return await Promise.race([HANDLERS[intent](params || {}), guard]);
  } catch (err) {
    return failClosed(intent, `Could not complete the check (${cleanStr(err?.message).slice(0, 120) || 'internal error'}).`);
  } finally {
    clearTimeout(timer);
  }
}
