/**
 * Agent H: deterministic topic classifier for TEXT_CLASSIFICATION_GENERAL.
 * Topic lexicon + label aliases so supplied labels (e.g. "economy", "tech", "spam") are scored semantically.
 */

export const TOPICS = {
  finance: { name: 'Finance / Economy', aliases: ['finance', 'financial', 'economy', 'economic', 'economics', 'business', 'markets', 'market', 'banking', 'money', 'investing', 'investment', 'stocks', 'trade', 'billing', 'payments', 'payment'], re: /\b(?:interest\s+rates?|central\s+bank|inflation|gdp|stocks?|shares?|equit(?:y|ies)|bonds?|yields?|invoice|payment|billing|bank(?:ing)?|loan|mortgage|dividend|earnings|revenue|profit|market|markets|currency|exchange\s+rate|fed|ecb|basis\s+points?|recession|fiscal|monetary|tariff|ipo|usdc|usd|escrow|tax|vat|budget|credit|debt)\b/gi },
  politics: { name: 'Politics', aliases: ['politics', 'political', 'government', 'policy', 'election', 'elections', 'world', 'law'], re: /\b(?:election|vote[sd]?|voters?|senate|congress|parliament|president|prime\s+minister|minister|legislation|bill|lawmakers?|government|campaign|candidate|party|democrat|republican|policy|treaty|sanctions?|diplomat\w*|referendum)\b/gi },
  sports: { name: 'Sports', aliases: ['sports', 'sport', 'athletics', 'games'], re: /\b(?:match|game|league|season|coach|player|team|goal|score[sd]?|tournament|championship|cup|final|playoffs?|olympic\w*|football|soccer|basketball|tennis|cricket|baseball|nba|nfl|fifa|win(?:s|ning)?|defeat\w*|athlete)\b/gi },
  technology: { name: 'Technology', aliases: ['technology', 'tech', 'software', 'it', 'computing', 'ai', 'internet', 'engineering'], re: /\b(?:software|app|api|server|cloud|ai|machine\s+learning|algorithm|database|code|developer|startup|smartphone|chip|processor|gpu|network|internet|blockchain|crypto\w*|open[-\s]?source|bug|deploy\w*|framework|firmware|cyber\w*)\b/gi },
  security: { name: 'Cybersecurity', aliases: ['security', 'cybersecurity', 'infosec', 'threat', 'threats', 'malware', 'phishing', 'fraud'], re: /\b(?:cve|vuln\w*|backdoor|phish\w*|malware|exploit|xss|sqli|ssrf|ransomware|breach\w*|hack\w*|payload|botnet|zero-day|ddos|credential\s+stuffing|scam)\b/gi },
  health: { name: 'Health', aliases: ['health', 'healthcare', 'medical', 'medicine', 'wellness', 'fitness', 'nutrition'], re: /\b(?:patients?|doctor|hospital|clinical|trial|disease|symptoms?|treatment|therapy|vaccine|drug|diagnos\w*|surgery|health|medical|nutrition|diet|cancer|diabetes|virus|infection|mental)\b/gi },
  science: { name: 'Science', aliases: ['science', 'scientific', 'research', 'physics', 'chemistry', 'biology', 'space', 'astronomy'], re: /\b(?:researchers?|study|experiment|physics|chemistry|biology|quantum|particles?|telescope|nasa|planet|galaxy|species|genome|laboratory|hypothesis|scientists?|orbit)\b/gi },
  entertainment: { name: 'Entertainment', aliases: ['entertainment', 'movies', 'movie', 'film', 'music', 'celebrity', 'culture', 'arts'], re: /\b(?:movie|film|album|singer|actor|actress|box\s+office|concert|streaming|series|episode|oscar|grammy|director|celebrity|song|band|netflix|theatre|theater)\b/gi },
  weather: { name: 'Weather', aliases: ['weather', 'climate', 'environment'], re: /\b(?:weather|storm|rain|snow|temperature|forecast|wind|humidity|hurricane|celsius|fahrenheit|flood\w*|drought|heatwave|climate)\b/gi },
  legal: { name: 'Legal', aliases: ['legal', 'law', 'compliance', 'contract', 'contracts', 'regulatory'], re: /\b(?:contract|clause|obligation|indemnity|nda|liability|arbitration|statute|msa|sla|court|lawsuit|plaintiff|defendant|judge|ruling|attorney|compliance|regulation|settlement|license)\b/gi },
  shipping: { name: 'Shipping / Logistics', aliases: ['shipping', 'logistics', 'delivery', 'transport', 'transportation', 'supply chain'], re: /\b(?:shipment|delivery|tracking|parcel|freight|port|vessel|cargo|eta|customs|carrier|warehouse|courier|container|package)\b/gi },
  support: { name: 'Customer support', aliases: ['support', 'customer support', 'customer service', 'helpdesk', 'help desk', 'complaint', 'complaints', 'ticket', 'account', 'account access', 'technical support', 'refund', 'refunds', 'returns', 'service'], re: /\b(?:password|reset|log\s?in|login|sign\s?in|cannot|can't|unable\s+to|refund|return|order|account|support|help|issue|problem|ticket|charged|cancel\w*|subscription|not\s+working|error|locked|access)\b/gi },
  spam: { name: 'Spam / promotion', aliases: ['spam', 'promotion', 'promotional', 'advertisement', 'ad', 'ads', 'marketing', 'junk'], re: /\b(?:free\s+gift|click\s+here|act\s+now|limited\s+time|winner|you(?:'ve|\s+have)\s+won|congratulations|discount|% off|buy\s+now|subscribe|unsubscribe|lottery|prize|viagra|earn\s+\$?\d+)\b/gi },
  travel: { name: 'Travel', aliases: ['travel', 'tourism', 'hotel', 'flights', 'flight', 'vacation'], re: /\b(?:flight|airline|airport|hotel|booking|itinerary|tourist|visa|passport|trip|vacation|destination|cruise|luggage)\b/gi },
  education: { name: 'Education', aliases: ['education', 'school', 'learning', 'academic', 'university'], re: /\b(?:students?|teachers?|school|university|college|course|curriculum|exam|degree|tuition|lecture|classroom|scholarship)\b/gi },
  food: { name: 'Food', aliases: ['food', 'cooking', 'recipe', 'recipes', 'restaurant', 'dining'], re: /\b(?:recipe|restaurant|chef|cook\w*|ingredients?|meal|menu|dish|flavou?r|cuisine|bake|dinner|lunch|breakfast)\b/gi }
};

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 /&-]/g, ' ').replace(/\s+/g, ' ').trim();

export function topicScores(text) {
  const out = {};
  for (const [k, t] of Object.entries(TOPICS)) {
    const hits = [...String(text).matchAll(new RegExp(t.re.source, 'gi'))].map(m => m[0].toLowerCase());
    if (hits.length) out[k] = { score: hits.length, terms: [...new Set(hits)].slice(0, 5) };
  }
  return out;
}

function labelTopics(label) {
  const l = norm(label);
  const found = [];
  for (const [k, t] of Object.entries(TOPICS)) {
    if (l === k || t.aliases.includes(l) || l.split(/[ /&-]+/).some(w => w === k || t.aliases.includes(w))) found.push(k);
  }
  return found;
}

/** Classify against supplied labels. Returns {label, reason, terms, confident}. */
export function classifyAgainstLabels(text, labels) {
  const scores = topicScores(text);
  const tw = new Set(norm(text).split(/\W+/).filter(Boolean));
  const ranked = labels.map(label => {
    let s = 0, terms = [];
    for (const k of labelTopics(label)) if (scores[k]) { s += scores[k].score * 2; terms = terms.concat(scores[k].terms); }
    const lw = norm(label).split(/\W+/).filter(w => w.length > 2);
    s += lw.filter(w => tw.has(w)).length * 3;
    return { label, s, terms: [...new Set(terms)] };
  }).sort((a, b) => b.s - a.s);
  const best = ranked[0];
  return { label: best.label, score: best.s, terms: best.terms, confident: best.s > 0 && (ranked.length < 2 || best.s > ranked[1].s), ranked };
}

/** Free-form topic classification. */
export function classifyFreeform(text) {
  const scores = topicScores(text);
  const ranked = Object.entries(scores).sort((a, b) => b[1].score - a[1].score);
  if (!ranked.length) return null;
  const [k, v] = ranked[0];
  return { key: k, label: TOPICS[k].name, terms: v.terms, runnerUp: ranked[1] ? TOPICS[ranked[1][0]].name : null, score: v.score };
}
