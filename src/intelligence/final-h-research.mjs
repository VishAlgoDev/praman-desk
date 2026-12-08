/**
 * Agent H: question-focused research synthesis from PubMed abstracts (NCBI E-utilities, keyless).
 * Used by RESEARCH_SYNTHESIS_GENERAL when the question is a literature/findings question.
 */

const UA = { 'User-Agent': 'PramanDesk/2.0 (+https://praman-desk-live.vercel.app)' };
const STOP = new Set('what which who how why when where whether are is was were the a an and or of on in to for with from about main key major findings finding evidence research studies study literature review summarize summarise synthesis synthesize overview current state know known say says tell give list does do did can could should would there their its this that these those latest recent results result'.split(' '));

export function topicTerms(q) {
  return String(q).toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));
}

const clean = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();

function conclusionOf(abstractXml) {
  const parts = [...abstractXml.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map(m => ({ label: (m[1].match(/Label="([^"]+)"/) || [])[1] || '', text: clean(m[2]) }));
  const concl = parts.find(p => /CONCLUSION|INTERPRETATION|FINDINGS|RESULTS/i.test(p.label) && /CONCLUSION|INTERPRETATION/i.test(p.label)) || parts.find(p => /CONCLUSION|INTERPRETATION/i.test(p.label));
  const body = concl ? concl.text : parts.map(p => p.text).join(' ').split(/(?<=[.!?])\s+/).slice(-2).join(' ');
  return body.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 330);
}

export async function pubmedSynthesis(question) {
  const terms = topicTerms(question).slice(0, 6);
  if (terms.length < 1) return null;
  const deadline = AbortSignal.timeout(4300);
  const sr = await fetch(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=4&sort=relevance&term=${encodeURIComponent(terms.join(' ') + ' AND hasabstract AND ("2014"[dp] : "2026"[dp])')}`, { headers: UA, signal: deadline });
  if (!sr.ok) return null;
  const sj = await sr.json();
  const ids = sj?.esearchresult?.idlist || [];
  if (!ids.length) return null;
  const fr = await fetch(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id=${ids.join(',')}`, { headers: UA, signal: deadline });
  if (!fr.ok) return null;
  const xml = await fr.text();
  const items = [...xml.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)].map(m => {
    const b = m[1];
    const abs = (b.match(/<Abstract>([\s\S]*?)<\/Abstract>/) || [])[1];
    if (!abs) return null;
    return {
      title: clean((b.match(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/) || [])[1]).replace(/\.$/, ''),
      year: (b.match(/<PubDate>\s*<Year>(\d{4})/) || b.match(/<Year>(\d{4})/) || [])[1],
      journal: clean((b.match(/<ISOAbbreviation>([\s\S]*?)<\/ISOAbbreviation>/) || [])[1]),
      pmid: (b.match(/<PMID[^>]*>(\d+)<\/PMID>/) || [])[1],
      finding: conclusionOf(abs)
    };
  }).filter(Boolean).slice(0, 3);
  if (!items.length) return null;
  const lead = `Research synthesis for "${String(question).slice(0, 140)}": ${items[0].finding}`;
  const body = items.map((it, i) => `[${i + 1}] ${it.title} (${it.year}${it.journal ? ', ' + it.journal : ''}, PMID ${it.pmid}): ${it.finding}`).join(' ');
  return { lead, text: `${lead} Supporting studies: ${body} Source: PubMed.`, items, total: Number(sj?.esearchresult?.count) || items.length };
}
