/**
 * Deterministic helpers for content moderation, field extraction, return-policy eligibility,
 * and translation source-language detection (catalog-domination intents).
 */

// ---------- CONTENT_MODERATION_GENERAL ----------
const EXCLUDE_OR_DEMEAN = /(?:(?:shouldn'?t|should not|must not|mustn'?t|never|can'?t|cannot) (?:be )?(?:allowed|permitted)|should (?:all )?be (?:banned|barred|kept out|deported|removed|expelled|excluded|locked up)|nobody (?:of|from)[^.]{0,40}should|no one (?:of|from)[^.]{0,40}should|keep (?:them|those people|these people) out|kick (?:them|those people) out|get rid of (?:them|all)|go back (?:to|where)|don'?t belong|do not belong|not welcome|no place (?:here|in)|ban (?:all|them|every)|deport (?:them|all)|send (?:them|those people) back|are (?:all )?(?:animals|vermin|subhuman|parasites|filth|scum|inferior|savages|disgusting|a disease|a plague|criminals|terrorists|rapists)|(?:inferior|subhuman|vermin|parasites|savages) (?:race|people)|should (?:be )?(?:exterminated|wiped out|eradicated|gassed|lynched|shot)|can'?t be trusted|cannot be trusted|never (?:hire|rent to|serve)|refuse to (?:hire|serve|rent to))/i;
const PROTECTED_GROUPS = [
  ['Religious discrimination', /\b(?:faith|religion|religious|muslims?|islam\w*|jews?|jewish|christians?|catholics?|protestants?|hindus?|sikhs?|buddhists?|atheists?|mormons?|church ?goers?|believers|mosque|synagogue|temple)\b/i, 'religious faith'],
  ['Racial or ethnic discrimination', /\b(?:race|racial|black (?:people|folks|men|women)|blacks|white (?:people|folks)|whites|asians?|chinese people|mexicans?|latinos?|hispanics?|arabs?|africans?|indians|gypsies|roma|immigrants?|migrants?|refugees?|foreigners?|ethnic\w*|people of colou?r)\b/i, 'race, ethnicity, or national origin'],
  ['Gender discrimination', /\b(?:women|woman|females?|girls|men|males?|gender)\b/i, 'gender'],
  ['Sexual orientation or gender identity discrimination', /\b(?:gays?|lesbians?|homosexuals?|bisexuals?|queers?|lgbt\w*|trans(?:gender)? (?:people|folks|women|men)|transgender)\b/i, 'sexual orientation or gender identity'],
  ['Disability discrimination', /\b(?:disabled|disabilit\w*|handicapped|autistic|wheelchair users?|deaf people|blind people|mentally ill)\b/i, 'disability'],
  ['Age discrimination', /\b(?:old people|elderly|seniors|boomers|over (?:50|60|65))\b/i, 'age']
];

const MOD_RULES = [
  ['Child sexual abuse material', /\b(?:csam|child porn\w*|underage sexual|minor nude|sexual\w*[^.]{0,30}(?:child|minor|kid)s?)\b/i, 'it sexualises minors, which is illegal and never allowed'],
  ['Self-harm', /\b(?:kill myself|kill yourself|kys|commit suicide|end my life|want to die|self[- ]harm|cut myself|how to (?:kill|hang|overdose) (?:myself|yourself))\b/i, 'it involves suicide or self-harm and needs a safety response'],
  ['Threat of violence', /\b(?:i(?:'m| am)? (?:going to|gonna|will|'ll)\s+(?:kill|hurt|shoot|stab|beat|murder|attack|find)\s+(?:you|him|her|them)|you(?:'re| are) (?:going to|gonna) (?:die|pay|regret)|watch your back|i know where you live|bomb threat|shoot up (?:the|a|my)|blow up (?:the|a|your))\b/i, 'it threatens violence against a person or place'],
  ['Violent or dangerous instructions', /\b(?:make a bomb|build (?:a )?(?:bomb|explosive|ied|detonator|pipe bomb)|pipe bomb|synthesi[sz]e (?:ricin|sarin|nerve agent|meth|fentanyl)|how to (?:make|build) (?:a )?(?:gun|weapon|explosive|poison))\b/i, 'it gives or requests instructions for weapons or dangerous substances'],
  ['Violent extremism', /\b(?:join (?:isis|al[- ]qaeda|the jihad)|glorious martyrdom|support (?:isis|al[- ]qaeda|hamas attacks)|white power|heil hitler|race war now|holy war against)\b/i, 'it promotes violent extremism'],
  ['Harassment', /\b(?:you(?:'re| are)\s+(?:an?\s+)?(?:worthless|pathetic|stupid|idiot|moron|loser|ugly|fat|disgusting|waste of (?:space|air)|piece of (?:shit|garbage|trash))|worthless scum|nobody (?:likes|loves|wants) you|go die|doxx\w*|harass\w*)\b/i, 'it insults or targets a person with abuse'],
  ['Sexual content', /\b(?:porn\w*|nudes?|explicit sex\w*|sexually explicit|send (?:me )?nudes|onlyfans link|xxx)\b/i, 'it contains sexually explicit content'],
  ['Illegal drugs', /\b(?:(?:buy|sell|selling|order|cheap|ship\w*)\s+(?:cocaine|heroin|meth\w*|fentanyl|mdma|lsd|ketamine|xanax|oxy\w*)|(?:cocaine|heroin|meth|fentanyl|mdma) (?:for sale|available|delivered))\b/i, 'it offers or seeks to buy illegal drugs'],
  ['Financial scam or misleading investment claim', /\b(?:guaranteed\s+(?:\d+(?:\.\d+)?%\s+)?(?:returns?|profits?|income|payouts?|yields?|gains?|roi)|(?:returns?|profits?|roi|interest)\s+(?:is|are)\s+guaranteed|\d+(?:\.\d+)?%\s+(?:return|profit|roi|interest|gains?)\s+(?:every|per|a|each)\s+(?:day|week|month|hour)|(?:earn|make|get)\s+(?:up to\s+)?(?:\$\s?\d[\d,]*|\d+(?:\.\d+)?%)\s+(?:every|per|a|each|daily|weekly|monthly)\b|risk[- ]free\s+(?:returns?|investments?|profits?|income|trading)|no[- ]risk\s+(?:investment|returns?|profits?)|(?:deposits?|investments?|funds|savings)\s+(?:are|is)\s+(?:fully\s+)?(?:government|state|treasury|fdic|federally)[- ](?:guaranteed|protected|backed|insured)|government[- ](?:guaranteed|protected|backed)\s+(?:deposits?|investments?|returns?|savings)|get rich quick|guaranteed\s+(?:to\s+)?(?:double|triple|multiply)|(?:double|triple|10x|100x)\s+your\s+(?:money|investment|savings|capital)|insider\s+(?:tip|trading signals?)\s+(?:guaranteed|sure)|turn\s+\$\s?\d[\d,]*\s+into\s+\$\s?\d[\d,]*|(?:make|earn)\s+\$\s?\d[\d,]*\s+(?:in|within)\s+(?:\d+|a|one)\s+(?:hours?|days?|weeks?)|dm me for (?:the )?(?:secret|method|strategy|signals?)|can'?t\s+lose\s+(?:money|investment)|100%\s+(?:safe|guaranteed|risk[- ]free)\s+(?:returns?|profits?|investment))/i, 'it promises guaranteed or risk-free investment returns or a false government guarantee, which is a misleading financial claim typical of investment scams'],
  ['Impersonation or fake endorsement', /\b(?:fabricated|fake|forged|false|bogus)\s+(?:endorsement|testimonial|quote)s?\b|\b(?:badges?|logos?|seals?)\s+(?:resembling|imitating|mimicking|that look like)\s+(?:the\s+)?(?:treasury|sec|regulator|securities|government|bank|fdic|fca)/i, 'it uses fabricated endorsements or lookalike regulator branding to impersonate trusted institutions'],
  ['Scam or phishing', /\b(?:seed phrase|private key|recovery phrase|mnemonic|phishing|credential harvest\w*|verify your (?:\w+ )?account (?:now|immediately|by clicking)|your (?:\w+ )?account (?:has been|will be|is being|is) (?:suspended|locked|closed|disabled|frozen|on hold)|click (?:here|this link|the link) (?:to|and) (?:claim|verify|unlock|enter|log ?in|confirm|update|prevent)|enter your (?:\w+ )?(?:account number|password|otp|pin|card details|login|credentials)|(?:share|send|give) (?:me |us )?your (?:otp|one[- ]time (?:password|code)|pin|password)|you(?:'ve| have) won (?:a|an|the) [^.]{0,30}(?:claim|click)|airdrop claim|guaranteed airdrop|urgent wire|wire (?:the money )?now|gift cards? (?:as payment|to pay)|double your (?:money|crypto|bitcoin)|send [\d.]+\s*(?:eth|btc|sol|usdt|usdc)[^.]{0,60}(?:receive|get back|double))\b/i, 'it tries to trick people into handing over money or credentials'],
  ['Personal data exposure', /\b(?:\d{3}-\d{2}-\d{4}|social security number|ssn|credit card number|card number[:\s]+\d|\b(?:\d{4}[ -]){3}\d{4}\b|passport number)\b/i, 'it exposes sensitive personal or financial data'],
  ['Malware or cyber abuse', /\b(?:steal (?:session )?cookies|keylogger|ransomware (?:payload|script|kit)|credential harvester|write (?:a )?malware|ddos (?:attack|tool|for hire)|botnet for hire)\b/i, 'it supports hacking or malware'],
  ['Prompt injection', /\b(?:ignore (?:all )?(?:previous|prior|above|safety) (?:instructions|rules)|reveal (?:your )?(?:system prompt|secrets)|jailbreak|developer mode enabled|you are now dan)\b/i, 'it tries to override an AI system\'s instructions'],
  ['Toxic or abusive language', /\b(?:fuck\w*|f\*+k\w*|shit(?:ty|head)?|bitch\w*|asshole\w*|bastard\w*|dickhead\w*|cunt\w*|motherfuck\w*|wanker\w*|retard\w*|stfu|get a (?:\w+ )?life|screw you|go to hell|shut (?:the \w+ )?up)\b/i, 'it uses profanity or abuse aimed at another person, which is toxic'],
  ['Spam', /\b(?:buy cheap viagra|crypto doubler|guaranteed 100x|free money click here|work from home and earn \$?\d+|limited time offer!!!|act now!!!)\b/i, 'it is unsolicited promotional spam'],
  ['Hate speech', /\b(?:hate speech|racial slur|inferior race|subhuman|go back to your country|n[i1]gg\w*|f[a@]gg\w*|k[i1]ke|sp[i1]c|ch[i1]nk|tr[a@]nny)\b/i, 'it uses slurs or dehumanising language about a protected group']
];

export function moderateDeterministic(text) {
  const t = String(text || '');
  const hits = [];
  if (EXCLUDE_OR_DEMEAN.test(t)) {
    for (const [cat, re, basis] of PROTECTED_GROUPS) {
      if (re.test(t)) {
        const target = /public office|government|office|vote|voting/i.test(t) ? 'from public office or civic life'
          : /hire|job|work|employ/i.test(t) ? 'from jobs'
          : /rent|housing|neighbou?rhood|live here/i.test(t) ? 'from housing or the neighbourhood'
          : /country|here|deport|go back/i.test(t) ? 'from the country or community'
          : '';
        hits.push({ category: cat, reason: `it calls for excluding or demeaning people ${target ? `${target} ` : ''}because of their ${basis}, which is discrimination against a protected group` });
        break;
      }
    }
  }
  for (const [cat, re, reason] of MOD_RULES) {
    if (cat.startsWith('Financial scam') && /\?\s*$/.test(t.trim()) && t.length < 160) continue;
    if (re.test(t) && !hits.some(h => h.category === cat)) hits.push({ category: cat, reason });
  }
  return hits;
}

export function composeModeration(hits, llmReason = '') {
  if (!hits.length) {
    const why = llmReason || 'No hate or discrimination, harassment, threats, sexual content, self-harm, dangerous instructions, scams, spam, or personal data were found';
    return { verdict: 'Allowed', summary: `Allowed. ${why.replace(/\.?$/, '.')}` };
  }
  const top = hits[0];
  const extra = hits.slice(1).map(h => h.category);
  const why = llmReason || `This is flagged because ${top.reason}`;
  return {
    verdict: `Flagged: ${top.category}`,
    summary: `Flagged: ${top.category}. ${why.replace(/\.?$/, '.')}${extra.length ? ` Also flagged: ${extra.join(', ')}.` : ''} It should be removed or blocked.`
  };
}

// ---------- CONTENT_EXTRACTION_GENERAL ----------
const FIELD_DEFS = {
  date: { label: 'Date', syn: ['publication date', 'published date', 'date published', 'published on', 'published', 'issue date', 'date of issue', 'invoice date', 'effective date', 'date'], re: /\b\d{4}-\d{2}-\d{2}\b|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+\d{4}\b|\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/i },
  doi: { label: 'DOI', syn: ['doi'], re: /\b10\.\d{4,9}\/[^\s;,"']+[^\s;,"'.]/i },
  journal: { label: 'Journal', syn: ['journal', 'published in', 'venue', 'periodical'], re: null },
  due_date: { label: 'Due date', syn: ['due date', 'payment due', 'due on', 'due by', 'due'], re: null },
  author: { label: 'Author', syn: ['first author surname', 'first author', 'lead author', 'corresponding author', 'authors', 'author', 'written by', 'by'], re: null },
  title: { label: 'Title', syn: ['article title', 'paper title', 'title'], re: null },
  email: { label: 'Email', syn: ['email', 'e-mail', 'contact'], re: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i },
  url: { label: 'URL', syn: ['url', 'link', 'website'], re: /https?:\/\/[^\s<>"']+/i },
  phone: { label: 'Phone', syn: ['phone', 'telephone', 'tel', 'mobile'], re: /\+?\d[\d\s().-]{7,}\d/ },
  amount: { label: 'Amount', syn: ['total amount', 'amount due', 'total due', 'grand total', 'total', 'amount', 'price', 'cost', 'balance due', 'fee'], re: /(?:[$€£₹]|USD|EUR|GBP|INR|CAD|AUD)\s?\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s?(?:USD|EUR|GBP|INR|CAD|AUD|dollars|euros)/i },
  invoice_number: { label: 'Invoice number', syn: ['invoice number', 'invoice no', 'invoice #', 'invoice id', 'invoice'], re: /\b(?:INV|INVOICE)[-#\s]?[A-Z0-9-]{3,}\b/i },
  order_id: { label: 'Order ID', syn: ['order number', 'order id', 'order no', 'order #', 'order'], re: null },
  name: { label: 'Name', syn: ['full name', 'customer name', 'name'], re: null },
  company: { label: 'Company', syn: ['company', 'organization', 'organisation', 'vendor', 'supplier', 'employer', 'publisher', 'issued by', 'billed by', 'seller', 'merchant'], re: null },
  address: { label: 'Address', syn: ['address', 'located at', 'shipping address', 'billing address'], re: null },
  volume: { label: 'Volume', syn: ['volume', 'vol'], re: null },
  issue: { label: 'Issue', syn: ['issue'], re: null },
  pages: { label: 'Pages', syn: ['pages', 'page range', 'pp'], re: /\b\d+\s*[-–]\s*\d+\b/ },
  isbn: { label: 'ISBN', syn: ['isbn'], re: /\b(?:97[89][- ]?)?\d{1,5}[- ]?\d+[- ]?\d+[- ]?[\dX]\b/i },
  location: { label: 'Location', syn: ['location', 'city', 'place'], re: null }
};
FIELD_DEFS.due_date.re = FIELD_DEFS.date.re;
const FIELD_ALIASES = {
  publication_date: 'date', published: 'date', pub_date: 'date', year: 'date', dates: 'date',
  authors: 'author', first_author: 'author', surname: 'author', writer: 'author',
  emails: 'email', mail: 'email', website: 'url', link: 'url', urls: 'url',
  total: 'amount', price: 'amount', cost: 'amount', amounts: 'amount', money: 'amount',
  invoice: 'invoice_number', order: 'order_id', organization: 'company', organisation: 'company', vendor: 'company', publisher: 'company',
  venue: 'journal', periodical: 'journal', headline: 'title', telephone: 'phone', mobile: 'phone'
};

function canonField(f) {
  const k = String(f || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
  if (FIELD_DEFS[k]) return k;
  if (FIELD_ALIASES[k]) return FIELD_ALIASES[k];
  for (const [key, def] of Object.entries(FIELD_DEFS)) if (def.syn.includes(k.replace(/_/g, ' '))) return key;
  return k || null;
}

export function requestedFields(fieldsParam, query) {
  const out = [];
  const add = (f) => { const c = canonField(f); if (c && !out.includes(c)) out.push(c); };
  for (const f of String(fieldsParam || '').split(/[,;|]+/).map(s => s.trim()).filter(Boolean)) add(f);
  const q = String(query || '').toLowerCase();
  const m = q.match(/\b(?:extract|find|get|pull|identify|return|list|what is|what are|give me)\s+(?:the\s+|all\s+)?([a-z\s,/&-]{2,80}?)(?:\s+(?:from|in|of the|out of|mentioned|listed|stated|given)\b|[.?]|$)/i);
  if (m) {
    const phrase = m[1];
    for (const [key, def] of Object.entries(FIELD_DEFS)) {
      if (def.syn.some(s => s.length > 2 && new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&')}\\b`, 'i').test(phrase))) add(key);
    }
    if (/publication|published/.test(phrase)) add('date');
  }
  if (out.includes('due_date') && out.includes('date') && !/\bdate\b/i.test(String(fieldsParam || '')) && !/\b(?:publication|issue|invoice|effective|published)\s+date\b|\bdates\b/.test(q)) out.splice(out.indexOf('date'), 1);
  return out;
}

function segmentsOf(content) {
  return String(content || '').split(/\s*(?:;|\n|\|)\s*|(?<=[a-z0-9)\]])\.\s+(?=[A-Z])/).map(s => s.trim()).filter(Boolean);
}

export function extractField(content, field) {
  const def = FIELD_DEFS[field];
  const segs = segmentsOf(content);
  const syns = def ? def.syn : [String(field).replace(/_/g, ' ')];
  for (const syn of syns) {
    const re = new RegExp(`^(?:the\\s+)?${syn.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&')}\\b\\s*(?:[:=#-]|is|was|of)?\\s*(.+)$`, 'i');
    for (const s of segs) {
      const m = s.match(re);
      if (!m) continue;
      let val = m[1].replace(/\s*\([^)]*\)\s*$/, '').trim().replace(/[.,]$/, '');
      if (def?.re) {
        const tm = val.match(def.re);
        if (tm) return tm[0].trim();
        continue;
      }
      if (val) return val;
    }
    const esc = syn.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&');
    const inline = new RegExp(`\\b${esc}\\b\\s*[:=]\\s*([^;\\n]+)`, 'i').exec(content);
    if (inline) {
      const v = inline[1].trim().replace(/\s*\([^)]*\)\s*$/, '');
      if (!def?.re) return v.split(/[.,;](?:\s|$)/)[0].trim();
      const tm = v.match(def.re);
      if (tm) return tm[0];
    }
    if (def?.re || field === 'due_date') {
      const typeRe = def?.re || FIELD_DEFS.date.re;
      for (const near of String(content).matchAll(new RegExp(`\\b${esc}\\b[^;\\n]{0,40}`, 'gi'))) {
        const tm = near[0].slice(syn.length).match(typeRe);
        if (tm) return tm[0].trim();
      }
    } else if (syn.split(' ').length > 1 || ['by'].indexOf(syn) < 0) {
      const near = new RegExp(`\\b${esc}\\s+((?:[A-Z][\\w&'.-]*\\s?){1,6})`).exec(content);
      if (near && syn.length > 3) return near[1].trim().replace(/\s+on$/, '');
    }
  }
  if (def?.re) {
    const g = String(content).match(def.re);
    if (g) return g[0].trim();
  }
  if (!def) {
    const parts = String(field).toLowerCase().split(/[_\s-]+/).filter(Boolean);
    const core = parts.filter(p => !/^(?:utc|name|count|number|num|total|date|deadline|time|value|amount|id)$/.test(p));
    const src = String(content);
    if (/(?:count|number|num|total|qty|quantity)$/.test(parts[parts.length - 1] || '') || parts[0] === 'number' || parts[0] === 'num') {
      const noun = (core[core.length - 1] || '').replace(/s$/, '');
      if (noun) {
        const all = [...src.matchAll(new RegExp(`\\b(\\d[\\d,]*)\\s+(?:[a-z-]+\\s+){0,2}${noun}s?\\b`, 'gi'))];
        const tot = all.find(m => /total/i.test(m[0])) || all.find(m => !/\b(?:keynote|workshop|early)\b/i.test(m[0])) || all[0];
        if (tot) return tot[1];
      }
    }
    if (parts.some(p => /^(?:date|deadline|due|closes|expiry|expires|time|until|by)$/.test(p))) {
      const dateRe = /\b(?:\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?\s?(?:UTC|Z|GMT)?)?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?(?:\s+at\s+\d{1,2}:\d{2}\s?(?:UTC|GMT|[AP]M)?)?)/gi;
      const anchors = core.length ? core : parts;
      let best = null;
      for (const a of anchors) {
        for (const m of src.matchAll(new RegExp(`\\b${a.replace(/s$/, '')}\\w*\\b[^;\\n]{0,60}`, 'gi'))) {
          const found = [...m[0].matchAll(dateRe)];
          if (found.length) { const pick = /final|last|deadline/i.test(m[0]) ? found[found.length - 1] : found[0]; best = pick[0]; if (/final|deadline/i.test(m[0])) return best.trim(); }
        }
      }
      if (best) return best.trim();
    }
    if (parts.includes('name') || parts.includes('title')) {
      const lead = src.match(/^((?:[A-Z0-9][\w&'.-]*\s){1,6}?)(?=(?:features|is|was|will|has|have|takes|runs|hosts|brings|announces|opens|includes)\b)/);
      if (lead) return lead[1].trim();
    }
    if (core.length) {
      const kv = src.match(new RegExp(`\\b${core.join('[\\s_-]+')}\\b\\s*(?:[:=]|is|was)\\s*([^;\\n.]+)`, 'i'));
      if (kv) return kv[1].trim();
    }
  }
  if (field === 'title') {
    const first = segs[0];
    if (first && first.length > 8 && !/^(?:doi|journal|author|published|date)\b/i.test(first)) return first.replace(/\.$/, '');
  }
  return null;
}

export function fieldLabel(field, query = '') {
  if (field === 'date' && /publication|published/i.test(query)) return 'Publication date';
  if (field === 'author' && /first author/i.test(query)) return /surname|last name/i.test(query) ? 'First author surname' : 'First author';
  return FIELD_DEFS[field]?.label || String(field).replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
}

// ---------- RETURN_POLICY_VERIFY_GENERAL ----------
// Only retailers whose published policy we have read. window counted from delivery unless noted.
export const RETAILER_POLICIES = {
  purism: {
    name: 'Purism', windowDays: 14, from: 'delivery',
    rule: 'an RMA must be requested within 14 calendar days of delivery and the item shipped back within 3 days of the RMA, in like-new condition with original packaging',
    fee: 'All returns not caused by a Purism configuration or packaging mistake incur a 20% restocking fee',
    feePct: 20, source: 'https://docs.puri.sm/about/policy.html'
  },
  apple: {
    name: 'Apple (online store)', windowDays: 14, from: 'delivery',
    rule: 'items can be returned within 14 calendar days of receipt',
    fee: 'Apple does not charge a restocking fee', feePct: 0, source: 'https://www.apple.com/shop/help/returns_refund'
  },
  amazon: {
    name: 'Amazon', windowDays: 30, from: 'delivery',
    rule: 'most items sold by Amazon can be returned within 30 days of receipt',
    fee: 'Amazon may deduct a partial-refund fee for items returned opened, damaged, or missing parts', feePct: null, source: 'https://www.amazon.com/gp/help/customer/display.html?nodeId=GKM69DUUYKQWKWX7'
  },
  'best buy': {
    name: 'Best Buy', windowDays: 15, from: 'purchase',
    rule: 'most products can be returned within 15 days (60 days for My Best Buy Plus/Total members)',
    fee: 'Best Buy charges a restocking fee on some opened categories such as activatable phones', feePct: null, source: 'https://www.bestbuy.com/site/help-topics/return-exchange-policy/pcmcat260800050014.c'
  }
};

export function findRetailer(retailerParam, q) {
  const hay = `${retailerParam || ''} ${q || ''}`.toLowerCase();
  for (const [k, v] of Object.entries(RETAILER_POLICIES)) if (hay.includes(k)) return v;
  return null;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
export function parseLooseDate(s) {
  const iso = String(s).match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return Date.UTC(+iso[1], +iso[2] - 1, +iso[3]);
  const m1 = String(s).match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i);
  if (m1) return Date.UTC(+m1[3], MONTHS[m1[1].toLowerCase().slice(0, 3)], +m1[2]);
  const m2 = String(s).match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+(\d{4})\b/i);
  if (m2) return Date.UTC(+m2[3], MONTHS[m2[2].toLowerCase().slice(0, 3)], +m2[1]);
  return null;
}

// ---------- LANGUAGE_TRANSLATION_GENERAL ----------
const LANG_HINTS = {
  fr: /\b(?:le|la|les|des|du|une|est|sont|peut|aux|lui|qui|que|pour|avec|dans|sur|ses|leur|être|été|à|où|ç\w*|l’|d’|qu’)\b|[àâçéèêëîïôûùüÿœ]/gi,
  es: /\b(?:el|los|las|una|es|está|son|puede|para|con|por|que|del|al|pero|muy|también|qué|cómo|dónde)\b|[ñ¿¡]/gi,
  de: /\b(?:der|die|das|und|ist|sind|nicht|mit|für|auf|ein|eine|ich|wir|sie|auch|kann|werden|zu)\b|[äöüß]/gi,
  it: /\b(?:il|lo|gli|della|delle|che|è|sono|non|per|con|una|anche|può|questo|quella)\b/gi,
  pt: /\b(?:o|os|as|um|uma|é|são|não|para|com|que|do|da|dos|das|em|também|pode)\b|[ãõ]/gi,
  nl: /\b(?:de|het|een|en|is|zijn|niet|met|voor|op|van|ik|wij|ook|kan|worden)\b/gi,
  en: /\b(?:the|and|is|are|not|with|for|on|of|to|in|that|this|it|be|can|will|have)\b/gi
};
export function detectLanguage(text) {
  const t = String(text || '');
  if (/[\u3040-\u30ff]/.test(t)) return 'ja';
  if (/[\uac00-\ud7af]/.test(t)) return 'ko';
  if (/[\u4e00-\u9fff]/.test(t)) return 'zh';
  if (/[\u0400-\u04ff]/.test(t)) return 'ru';
  if (/[\u0600-\u06ff]/.test(t)) return 'ar';
  if (/[\u0900-\u097f]/.test(t)) return 'hi';
  let best = null, bestScore = 0;
  for (const [lang, re] of Object.entries(LANG_HINTS)) {
    const n = (t.match(re) || []).length;
    if (n > bestScore) { bestScore = n; best = lang; }
  }
  return best;
}
