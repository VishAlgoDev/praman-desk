import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isResearchItem, isPersonalAuthor, isLatinScript, MIN_TITLE_WORDS } from './lib/academic-filters.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const corpus = path.join(rootDir, 'eval-data', 'verified', 'academic_search_crossref.jsonl');

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    const detail = fn();
    passed += 1;
    console.log(`PASS ${name}${detail ? ` -> ${detail}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name} -> ${err.message}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

const rows = fs.readFileSync(corpus, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));

check('a research paper title is admitted', () => {
  const title = 'Specification of Operating Rules for Water Reservoir to Manage Flood Using Z-Notation';
  assert(isResearchItem(title), 'a four-word-plus paper title was refused');
  assert(isResearchItem('Ulcerative sarcoidosis in a renal transplant recipient'), 'a three-word-plus clinical title was refused');
  return 'paper titles admitted';
});

check('the six non-paper records in the corpus are refused', () => {
  const refused = rows.filter(r => !isResearchItem(r.provenance.title));
  const titles = refused.map(r => r.provenance.title);
  const expected = [
    'Book Review:',
    'Correction to',
    'A Reply to',
    'Abstract 7215:',
    'Abstract CS01-2:',
    '6B.07'
  ];
  for (const marker of expected) {
    assert(titles.some(t => t.includes(marker)), `${marker} is still admitted`);
  }
  assert(refused.length >= 6, `expected at least the 6 known non-paper records, got ${refused.length}`);
  return `${refused.length} refused, all 6 known markers among them`;
});

check('a title under four words is refused', () => {
  for (const title of ['Failure', 'The Horror', 'Authors\' Reply', '6B.07']) {
    assert(!isResearchItem(title), `${JSON.stringify(title)} was admitted`);
  }
  assert(MIN_TITLE_WORDS === 4, `the minimum is ${MIN_TITLE_WORDS} words`);
  const short = rows.filter(r => r.provenance.title.trim().split(/\s+/).length < MIN_TITLE_WORDS);
  return `${short.length} corpus rows fall under the rule`;
});

check('a personal author is admitted and an organisation is refused', () => {
  assert(isPersonalAuthor({ given: 'Hasrat', family: 'Alam' }), 'a personal author was refused');
  assert(isPersonalAuthor({ name: 'Sabina Donati' }), 'a two-token free-text name was refused');
  assert(!isPersonalAuthor({ name: 'Vinogradov Russian Language Institute, Russian Academy of Sciences' }),
    'an organisation was admitted as first author');
  assert(!isPersonalAuthor({ family: 'European Commission' }), 'an organisation in family was admitted');
  const orgs = rows.filter(r => !isPersonalAuthor({ name: r.provenance.first_author }));
  return `${orgs.length} corpus rows name an organisation first`;
});

check('a Latin title is admitted and other scripts are refused', () => {
  assert(isLatinScript('Subluxación rotatoria atlanto-axoidea'), 'a Latin-extended title was refused');
  assert(isLatinScript('Structure and Reaction Mechanism of g-Glutamyltranspeptidases'), 'a plain title was refused');
  assert(!isLatinScript('أثر برنامج ارشادي قائم على بعض فنيات علم النفس'), 'an Arabic title was admitted');
  assert(!isLatinScript('ОСВІТНІ НАПРЯМИ У НАВЧАННІ'), 'a Cyrillic title was admitted');
  const others = rows.filter(r => !isLatinScript(r.provenance.title));
  return `${others.length} corpus rows are not Latin script`;
});

console.log(`\n${passed}/${passed + failed} academic filter checks passed`);
if (failed > 0) process.exit(1);
