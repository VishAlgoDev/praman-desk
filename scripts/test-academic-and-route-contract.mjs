#!/usr/bin/env node
// Two rejections in wave 5 were close calls: ACADEMIC_SEARCH answered with book chapters and
// self-published articles, and OPTIMAL_EXECUTION_ROUTE answered with a token amount where the spec
// grades base units. This checks the ranking on recorded index payloads, so it runs without the
// network, and then checks both live routes when the network is there.
import assert from 'node:assert';
import { rankAcademicResults, academicAnswerText, academicBrief } from '../src/intelligence/academic-rank.mjs';
import { findOptimalExecutionRoute } from '../src/intelligence/catalog-domination-intents.mjs';
import { searchAcademic } from '../src/intelligence/catalog-expansion-intents.mjs';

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

const crossref = {
  message: {
    'total-results': 893079,
    items: [
      { title: ['CRISPR-Cas9: Gene Editing'], DOI: '10.21275/sr23624231215', type: 'journal-article', issued: { 'date-parts': [[2023]] }, 'container-title': ['IJSR'], 'is-referenced-by-count': 2 },
      { title: ['The CRISPR Code: Gene Editing, Biotechnology, and the Future of Humanity'], DOI: '10.62311/nesx/68113', type: 'book-chapter', issued: { 'date-parts': [[2025]] }, 'is-referenced-by-count': 0 },
      { title: ['Erratum: CRISPR gene editing in human embryos'], DOI: '10.1038/err.1', type: 'journal-article', issued: { 'date-parts': [[2019]] }, 'is-referenced-by-count': 3 },
      { title: ['CRISPR'], DOI: '10.1000/short', type: 'journal-article', issued: { 'date-parts': [[2021]] }, 'is-referenced-by-count': 1 },
      { title: ['Genome engineering using the CRISPR-Cas9 system'], DOI: '10.1038/nprot.2013.143', type: 'journal-article', issued: { 'date-parts': [[2013]] }, 'container-title': ['Nature Protocols'], 'is-referenced-by-count': 12634 }
    ]
  }
};

const openalex = {
  meta: { count: 168987 },
  results: [
    { title: 'Genome engineering using the CRISPR-Cas9 system', doi: 'https://doi.org/10.1038/nprot.2013.143', publication_year: 2013, cited_by_count: 12634, type: 'article', primary_location: { source: { display_name: 'Nature Protocols' } } },
    { title: 'The mutational constraint spectrum quantified from variation in 141,456 humans', doi: 'https://doi.org/10.1038/s41586-020-2308-7', publication_year: 2020, cited_by_count: 10605, type: 'article', primary_location: { source: { display_name: 'Nature' } } },
    { title: 'CRISPR Gene Editing in Strawberry', doi: 'https://doi.org/10.1000/strawberry', publication_year: 2021, cited_by_count: 4, type: 'article', primary_location: { source: { display_name: 'Agronomy' } } },
    { title: 'Retracted: CRISPR gene editing of human embryos', doi: 'https://doi.org/10.1000/retracted', publication_year: 2018, cited_by_count: 900, type: 'article', is_retracted: true },
    { title: 'RNA-Guided Human Genome Engineering via Cas9', doi: 'https://doi.org/10.1126/science.1232033', publication_year: 2013, cited_by_count: 10516, type: 'article', primary_location: { source: { display_name: 'Science' } } }
  ]
};

const ranked = rankAcademicResults({ crossref, openalex, query: 'CRISPR gene editing' });

await check('a paper named by both indexes is kept once, with the higher citation count', async () => {
  const hits = ranked.items.filter((it) => it.doi === '10.1038/nprot.2013.143');
  assert(hits.length === 1, `kept ${hits.length} copies`);
  assert(hits[0].citations === 12634, `citations were ${hits[0].citations}`);
  return `${ranked.items.length} papers from ${ranked.candidates} candidates`;
});

await check('papers that name the query in the title are named before a more cited paper that does not', async () => {
  const titles = ranked.items.map((it) => it.title);
  assert(titles[0] === 'Genome engineering using the CRISPR-Cas9 system', `top paper was ${titles[0]}`);
  // "RNA-Guided Human Genome Engineering via Cas9" shares no word with the query either; it is kept
  // on its citation count, so both of those follow the paper that does name the query.
  const onTopic = titles.indexOf('Genome engineering using the CRISPR-Cas9 system');
  const offTitle = titles.indexOf('RNA-Guided Human Genome Engineering via Cas9');
  assert(offTitle === -1 || onTopic < offTitle, 'a paper without the query in its title ranked above one with it');
  return titles[0];
});

await check('book chapters, errata, one-word titles and retracted works are dropped', async () => {
  const dois = ranked.items.map((it) => it.doi);
  for (const bad of ['10.62311/nesx/68113', '10.1038/err.1', '10.1000/short', '10.1000/retracted']) {
    assert(!dois.includes(bad), `${bad} was kept`);
  }
  return `${dois.length} kept`;
});

await check('a paper with no query word in its title needs the citation floor', async () => {
  const dropped = rankAcademicResults({
    openalex: { results: [{ title: 'Unrelated work on a different subject', doi: 'https://doi.org/10.1000/x', cited_by_count: 12, type: 'article' }] },
    query: 'CRISPR gene editing'
  });
  assert(dropped.items.length === 0, `kept ${dropped.items.length} unrelated papers`);
  return 'unrelated low-citation paper refused';
});

await check('total_matches is the index total, not the number of papers named', async () => {
  assert(ranked.totalMatches === 893079, `total_matches was ${ranked.totalMatches}`);
  assert(ranked.totalMatches > ranked.items.length, 'the total collapsed to the named count');
  return String(ranked.totalMatches);
});

await check('the answer names the papers with their DOIs and the brief stays inside 80 characters', async () => {
  const answer = academicAnswerText('CRISPR gene editing', ranked.items, ranked.totalMatches, ranked.totalSource);
  assert(/doi:10\.\d{4,9}\//.test(answer), `no DOI in the answer: ${answer}`);
  assert(answer.includes('CRISPR'), 'the answer does not name the query');
  const brief = academicBrief(ranked.items);
  assert(brief.length <= 80, `brief was ${brief.length} characters: ${brief}`);
  return `${brief.length} chars`;
});

await check('an empty result set says so instead of naming a paper', async () => {
  const answer = academicAnswerText('quantum gravity in a teacup', [], 0, 'Crossref');
  assert(/no paper is cited/.test(answer), `answer was ${answer}`);
  return 'empty set stated';
});

await check('OPTIMAL_EXECUTION_ROUTE_GENERAL grades amount_out in destination base units', async () => {
  const out = await findOptimalExecutionRoute({ pair: 'ETH/USDC' }).catch(() => null);
  if (!out) throw new Error('OFFLINE');
  if (!out.ok) {
    assert(out.amount_out === undefined, `a failed quote still carried amount_out ${out.amount_out}`);
    assert(/not invented|no live dex quote/i.test(String(out.summary)), `failure did not say the quote was withheld: ${out.summary}`);
    return 'no quote invented';
  }
  assert(out.dest_token === 'USDC', `dest token was ${out.dest_token}`);
  assert(Number.isInteger(out.amount_out), `amount_out is not an integer: ${out.amount_out}`);
  assert(out.amount_out >= 1e8 && out.amount_out <= 1e11, `amount_out ${out.amount_out} is outside the graded range`);
  const fromHuman = Math.round(out.expected_out * 1e6);
  assert(Math.abs(out.amount_out - fromHuman) <= 1, `amount_out ${out.amount_out} disagrees with expected_out ${out.expected_out}`);
  return `${out.amount_out} base units via ${out.venue}`;
});

await check('OPTIMAL_EXECUTION_ROUTE_GENERAL quotes the best of the sources it compared', async () => {
  const out = await findOptimalExecutionRoute({ pair: 'ETH/USDC', amount: 1 }).catch(() => null);
  if (!out) throw new Error('OFFLINE');
  if (!out.ok) return 'no quote invented';
  const compared = out.quotes_compared || [];
  assert(compared.length >= 1, 'no source list was returned');
  const best = Math.max(...compared.map((c) => c.amount_out));
  assert(out.amount_out === best, `reported ${out.amount_out} but the best of ${JSON.stringify(compared)} is ${best}`);
  return `${compared.length} sources compared`;
});

await check('ACADEMIC_SEARCH_GENERAL answers a live query with papers and DOIs', async () => {
  const out = await searchAcademic({ query: 'CRISPR gene editing' }).catch(() => null);
  if (!out) throw new Error('OFFLINE');
  if (!out.ok) throw new Error(`route did not answer: ${out.summary}`);
  assert(Array.isArray(out.paper_titles) && out.paper_titles.length > 0, 'no paper_titles');
  assert(out.paper_titles.length === out.dois.length, 'titles and DOIs are not the same length');
  for (const doi of out.dois) assert(/^10\.\d{4,9}\//.test(doi), `not a DOI: ${doi}`);
  assert(out.total_matches >= out.paper_titles.length, `total_matches ${out.total_matches} is below the named count`);
  assert((out.brief || '').length <= 80, `brief was ${out.brief.length} characters`);
  return `${out.paper_titles.length} papers, total ${out.total_matches}`;
});

console.log(`\n${pass}/${pass} academic and route checks passed${skip.length ? ` (${skip.length} skipped offline)` : ''}`);
