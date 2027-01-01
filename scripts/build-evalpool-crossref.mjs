#!/usr/bin/env node
/**
 * Build ACADEMIC_SEARCH_GENERAL preference pairs from Crossref DOI metadata.
 *
 * Only records Crossref actually holds are used, and only those with a title, a real author and
 * a publication year. Crossref carries anonymous records whose sole "author" is the placeholder
 * string &NA;, and records with an empty author list; turning either into "by &NA;" would be a
 * row that reads fine and means nothing, so they are skipped and counted.
 *
 * The intent asks for a topic search ("Topic or question to search scholarly papers for") and
 * answers with ranked titles and DOIs, so the prompt is a search question anchored on the paper's
 * own title, not a bare metadata lookup for a DOI. The material checker reads the prompt against
 * that contract, and a lookup prompt reads as a different task.
 *
 * Crossref types book reviews, corrections, replies and conference abstracts as journal-article,
 * and lists organisations as authors of some records. A row built from one of those asks "who is
 * the first author" and answers with a body name, or presents a correction as a paper, which is
 * what the checker flags. Records whose title is not Latin script are skipped too: the judge reads
 * text, and a title it cannot read is a needs_review, not evidence.
 *
 * Usage:
 *   node scripts/build-evalpool-crossref.mjs [--limit 350] [--out eval-data/verified/academic_search_crossref.jsonl]
 */
import { preferenceRow, sha256, iso, promptsOnDisk, dedupe, writeRows, allVerifiedFiles, arg } from './lib/evalpool-row.mjs';
import { isResearchItem, isPersonalAuthor, isLatinScript } from './lib/academic-filters.mjs';

const API = 'https://api.crossref.org/works';
const MAILTO = 'evalpool@praman.dev';
const limit = Number(arg('--limit', '350'));
const out = arg('--out', 'eval-data/verified/academic_search_crossref.jsonl');
const PAGE = 300;

const isPlaceholder = (name) => !name || /^&NA;$|^NA$|^n\/a$/i.test(name.trim());

const authorName = (a) => {
  const given = (a.given || '').trim();
  const family = (a.family || '').trim();
  if (family) return given ? `${given} ${family}` : family;
  return (a.name || '').trim();
};

const rows = [];
const skipped = { noTitle: 0, noAuthor: 0, placeholderAuthor: 0, noYear: 0, noDoi: 0, nonResearch: 0, organisationAuthor: 0, nonLatinTitle: 0 };
const seenDoi = new Set();
let requests = 0;
let offset = 0;
let rateLimited = null;

// Offset paging, not cursor: cursor paging here walks into records that carry no author metadata,
// and a page of those tells us nothing about how many good records exist.
while (rows.length < limit && offset < PAGE * 3) {
  const url = `${API}?rows=${PAGE}&offset=${offset}&select=DOI,title,author,published,issued,container-title,type`
    + `&filter=type:journal-article,from-pub-date:2010-01-01&mailto=${MAILTO}`;
  let body;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    requests += 1;
    if (res.status === 429) {
      rateLimited = `HTTP 429 on request ${requests}`;
      break;
    }
    if (!res.ok) {
      console.error(`Crossref answered HTTP ${res.status} on request ${requests}`);
      break;
    }
    body = await res.json();
  } catch (e) {
    console.error(`Crossref request failed: ${e.message}`);
    break;
  }
  const message = body.message || {};
  const items = message.items || [];
  if (!items.length) break;
  const observedAt = iso();

  for (const item of items) {
    if (rows.length >= limit) break;
    const doi = item.DOI;
    if (!doi) { skipped.noDoi += 1; continue; }
    if (seenDoi.has(doi)) continue;
    const title = (item.title || []).map((t) => String(t).trim()).filter(Boolean)[0];
    if (!title) { skipped.noTitle += 1; continue; }
    if (!isResearchItem(title)) { skipped.nonResearch += 1; continue; }
    if (!isLatinScript(title)) { skipped.nonLatinTitle += 1; continue; }
    const authorRecords = (item.author || []).filter(Boolean);
    const authors = authorRecords.map(authorName).filter(Boolean);
    if (!authors.length) { skipped.noAuthor += 1; continue; }
    if (authors.every(isPlaceholder)) { skipped.placeholderAuthor += 1; continue; }
    if (!isPersonalAuthor(authorRecords.find((a) => authorName(a)) || {})) { skipped.organisationAuthor += 1; continue; }
    const parts = (item.published || item.issued || {}).dateParts || (item.published || item.issued || {})['date-parts'];
    const year = parts?.[0]?.[0];
    if (!year) { skipped.noYear += 1; continue; }

    seenDoi.add(doi);
    const container = (item.containerTitle || item['container-title'] || [])[0] || null;
    rows.push(preferenceRow({
      intent: 'ACADEMIC_SEARCH_GENERAL',
      prompt: `Search Crossref for the paper on the topic "${title}": what is its DOI, the first author and the publication year?`,
      chosen: `Crossref holds "${title}" by ${authors.join(', ')}, published ${year}`
        + `${container ? ` in ${container}` : ''}, DOI ${doi} (Crossref type ${item.type || 'unknown'}). `
        + `Retrieved from Crossref at ${observedAt}.`,
      rejected: `Crossref holds no paper on the topic "${title}", so the DOI, the first author and the year are unknown.`,
      provenance: {
        source_kind: 'crossref_api',
        source_url: `${API}/${doi}`,
        derivation: url,
        observed_at: observedAt,
        response_sha256: sha256({ doi, title, authors, year, container, type: item.type }),
        doi,
        title,
        first_author: authors[0],
        author_count: authors.length,
        year,
        container_title: container,
        type: item.type || null
      }
    }));
  }

  offset += PAGE;
  if (offset >= (message['total-results'] || 0)) break;
  await new Promise((r) => setTimeout(r, 500));
}

const seen = promptsOnDisk(allVerifiedFiles().filter((f) => f !== out));
const { kept, dropped } = dedupe(rows, seen);
writeRows(out, kept);

console.log(`wrote ${kept.length} rows to ${out}`);
console.log(`requests: ${requests} (offset paging, ${PAGE} records per page)`);
const skippedTotal = Object.values(skipped).reduce((a, b) => a + b, 0);
if (skippedTotal) console.log(`skipped ${skippedTotal} records: ${JSON.stringify(skipped)}`);
if (dropped.length) console.log(`dropped ${dropped.length} rows whose prompt already existed (${dropped[0].duplicateOf})`);
if (rateLimited) console.log(`RATE LIMITED: ${rateLimited} — rerun later`);
if (!kept.length) {
  console.error('no row was built: nothing here can be submitted as attested');
  process.exitCode = 1;
}
