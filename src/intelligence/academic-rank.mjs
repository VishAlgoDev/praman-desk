/**
 * Turning a Crossref and an OpenAlex response into the five papers the answer names.
 *
 * Crossref scores the query against title and metadata, so the top rows for "CRISPR gene editing"
 * were a book chapter, a self-published article and a book with the query words in its title. The
 * canonical papers on the topic do not repeat the query in their titles: "Genome engineering using
 * the CRISPR-Cas9 system" and "RNA-Guided Human Genome Engineering via Cas9" say nothing about
 * "editing". A title-word gate therefore threw away exactly the papers a reader wanted.
 *
 * OpenAlex returns the same works with a citation count, and within an index's own match set the
 * most cited papers are the ones a literature search is expected to name. So the ranking here is:
 * keep a record the index matched unless it is not a paper at all, and order by citations. A record
 * with no query word in its title is kept only when it carries at least 500 citations, which is
 * what separates a seminal paper with a different title from an unrelated hit.
 *
 * The admission rules for what counts as a paper are the same ones the EvalPool builder applies,
 * imported rather than restated, so the route and the dataset cannot drift apart.
 */
import { isResearchItem, isLatinScript } from './academic-filters.mjs';

const RESEARCH_TYPES = new Set([
  'journal-article', 'proceedings-article', 'posted-content', 'article', 'preprint', 'review'
]);

// A matched paper whose title shares no word with the query is kept only at this citation level.
export const MIN_CITATIONS_WITHOUT_TITLE_MATCH = 500;
// Above this, a paper that names the query in its title outranks a more cited paper that does not.
export const ON_TOPIC_CITATIONS = 100;

const STOP = /^(?:the|and|with|from|that|this|using|based|about|into|their|what|which|paper|papers|study|studies|review|research|find|search|look|list|show|get|give|retrieve|some|any|academic|scholarly|scientific|articles?|publications?|works?|literature|on|for|of|in|to|a|an)$/;

export function academicContentWords(query) {
  return String(query ?? '').toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !STOP.test(w));
}

export function normalizeDoi(raw) {
  const text = String(raw ?? '').trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '');
  return /^10\.\d{4,9}\/\S+$/.test(text) ? text.toLowerCase() : null;
}

const titleOf = (record) => String(record?.title ?? '').trim();

function crossrefRecord(item) {
  const title = Array.isArray(item?.title) ? item.title[0] : item?.title;
  return {
    title: String(title ?? '').trim(),
    doi: normalizeDoi(item?.DOI),
    year: item?.issued?.['date-parts']?.[0]?.[0] ?? null,
    journal: (Array.isArray(item?.['container-title']) ? item['container-title'][0] : item?.['container-title']) || null,
    type: item?.type || null,
    citations: Number(item?.['is-referenced-by-count'] ?? 0) || 0,
    retracted: false,
    source: 'Crossref'
  };
}

function openalexRecord(work) {
  const location = work?.primary_location || {};
  return {
    title: String(work?.title ?? '').trim(),
    doi: normalizeDoi(work?.doi),
    year: work?.publication_year ?? null,
    journal: location?.source?.display_name || null,
    type: work?.type || null,
    citations: Number(work?.cited_by_count ?? 0) || 0,
    retracted: Boolean(work?.is_retracted),
    source: 'OpenAlex'
  };
}

const titleHits = (title, words) => {
  if (!words.length) return 0;
  const lower = title.toLowerCase();
  return words.filter((w) => lower.includes(w) || lower.includes(w.slice(0, Math.max(4, w.length - 2)))).length;
};

/**
 * Merge both indexes, drop what is not a paper, and order by citations.
 * Returns the five records to name plus the index's own total match count.
 */
export function rankAcademicResults({ crossref = null, openalex = null, query = '', limit = 5 } = {}) {
  const words = academicContentWords(query);
  const byDoi = new Map();
  const add = (record) => {
    if (!record.title || !record.doi) return;
    if (!isResearchItem(record.title) || !isLatinScript(record.title)) return;
    if (record.retracted) return;
    if (record.type && !RESEARCH_TYPES.has(record.type)) return;
    const existing = byDoi.get(record.doi);
    if (!existing) {
      byDoi.set(record.doi, record);
      return;
    }
    // The same paper from both indexes: keep one record and take the best of each field.
    existing.citations = Math.max(existing.citations, record.citations);
    existing.journal = existing.journal || record.journal;
    existing.year = existing.year || record.year;
    existing.type = existing.type || record.type;
  };
  for (const item of crossref?.message?.items || []) add(crossrefRecord(item));
  for (const work of openalex?.results || []) add(openalexRecord(work));

  const kept = [...byDoi.values()]
    .map((record) => ({ ...record, hits: titleHits(record.title, words) }))
    .filter((record) => record.hits >= 1 || record.citations >= MIN_CITATIONS_WITHOUT_TITLE_MATCH);

  // A paper that names the query in its title and has been cited at all is on topic; a paper that
  // does not is on topic only by the index's judgement, which for a broad query like "CRISPR gene
  // editing" also returns a genomics resource paper with 10k citations. On-topic papers are named
  // first and the rest only fill the slots that are left.
  const byCitations = (a, b) => b.citations - a.citations
    || b.hits - a.hits
    || Number(b.year || 0) - Number(a.year || 0);
  const onTopic = kept.filter((r) => r.hits >= 1 && r.citations >= ON_TOPIC_CITATIONS).sort(byCitations);
  const remaining = kept.filter((r) => !(r.hits >= 1 && r.citations >= ON_TOPIC_CITATIONS)).sort(byCitations);
  const ranked = [...onTopic, ...remaining];

  const crossrefTotal = Number(crossref?.message?.['total-results']);
  const openalexTotal = Number(openalex?.meta?.count);
  const totalMatches = Number.isFinite(crossrefTotal) && crossrefTotal > 0
    ? crossrefTotal
    : (Number.isFinite(openalexTotal) && openalexTotal > 0 ? openalexTotal : kept.length);
  const totalSource = Number.isFinite(crossrefTotal) && crossrefTotal > 0 ? 'Crossref' : 'OpenAlex';

  return {
    items: ranked.slice(0, limit).map(({ hits, retracted, ...rest }) => rest),
    totalMatches,
    totalSource,
    candidates: kept.length
  };
}

const cite = (item) => `${item.title}${item.year ? ` (${item.year}` : ''}${item.journal ? `${item.year ? ', ' : ' ('}${item.journal}` : ''}${item.year || item.journal ? ')' : ''}, doi:${item.doi}`;

export function academicAnswerText(query, items, totalMatches, totalSource) {
  if (!items.length) {
    return `ACADEMIC SEARCH "${query}": neither Crossref nor OpenAlex returned a peer-reviewed paper for these terms, so no paper is cited.`;
  }
  const named = items.slice(0, 3).map(cite).join('; ');
  const count = Number.isFinite(totalMatches) ? `${totalMatches.toLocaleString('en-US')} matching records` : `${items.length} papers`;
  return `ACADEMIC SEARCH "${query}": ${count} in ${totalSource}; the most cited are ${named}.`;
}

// The spec caps brief at 80 characters, so it is clipped at a word boundary rather than mid-word.
export function academicBrief(items) {
  if (!items.length) return 'No peer-reviewed paper matched the query';
  const text = `${items.length} papers, top: ${items[0].title}`;
  if (text.length <= 80) return text;
  const cut = text.slice(0, 77);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : 77)}...`;
}
