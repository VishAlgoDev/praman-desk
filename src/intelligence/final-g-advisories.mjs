// Frozen-snapshot PHP advisory review (FriendsOfPHP/security-advisories) for SECURITY_REVIEW_GENERAL.
// Pure public data: GitHub contents API (jsDelivr listing fallback) + raw.githubusercontent.com YAML files.

const UA = { 'User-Agent': 'PramanDesk/1.0 (+https://praman-desk-live.vercel.app)', Accept: 'application/vnd.github+json' };
const advisoryCache = new Map();

function cmpParts(a, b) {
  const pa = String(a).split(/[.\-+_]/).map(x => (/^\d+$/.test(x) ? parseInt(x, 10) : null));
  const pb = String(b).split(/[.\-+_]/).map(x => (/^\d+$/.test(x) ? parseInt(x, 10) : null));
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x === null || y === null) continue;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

function satisfies(version, constraint) {
  const m = String(constraint).trim().match(/^(>=|<=|==|!=|<>|>|<|=)?\s*v?(\d[\w.\-+]*)$/);
  if (!m) return false;
  const c = cmpParts(version, m[2]);
  switch (m[1] || '=') {
    case '>=': return c >= 0;
    case '<=': return c <= 0;
    case '>': return c > 0;
    case '<': return c < 0;
    case '!=': case '<>': return c !== 0;
    default: return c === 0;
  }
}

// Parses the fixed layout of FriendsOfPHP advisory YAML files (title, link, cve, branches -> versions, reference).
export function parseAdvisoryYaml(text) {
  const out = { title: '', link: '', cve: null, branches: [] };
  let inBranches = false;
  let current = null;
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const top = raw.match(/^([a-z_]+):\s*(.*)$/);
    if (top) {
      inBranches = top[1] === 'branches';
      const val = top[2].replace(/^['"]|['"]$/g, '').trim();
      if (top[1] === 'title') out.title = val;
      else if (top[1] === 'link') out.link = val;
      else if (top[1] === 'cve') out.cve = /^(?:~|null|)$/i.test(val) ? null : val.toUpperCase();
      continue;
    }
    if (!inBranches) continue;
    const br = raw.match(/^\s{2,}([^\s:][^:]*):\s*$/);
    if (br) { current = { name: br[1].trim(), versions: [] }; out.branches.push(current); continue; }
    const ver = raw.match(/^\s+versions:\s*\[(.*)\]\s*$/);
    if (ver && current) {
      current.versions = ver[1].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    }
  }
  return out;
}

export function advisoryMatches(adv, version) {
  const hits = adv.branches.filter(b => b.versions.length && b.versions.every(c => satisfies(version, c)));
  return hits;
}

async function listAdvisoryFiles(pkg, rev) {
  const headers = { ...UA };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  try {
    const r = await fetch(`https://api.github.com/repos/FriendsOfPHP/security-advisories/contents/${pkg}?ref=${rev}`, { headers, signal: AbortSignal.timeout(3500) });
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j)) {
        return j.filter(f => f.type === 'file' && /\.ya?ml$/i.test(f.name)).map(f => ({ name: f.name, url: f.download_url || `https://raw.githubusercontent.com/FriendsOfPHP/security-advisories/${rev}/${pkg}/${f.name}` }));
      }
    }
  } catch {}
  try {
    const r = await fetch(`https://data.jsdelivr.com/v1/packages/gh/FriendsOfPHP/security-advisories@${rev}?structure=flat`, { headers: { 'User-Agent': UA['User-Agent'] }, signal: AbortSignal.timeout(4500) });
    if (r.ok) {
      const j = await r.json();
      const prefix = `/${pkg}/`;
      return (j.files || []).filter(f => f.name.startsWith(prefix) && /\.ya?ml$/i.test(f.name)).map(f => {
        const name = f.name.slice(prefix.length);
        return { name, url: `https://raw.githubusercontent.com/FriendsOfPHP/security-advisories/${rev}/${pkg}/${name}` };
      });
    }
  } catch {}
  return null;
}

async function loadAdvisories(pkg, rev) {
  const key = `${rev}:${pkg}`;
  if (advisoryCache.has(key)) return advisoryCache.get(key);
  const files = await listAdvisoryFiles(pkg, rev);
  if (!files) return null;
  const docs = await Promise.all(files.map(async f => {
    for (const url of [f.url, `https://cdn.jsdelivr.net/gh/FriendsOfPHP/security-advisories@${rev}/${pkg}/${f.name}`]) {
      try {
        const r = await fetch(url, { headers: { 'User-Agent': UA['User-Agent'] }, signal: AbortSignal.timeout(3500) });
        if (r.ok) return { file: f.name, ...parseAdvisoryYaml(await r.text()) };
      } catch {}
    }
    return null;
  }));
  const ok = docs.filter(Boolean);
  if (ok.length < files.length * 0.9) return null;
  const result = { total: files.length, docs: ok };
  advisoryCache.set(key, result);
  return result;
}

export function parseAdvisoryPrompt(text) {
  const s = String(text || '');
  const rev = (s.match(/\b([0-9a-f]{40})\b/i) || [])[1] || '';
  const pv = s.match(/\b([a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*)@v?(\d[\w.\-+]*)/i);
  if (!pv) return null;
  if (!rev && !/friendsofphp|security-advisories|packagist|composer|\bphp\b/i.test(s)) return null;
  return { pkg: pv[1].toLowerCase(), version: pv[2].replace(/[.,;]+$/, ''), rev: rev.toLowerCase() };
}

// Returns a full response object, or null when the prompt is not a frozen PHP-advisory audit.
export async function reviewPhpAdvisorySnapshot(text) {
  const p = parseAdvisoryPrompt(text);
  if (!p) return null;
  const rev = p.rev || 'master';
  const shortRev = p.rev ? p.rev.slice(0, 12) : 'master';
  const data = await loadAdvisories(p.pkg, rev);
  const asOf = new Date().toISOString();
  if (!data) {
    const msg = `vulnerability_count: unavailable. Could not read FriendsOfPHP/security-advisories@${shortRev} for ${p.pkg} (GitHub and jsDelivr snapshot sources both failed); no count is reported rather than guessing.`;
    return {
      ok: true, found: false, intent: 'SECURITY_REVIEW_GENERAL', verdict: 'Snapshot unavailable', vulnerability_count: null,
      confidence: 0.2, summary: msg, explanation: msg, reason: msg, answer: msg, as_of: asOf
    };
  }
  const matched = [];
  for (const adv of data.docs) {
    const hits = advisoryMatches(adv, p.version);
    if (hits.length) matched.push({ adv, hits });
  }
  const coded = new Map();
  const dupes = [];
  const uncoded = [];
  for (const m of matched) {
    const rec = {
      cve: m.adv.cve, file: m.adv.file, title: m.adv.title, link: m.adv.link,
      ranges: m.hits.map(h => `${h.name}: ${h.versions.join(', ')}`)
    };
    if (m.adv.cve) {
      if (coded.has(m.adv.cve)) dupes.push(rec); else coded.set(m.adv.cve, rec);
    } else uncoded.push(rec);
  }
  const codedList = [...coded.values()].sort((a, b) => a.cve.localeCompare(b.cve));
  const total = codedList.length + uncoded.length;
  const fmt = r => `${r.cve || r.file} (${r.title || 'untitled'}; matched branch ${r.ranges[0]})`;
  const parts = [
    `vulnerability_count: ${total} (unit: vulnerabilities).`,
    `${p.pkg}@${p.version} matches ${matched.length} of ${data.total} advisory records in FriendsOfPHP/security-advisories@${shortRev}${p.rev ? '' : ' (latest)'}: ${codedList.length} distinct CVE${codedList.length === 1 ? '' : 's'} after deduplication${dupes.length ? ` (${dupes.length} duplicate CVE record${dupes.length === 1 ? '' : 's'} removed)` : ''} plus ${uncoded.length} uncoded record${uncoded.length === 1 ? '' : 's'} kept separate (coded ${codedList.length} + uncoded ${uncoded.length} = ${total}).`
  ];
  if (codedList.length) parts.push(`Coded: ${codedList.map(fmt).join('; ')}.`);
  if (uncoded.length) parts.push(`Uncoded: ${uncoded.map(fmt).join('; ')}.`);
  parts.push('Severity is not assessed here and no application safety is inferred. Source: advisory YAML files at the frozen revision, branch version constraints evaluated against the audited version.');
  const summary = parts.join(' ');
  return {
    ok: true,
    found: true,
    intent: 'SECURITY_REVIEW_GENERAL',
    verdict: total ? `${total} advisor${total === 1 ? 'y' : 'ies'} match` : 'No advisories match',
    vulnerability_count: total,
    unit: 'vulnerabilities',
    package: p.pkg,
    version: p.version,
    advisory_revision: p.rev || null,
    advisory_records_matched: matched.length,
    advisory_records_total: data.total,
    distinct_cve_count: codedList.length,
    uncoded_record_count: uncoded.length,
    duplicate_cve_records_removed: dupes.length,
    cves: codedList.map(r => r.cve),
    coded_records: codedList,
    uncoded_records: uncoded,
    confidence: 0.9,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    source: `FriendsOfPHP/security-advisories@${shortRev} via GitHub contents API`,
    as_of: asOf
  };
}
