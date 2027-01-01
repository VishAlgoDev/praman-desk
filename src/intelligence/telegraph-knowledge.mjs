/**
 * TELEGRAPH_KNOWLEDGE_GENERAL
 *
 * Devnode intent: questions about Telegraph, its products and ecosystem
 * (Alexandria, Explorer, Hackathon, WASM/miner registration, intents, the
 * Miner YAML Registry, current miners, apps built on Telegraph), protocol
 * fundamentals, and any question addressed to the assistant as "you" (the
 * assistant is Telegraph). Such questions must never fall through to a
 * generic web search ("Who are you?" is not the 1978 album).
 *
 * Static facts are taken from telegraphprotocol.com, the intent catalogue at
 * devnode.telegraphprotocol.com/engine/v1/intents and the public bounties
 * repository. Questions about current miners, counts and rankings are
 * answered live from the Devnode API.
 */

const SITE = 'https://telegraphprotocol.com';
const DEVNODE = 'https://devnode.telegraphprotocol.com';
const SRC = {
  site: SITE,
  guide: 'https://guide.telegraphprotocol.com',
  registry: 'https://integrate.telegraphprotocol.com',
  anjoman: 'https://anjoman.ai',
  intents: `${DEVNODE}/engine/v1/intents`,
  miners: `${DEVNODE}/api/miners`,
  bounties: 'https://github.com/telegraphprotocol/bounties'
};

const TOPICS = [
  {
    id: 'assistant',
    re: /\b(?:who\s+are\s+you|what\s+(?:are|can)\s+you|how\s+(?:can|do)\s+i\s+use\s+you|what\s+do\s+you\s+do|are\s+you\s+(?:an?\s+)?(?:ai|bot|human)|your\s+(?:name|purpose|capabilit)|tell\s+me\s+about\s+yourself|help\s+me|what\s+should\s+i\s+ask)\b/i,
    answer: 'I am Telegraph: a network that routes each question to the best-performing specialist intelligence for it. Your request is classified into an Intent (for example weather, sanctions screening, invoice reconciliation, on-chain lookups), answered by the top-ranked provider for that Intent, and checked by independent validators, with a receipt for the answer. You can ask me factual, data and verification questions across 130+ Intents, and you can use me through Anjoman (anjoman.ai), the interface on top of the Telegraph network, or programmatically through the node API.',
    sources: [SRC.site, SRC.anjoman, SRC.intents]
  },
  {
    id: 'overview',
    re: /\b(?:what\s+is\s+telegraph|telegraph\s+protocol|how\s+(?:does\s+)?(?:telegraph|it|the\s+(?:network|protocol|system))\s+works?|explain\s+telegraph|thesis|whitepaper|architecture|overview)\b/i,
    answer: 'Telegraph is a marketplace where competing intelligence (models, APIs, datasets, algorithms, search systems and tools) is continuously evaluated and ranked per Intent, and paid demand flows to the top-ranked supply. Four roles run it: providers (miners) compete for paid requests, evaluators define and compete over how performance is measured, validators verify execution and finalize rankings, and consumers (humans, apps, agents, machines) create paid demand. There is no universal leaderboard: a provider can rank first for one Intent and lower for another, and nobody can pay for placement.',
    sources: [SRC.site]
  },
  {
    id: 'intents',
    re: /\bintents?\b|\brout(?:e|es|ing|ed)\b|\bclassif/i,
    answer: 'An Intent is the unit of work Telegraph ranks supply for, such as WEATHER_CHECK_TEMPERATURE, SANCTIONS_SCREENING_MATCH_GENERAL or CVE_LOOKUP_CVSS. Each request is resolved to one Intent, served by the top-ranked provider for that Intent and verified by validators. Intents are either deterministic (one correct answer, graded against truth sources) or judgment (graded by an evaluator standard). The live catalogue with descriptions and miner counts is at devnode.telegraphprotocol.com/engine/v1/intents.',
    sources: [SRC.intents, SRC.site]
  },
  {
    id: 'register',
    re: /\b(?:register|registration|onboard|become|join|list|publish|integrate)\b[^?]*\b(?:miner|provider|supplier|model|api|endpoint)\b|\bminer\.ya?ml\b|\byaml\s+registry\b|\bintegrate\.telegraph/i,
    answer: 'To register a miner: (1) expose your model, API or dataset as HTTP endpoints; (2) describe them in a miner.yaml (base_url, endpoints, parameters, and the Intents each endpoint serves) and validate it in the Miner YAML Registry at integrate.telegraphprotocol.com; (3) register on-chain with a pinned (commit-hash) YAML URL and its hash, a fee address and a minimum price, bonding per supported Intent; (4) the node samples graded questions for each Intent and approves or rejects it, and only approved Intents become routable. You then earn from fulfilled paid requests, ranked against other miners on the same Intent.',
    sources: [SRC.registry, SRC.guide, `${DEVNODE}/api/miners/{registration_id}`]
  },
  {
    id: 'earning',
    re: /\b(?:earn|earning|reward|rewards|paid|payout|revenue|income|make\s+money|fees?|pricing|price\s+per)\b/i,
    answer: 'Miners earn from fulfilled paid consumer demand, not from protocol emissions. Requests are priced in USDC; miner settlement value is converted into MACHINA, and the economics also reward validators and evaluators. Because paid demand follows the per-Intent ranking, better measured performance earns more routed requests.',
    sources: [SRC.site, SRC.guide]
  },
  {
    id: 'machina',
    re: /\b(?:machina|token(?:omics)?|economic\s+unit|stake|staking)\b/i,
    answer: 'MACHINA is the economic unit of graded intelligence on Telegraph. Paid intelligence is priced in USDC, and miner settlement value is converted into MACHINA, which links intelligence consumption to MACHINA demand. MACHINA settlement also rewards validators and evaluators.',
    sources: [SRC.site]
  },
  {
    id: 'evaluators',
    re: /\b(?:evaluators?|evaluation|grading|graded|grade|scoring|canonical\s+evaluator|challenger|wasm|adapter|evalpool)\b/i,
    answer: 'Evaluators set the grading standard for an Intent: they measure provider performance so heterogeneous supply becomes comparable. The standard itself competes: a challenger evaluator that measures performance better can replace the canonical evaluator. Evaluator modules can be WASM adapters registered on-chain, and contributors can supply truth sources and question sets per Intent through Anjoman.',
    sources: [SRC.site, SRC.bounties]
  },
  {
    id: 'validators',
    re: /\b(?:validators?|nodes?\s+secured|finali[sz]|consensus|verify\s+protocol)\b/i,
    answer: 'Validators independently verify protocol execution and finalize the resulting rankings, so no single company runs the scoring. telegraphprotocol.com reports the share of validator nodes secured and the planned mainnet date (January 2027).',
    sources: [SRC.site]
  },
  {
    id: 'anjoman',
    re: /\banjoman\b/i,
    answer: 'Anjoman (anjoman.ai) is how humans and machines query the Telegraph network: you state the outcome you want, Anjoman works out what the job needs, routes it through Telegraph Intents, checks the work and returns the finished result. It is also where hackathon participants submit work and contribute evaluation material.',
    sources: [SRC.anjoman, SRC.site]
  },
  {
    id: 'alexandria',
    re: /\balexandria\b/i,
    answer: 'Alexandria is Telegraph\'s flagship intelligence layer: the product surface that delivers ranked, verified answers from the network.',
    sources: [SRC.intents, SRC.site]
  },
  {
    id: 'explorer',
    re: /\bexplorer\b|\bleaderboard\b|\blive\s+feed\b|\bsignal\s+search\b/i,
    answer: 'The Telegraph Explorer is the public view of network state: the per-Intent leaderboard of ranked providers, the live feed of requests and receipts, and signal search for looking up individual answers.',
    sources: [SRC.intents, SRC.site]
  },
  {
    id: 'hackathon',
    re: /\bhackathon\b|\bseason\s*(?:ii|2)\b|\bmissions?\b|\bbount(?:y|ies)\b|\btracks?\b|\bh2\b/i,
    answer: 'The Telegraph Hackathon Season II runs on the Sepolia testnet. Part 2 is the open round, and the submission freeze is 2027-01-01 23:59 UTC. Part 2 has four tracks and a $3,000 prize pool: Miners (6 prizes of $250), Evaluator Adapters (3 prizes of $250), EvalPool Material (3 prizes of $200) and Smart Contract Security (1 prize of $150). Work is organised around partner missions and Intent bounties in the public telegraphprotocol/bounties repository, and submissions go through Anjoman.',
    sources: [SRC.bounties, SRC.anjoman]
  },
  {
    id: 'apps',
    re: /\b(?:truthwire|trustfilter|scholarguard|reviewradar|apps?\s+(?:built|on)|applications?)\b/i,
    answer: 'Applications built on Telegraph consume ranked Intents through the network. Examples named in the Telegraph knowledge scope are TruthWire, TrustFilter, ScholarGuard and ReviewRadar; telegraphprotocol.com reports 150+ apps. Each app sends its requests as Intents and receives the top-ranked, validator-verified answer with a receipt.',
    sources: [SRC.intents, SRC.site]
  },
  {
    id: 'contracts',
    re: /\b(?:diamond|contract|address|usdc|sepolia|testnet|evaluator\s*registry|chain)\b/i,
    answer: 'The Season II testnet runs on Ethereum Sepolia. The protocol entry point is the EIP-2535 Diamond at 0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b, payments use test-USDC 0xcc194e1a843B658526D0D5C431f670028582Ae17, and evaluator modules register through the EvaluatorRegistry 0x041d2e5642F861c3967cA063d9Cb1a050bB36B20.',
    sources: ['https://sepolia.etherscan.io/address/0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b']
  },
  {
    id: 'mainnet',
    re: /\bmainnet\b|\blaunch\b|\broadmap\b|\bwhen\b[^?]*\blive\b/i,
    answer: 'Telegraph currently runs as a public testnet on Ethereum Sepolia; telegraphprotocol.com lists mainnet for January 2027.',
    sources: [SRC.site]
  }
];

const LIVE_RE = /\b(?:how\s+many|number\s+of|count|current(?:ly)?|top|best|rank(?:ed|ing)?|which|list|who\s+(?:serves|runs)|leading)\b[^?]*\b(?:miners?|providers?|intents?)\b|\bminers?\s+(?:for|serving|on)\b/i;

async function getJson(url, ms = 6000) {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

async function liveAnswer(question) {
  const intentsDoc = await getJson(SRC.intents);
  const intents = Array.isArray(intentsDoc?.intents) ? intentsDoc.intents : [];
  const upper = question.toUpperCase();
  const STOP = new Set(['MINER', 'MINERS', 'PROVIDER', 'PROVIDERS', 'WHICH', 'CURRENT', 'CURRENTLY', 'TELEGRAPH', 'SERVE', 'SERVES', 'SERVING', 'BEST', 'RANKED', 'RANKING', 'LIST', 'MANY', 'NUMBER', 'COUNT', 'INTENT', 'INTENTS', 'GENERAL', 'WHAT', 'WHO', 'THE', 'FOR', 'ARE', 'HOW', 'TOP', 'LEADING', 'RUNS', 'NETWORK', 'RIGHT', 'NOW']);
  const words = upper.replace(/[^A-Z0-9_ ]/g, ' ').split(/\s+/).filter(w => w.length > 3 && !STOP.has(w));
  const overlap = (id) => words.filter(w => id.split('_').some(part => part.startsWith(w.slice(0, 5)))).length;
  const named = intents.find(i => upper.includes(i.intent_id))
    || [...intents].map(i => ({ i, n: overlap(i.intent_id) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n || (b.i.miner_count || 0) - (a.i.miner_count || 0))[0]?.i
    || null;
  if (/\bintents?\b/i.test(question) && !named && /\bhow\s+many|number\s+of|count\b/i.test(question)) {
    if (!intents.length) return null;
    const det = intents.filter(i => i.class === 'deterministic').length;
    return { answer: `The live catalogue lists ${intents.length} canonical Intents (${det} deterministic, ${intents.length - det} judgment).`, sources: [SRC.intents] };
  }
  const miners = await getJson(`${SRC.miners}?limit=10000`, 9000);
  if (!Array.isArray(miners)) return null;
  if (named) {
    const rows = [];
    for (const m of miners) for (const s of m.scores || []) if (s.intent_id === named.intent_id) rows.push({ slug: m.slug, id: m.id, rank: s.rank, score: s.score, epoch: s.epoch_id });
    rows.sort((a, b) => a.rank - b.rank);
    const top = rows.slice(0, 5).map(r => `#${r.rank} ${r.slug} (id ${r.id}, score ${Number(r.score).toFixed(2)})`).join('; ');
    return {
      answer: `${named.intent_id} has ${named.miner_count ?? rows.length} registered miners. ${rows.length ? `Current ranking (epoch ${rows[0].epoch}): ${top}.` : 'No scored ranking is published for it yet.'}`,
      sources: [SRC.intents, SRC.miners]
    };
  }
  const active = miners.filter(m => m.activation_status === 'active');
  const busiest = [...miners].sort((a, b) => Number(b.total_requests_served || 0) - Number(a.total_requests_served || 0)).slice(0, 5);
  return {
    answer: `The Devnode registry currently lists ${miners.length.toLocaleString('en-US')} miner registrations (${active.length.toLocaleString('en-US')} active, ${miners.filter(m => m.scored).length.toLocaleString('en-US')} scored in recent epochs). Most requests served: ${busiest.map(m => `${m.slug} (${Number(m.total_requests_served || 0).toLocaleString('en-US')})`).join(', ')}.`,
    sources: [SRC.miners]
  };
}

export async function answerTelegraphKnowledge(params = {}) {
  const question = String(params.question || params.query || params.prompt || params.text || '').replace(/\s+/g, ' ').trim();
  const asOf = new Date().toISOString();
  if (!question) {
    return { ok: false, intent: 'TELEGRAPH_KNOWLEDGE_GENERAL', answer: 'No question provided.', summary: 'No question provided.', sources: [], confidence: 0, as_of: asOf };
  }

  const parts = [];
  const sources = new Set();
  let live = null;
  const isStaticProtocolQ = /\b(?:fees?|cost|bond(?:ing)?|mainnet|training\s+kit|configuration\s+override|wasm\s+miner\s+registration|register|registration|become|join|onboard|earn|how\s+do\s+i|how\s+can\s+i)\b/i.test(question);
  if (LIVE_RE.test(question) && !isStaticProtocolQ) {
    live = await liveAnswer(question);
    if (live) { parts.push(live.answer); live.sources.forEach(s => sources.add(s)); }
  }
  // Up to two static topics, most specific first (order in TOPICS is general -> specific; score by match position).
  const hits = TOPICS.filter(t => t.re.test(question));
  const specificity = ['assistant', 'alexandria', 'explorer', 'anjoman', 'apps', 'register', 'hackathon', 'machina', 'earning', 'evaluators', 'validators', 'contracts', 'mainnet', 'intents', 'overview'];
  hits.sort((a, b) => specificity.indexOf(a.id) - specificity.indexOf(b.id));
  const chosen = hits.slice(0, live ? 1 : 2);
  if (!chosen.length && !live) chosen.push(TOPICS.find(t => t.id === 'overview'));
  for (const t of chosen) { parts.push(t.answer); t.sources.forEach(s => sources.add(s)); }
  const answer = parts.join(' ');
  return {
    ok: true,
    intent: 'TELEGRAPH_KNOWLEDGE_GENERAL',
    question,
    knowledge_topic: 'telegraph',
    topics: chosen.map(t => t.id).concat(live ? ['live_registry'] : []),
    answer,
    summary: answer,
    brief: (() => { const first = answer.split(/(?<=\.)\s/)[0]; return first.length > 80 ? `${first.slice(0, 77)}...` : first; })(),
    sources: [...sources],
    confidence: live ? 0.95 : chosen.length ? 0.9 : 0.6,
    as_of: asOf
  };
}
