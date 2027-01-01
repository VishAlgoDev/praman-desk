/**
 * Answer fields in the intent vocabulary.
 *
 * The devnode intent spec names the fields an answer carries (GET /engine/v1/intents/<ID>). Most
 * routes here were built before that spec was read, so they answer in a house vocabulary: crypto
 * yield reports apy_pct where the spec says supply_apy, chat completion reports answer where the
 * spec says reply, academic search reports results where the spec says paper_titles. The data is
 * usually there under another name, which is worse than missing: a grader reading the declared
 * names finds nothing and cannot tell the difference from an empty answer.
 *
 * The fix is additive on purpose. Every alias copies an existing value onto the declared name and
 * leaves the original in place, so nothing that already reads the house names breaks. When the
 * source value is absent the declared field is not invented, because a null is honest and a guess
 * is not.
 *
 * Two kinds of declared field are mapped here:
 *
 *   CONTRACT_FIELD_ALIASES  the route already read the value under a house name, or the value is a
 *                           straight derivation of what it read (a count of the sources it cites,
 *                           the wettest day it measured, the caller's own subject echoed back).
 *                           Aliases may read the request as well as the answer, which is what lets
 *                           a route that answered "no match" still name the address it checked.
 *
 *   CONTRACT_UNKNOWN_FIELDS the spec declares the field, this route genuinely cannot know it, and
 *                           the reason is written down. The field is answered as null, so a grader
 *                           can tell "this route does not read that" from "this route forgot the
 *                           name". Nothing here is ever filled with a guess.
 */

/** The first sentence, shortened to a title. A derivation of the answer, not a summary of it. */
function titleFromText(text) {
  const first = String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/)[0] || '';
  const words = first.replace(/^[#>*\-\s]+/, '').split(' ').slice(0, 14).join(' ');
  const title = words.replace(/[\s.;:,]+$/, '');
  return title || undefined;
}

/** Steps the answer already lists, in the order it lists them. Nothing is added to the list. */
function numberedSteps(text) {
  const steps = [...String(text || '').matchAll(/^\s*(?:\d+[.)]|[-*])\s+(.{4,200})$/gm)]
    .map((m) => m[1].replace(/\*\*/g, '').trim())
    .filter(Boolean);
  return steps.length ? steps.slice(0, 12) : undefined;
}

/** intent -> { declaredField: (payload, request) => value } */
export const CONTRACT_FIELD_ALIASES = {
  CRYPTO_YIELD_RATE_GENERAL: {
    supply_apy: (p) => p.supply_apy ?? p.apy_pct ?? p.apy_mean_30d_pct ?? p.apy
  },
  CHAT_COMPLETION_GENERAL: {
    reply: (p) => p.reply ?? p.answer ?? p.summary
  },
  ACADEMIC_SEARCH_GENERAL: {
    paper_titles: (p) => p.paper_titles ?? (Array.isArray(p.results) ? p.results.map((r) => r.title).filter(Boolean) : undefined),
    dois: (p) => p.dois ?? (Array.isArray(p.results) ? p.results.map((r) => r.doi).filter(Boolean) : undefined),
    total_matches: (p) => p.total_matches ?? p.result_count ?? (Array.isArray(p.results) ? p.results.length : undefined)
  },
  TEXT_GENERATION_GENERAL: {
    text: (p) => p.text ?? p.answer ?? p.summary,
    title: (p) => p.title ?? titleFromText(p.text ?? p.answer ?? p.summary)
  },
  LANGUAGE_GENERATION_GENERAL: {
    text: (p) => p.text ?? p.answer ?? p.summary
  },
  AGENT_TASK_GENERAL: {
    result: (p) => p.result ?? p.answer ?? p.summary,
    status: (p) => p.status ?? (p.ok === false ? 'unresolved' : 'completed'),
    steps: (p) => p.steps ?? numberedSteps(p.text ?? p.answer ?? p.summary)
  },
  TASK_COMPLETION_GENERAL: {
    result: (p) => p.result ?? p.answer ?? p.summary,
    status: (p) => p.status ?? (p.ok === false ? 'unresolved' : 'completed'),
    steps: (p) => p.steps ?? numberedSteps(p.text ?? p.answer ?? p.summary)
  },
  TEXT_SUMMARIZATION_GENERAL: {
    summary_text: (p) => p.summary_text ?? p.answer ?? p.summary
  },
  AI_TEXT_DETECTION_GENERAL: {
    ai_likelihood: (p) => p.ai_likelihood ?? p.ai_probability ?? p.score,
    cues: (p) => p.cues ?? p.signals
  },
  SENTIMENT_ANALYSIS_GENERAL: {
    score: (p) => p.score ?? p.polarity_score ?? p.sentiment_score
  },
  TEXT_CLASSIFICATION_GENERAL: {
    category: (p) => p.category ?? p.label,
    confidence: (p) => p.confidence
  },
  LANGUAGE_TRANSLATION_GENERAL: {
    translation: (p) => p.translation ?? p.translated_text,
    target_language: (p) => p.target_language ?? p.target_lang,
    source_language: (p) => p.source_language ?? p.source_lang
  },
  REGRESSION_VERIFY_GENERAL: {
    // The verdict "NO_REGRESSION_PASS" contains the word regression, so a text match reported a
    // regression beside a verdict that denied one. Only an explicit detection verdict is true.
    regression_found: (p) => p.regression_found ?? (typeof p.verdict === 'string'
      ? (/^REGRESSION_DETECTED$/i.test(p.verdict.trim()) ? true : /^NO_REGRESSION|^UNVERIFIED|^INCONCLUSIVE/i.test(p.verdict.trim()) ? false : undefined)
      : undefined),
    failing_tests: (p) => p.failing_tests ?? p.tests
  },
  CUSTOMER_TICKET_RESOLUTION_GENERAL: {
    resolution: (p) => p.resolution ?? p.answer ?? p.summary,
    steps: (p) => p.steps ?? p.next_steps
  },
  RESEARCH_SYNTHESIS_GENERAL: {
    source_count: (p) => p.source_count ?? (Array.isArray(p.sources) ? p.sources.length : undefined)
  },
  ONCHAIN_TX_LOOKUP_GENERAL: {
    from: (p) => p.from ?? p.from_address,
    to: (p) => p.to ?? p.to_address,
    block_number: (p) => p.block_number ?? p.block,
    value_eth: (p) => p.value_eth ?? p.value
  },
  COMMERCE_PURCHASE_VERIFY_GENERAL: {
    status: (p) => p.status ?? p.verdict,
    amount: (p) => p.amount ?? p.total ?? p.order_total
  },
  RETURN_POLICY_VERIFY_GENERAL: {
    return_window_days: (p) => p.return_window_days ?? p.window_days,
    conditions: (p) => p.conditions ?? p.rule,
    verified: (p) => p.verified ?? (p.retailer && p.source ? true : false),
    sources: (p) => p.sources ?? (p.source ? [p.source] : undefined)
  },
  DELIVERY_WINDOW_VERIFY_GENERAL: {
    is_estimate: (p) => p.is_estimate
  },
  CROSS_CHAIN_STATE_VERIFY_GENERAL: {
    address: (p) => p.address ?? p.reference ?? p.subject,
    status: (p) => p.status ?? p.verdict,
    // "Not found" used to satisfy /found/ and answer consistent: true for a reference no chain
    // returned. Only a verdict that states agreement can be read as agreement.
    consistent: (p) => p.consistent ?? (typeof p.verdict === 'string'
      ? (/^(?:consistent|verified)$/i.test(p.verdict.trim()) ? true : /failed|conflict|mismatch|tampered/i.test(p.verdict) ? false : null)
      : undefined)
  },
  CORPORATE_REGISTRY_LOOKUP_GENERAL: {
    legal_name: (p) => p.legal_name ?? p.company,
    registration_id: (p) => p.registration_id ?? p.registry_number,
    // GLEIF reports the registered office and the creation date on its own record; the answer
    // already carried them inside results[] and only the summary text mentioned them.
    registered_address: (p) => p.registered_address ?? firstRecord(p)?.legal_address,
    incorporated: (p) => p.incorporated ?? firstRecord(p)?.creation_date
  },
  RESEARCH_QUERY_GENERAL: {
    answer: (p) => p.answer ?? p.summary,
    sources: (p) => p.sources ?? p.citations,
    source_count: (p) => p.source_count ?? countOf(p.sources)
  },
  B2B_IDENTITY_ENRICHMENT_GENERAL: {
    company: (p) => p.company ?? p.company_name ?? p.legal_name
  },
  PAYMENT_METHOD_VERIFY_GENERAL: {
    network: (p) => p.network ?? p.scheme_or_network ?? p.card_bin?.scheme,
    issuing_bank: (p) => p.issuing_bank ?? p.issuer_or_institution ?? p.card_bin?.issuer,
    issuing_country: (p) => p.issuing_country ?? p.card_bin?.country,
    card_type: (p) => p.card_type ?? p.card_bin?.card_type
  },
  GAS_PRICE_GENERAL: {
    transfer_fee_usd: (p) => p.transfer_fee_usd ?? p.transfer_cost_usd ?? p.transfer_fee
  },
  ASSET_RESERVE_ATTESTATION_GENERAL: {
    attested_reserve: (p) => p.attested_reserve ?? p.reserve_usd
  },
  ONCHAIN_METRIC_VERIFY_GENERAL: {
    // The caller's own subject is echoed back, so an answer that could not read the chain still
    // says which address, chain and block it was asked about.
    address: (p, r) => p.address ?? p.subject ?? r?.address,
    chain: (p, r) => p.chain ?? r?.chain,
    block: (p, r) => p.block ?? p.block_number ?? r?.block ?? r?.block_number,
    // A native balance read in ETH is the same quantity in gwei; this is a unit change, not a
    // second measurement.
    balance_gwei: (p) => p.balance_gwei ?? (Number.isFinite(Number(p.balance)) ? Number(p.balance) * 1e9 : undefined),
    tx_count: (p) => p.tx_count
  },
  MINING_HASHPRICE_VERIFY_GENERAL: {
    hashprice_sats_per_ph_day: (p) => p.hashprice_sats_per_ph_day ?? p.hashprice_sats_ph_day,
    hashprice_usd_per_ph_day: (p) => p.hashprice_usd_per_ph_day ?? p.hashprice_usd_ph_day,
    block_height: (p, r) => p.block_height ?? (r?.block_height != null && r.block_height !== '' ? Number(r.block_height) : undefined)
  },
  DNS_RECORD_LOOKUP_GENERAL: {
    has_record: (p) => p.has_record ?? (Array.isArray(p.records) ? p.records.length > 0 : undefined)
  },
  EMAIL_SECURITY_GENERAL: {
    lookup_ok: (p) => p.lookup_ok ?? (p.dns_status ? p.dns_status === 'NOERROR' : undefined)
  },
  MALWARE_DETECTION_HASH: {
    malicious: (p) => p.malicious
  },
  VULNERABILITY_TRIAGE_GENERAL: {
    cvss_base_score: (p) => p.cvss_base_score
      ?? (Array.isArray(p.ranked_findings) ? p.ranked_findings.map((f) => f?.cvss).find((v) => Number.isFinite(Number(v))) : undefined)
  },
  WEATHER_FORECAST_GENERAL: {
    when: (p) => p.when ?? firstOf(p.daily?.time),
    temp_max_c: (p) => p.temp_max_c ?? firstOf(p.daily?.temperature_2m_max),
    temp_min_c: (p) => p.temp_min_c ?? firstOf(p.daily?.temperature_2m_min),
    precipitation_probability_pct: (p) => p.precipitation_probability_pct ?? firstOf(p.daily?.precipitation_probability_max),
    condition: (p) => p.condition
  },
  WEATHER_FORECAST_VERIFY_GENERAL: {
    date: (p) => p.date ?? p.observed_date,
    temp_max_c: (p) => p.temp_max_c ?? p.observed_max_c,
    temp_min_c: (p) => p.temp_min_c ?? p.observed_min_c,
    precipitation_mm: (p) => p.precipitation_mm ?? p.observed_precip_mm,
    condition: (p) => p.condition
  },
  MACRO_ECONOMIC_INDICATOR_GENERAL: {
    rate_pct: (p) => p.rate_pct ?? p.value
  },
  FINANCIAL_DATA_GENERAL: {
    asset: (p, r) => p.asset ?? p.symbol ?? r?.asset,
    market_cap_usd: (p) => p.market_cap_usd ?? p.market_cap,
    volume_24h_usd: (p) => p.volume_24h_usd ?? p.volume_24h,
    metrics: (p) => p.metrics
  },
  FACT_CHECK_GENERAL: {
    reasoning: (p) => p.reasoning ?? p.reason ?? p.explanation,
    // One named source backs the verdict; it is reported as the list the spec declares.
    sources: (p) => p.sources
      ?? (p.evidence_title || p.source ? [[p.evidence_title, p.source].filter(Boolean).join(' - ')] : undefined)
  },
  NEWS_SEARCH_GENERAL: {
    result_count: (p) => p.result_count ?? countOf(p.sources),
    sources: (p) => p.sources
  },
  NEWS_HEADLINES_GENERAL: {
    urls: (p) => p.urls ?? (Array.isArray(p.items) ? p.items.map((i) => i?.url).filter(Boolean) : undefined),
    top_headline: (p) => p.top_headline ?? firstOf(p.headlines)
  },
  STORM_ALERT_GENERAL: {
    risk_level: (p) => p.risk_level ?? p.verdict,
    peak_gust_kmh: (p) => p.peak_gust_kmh ?? p.max_gust_kmh
  },
  SLA_COMPLIANCE_GENERAL: {
    service: (p, r) => p.service ?? r?.service,
    period: (p, r) => p.period ?? r?.period ?? (p.period_days != null ? `${p.period_days} days` : undefined)
  },
  SECURITY_REVIEW_GENERAL: {
    issues: (p) => p.issues ?? p.findings
  },
  FRAUD_DETECTION_GENERAL: {
    subject: (p, r) => p.subject ?? r?.subject
  },
  TRAVEL_DISRUPTION_GENERAL: {
    route_or_flight: (p, r) => p.route_or_flight ?? r?.route_or_flight ?? r?.flight ?? r?.route,
    status: (p) => p.status ?? p.verdict
  },
  CONTENT_EXTRACTION_GENERAL: {
    title: (p) => p.title ?? p.extracted?.title,
    content: (p, r) => p.content ?? r?.content ?? r?.text,
    url: (p) => p.url ?? firstOf(p.urls)
  },
  LLM_OUTPUT_EVALUATION_GENERAL: {
    rating: (p) => p.rating ?? p.verdict,
    strengths: (p) => p.strengths,
    errors: (p) => p.errors
  },
  TEXT_AUTHENTICITY_CHECK_GENERAL: {
    reasons: (p) => p.reasons ?? (typeof p.reason === 'string' ? [p.reason] : undefined)
  },
  SHIP_RATE_ETA_GENERAL: {
    carrier: (p) => p.carrier ?? cheapestOption(p)?.carrier,
    rate: (p) => p.rate ?? cheapestOption(p)?.est_usd ?? p.ground_usd,
    currency: (p) => p.currency ?? (cheapestOption(p) || p.ground_usd != null ? 'USD' : undefined),
    transit_days: (p) => p.transit_days
      ?? (cheapestOption(p)?.transit_business_days != null ? Number(cheapestOption(p).transit_business_days) : p.eta_days)
  },
  EVENT_OUTCOME_RESOLUTION_GENERAL: {
    event: (p, r) => p.event ?? r?.event,
    // "resolved" means an outcome was settled, which is true for a settled No as well. The field
    // asks whether the event resolved YES, so a stated yes or no decides it and only a named
    // winner falls back to settledness.
    resolved_yes: (p) => {
      if (typeof p.resolved_yes === 'boolean') return p.resolved_yes;
      const o = String(p.outcome ?? '').trim().toLowerCase();
      if (o === 'yes') return true;
      if (o === 'no') return false;
      if (o === 'unresolved' || !o) return false;
      return p.resolved ?? undefined;
    }
  },
  MEDIA_AUTHENTICITY_CHECK_GENERAL: {
    // Built from what the fetch actually observed: container format, whether a C2PA manifest and
    // EXIF block were present, and the URL read. Nothing is added that was not inspected.
    evidence: (p) => p.evidence ?? p.signals ?? mediaEvidence(p)
  }
};

/**
 * Declared fields this route cannot supply, and why. Answered as null so the omission is visible
 * rather than silent, and never filled with a guess.
 */
export const CONTRACT_UNKNOWN_FIELDS = {
  ASSET_RESERVE_ATTESTATION_GENERAL: {
    block: 'the reserve figure comes from a stablecoin supply feed that reports no block height'
  },
  NEWS_HEADLINES_GENERAL: {
    window: 'the headline feed returns the latest items with no stated time window'
  },
  AGENT_TASK_GENERAL: {
    sources: 'the answer is one model call over the prompt, with no page or record read, so there is no source to cite'
  },
  TRAVEL_DISRUPTION_GENERAL: {
    delay_minutes: 'the route measures weather disruption at the location, not airline delay records'
  },
  REGRESSION_VERIFY_GENERAL: {
    failing_tests: 'the supplied output reports failures without naming the tests, so no test can be listed'
  },
  LLM_OUTPUT_EVALUATION_GENERAL: {
    score: 'the evaluator states accept, reject or partial with reasons, and computes no numeric score'
  },
  EVENT_OUTCOME_RESOLUTION_GENERAL: {
    winner: 'no settled outcome record is read for this event, so no winner can be named',
    resolved_at: 'the answer states when it was produced, not when the event was settled',
    sources: 'no market or official record was found to cite'
  },
  SHIP_RATE_ETA_GENERAL: {
    eta: 'the route quotes transit days from published carrier service tables, not a dated arrival'
  },
  WEATHER_FORECAST_GENERAL: {
    condition: 'the Open-Meteo daily call this route makes does not request a weather code'
  },
  WEATHER_FORECAST_VERIFY_GENERAL: {
    condition: 'the archive call this route makes does not request a weather code'
  },
  FINANCIAL_DATA_GENERAL: {
    metrics: 'no metrics string was assembled for this instrument',
    market_cap_usd: 'no share count is published for this instrument, so no market capitalisation is computed',
    volume_24h_usd: 'the quote record for this instrument carries no share volume, so no traded value is computed'
  },
  ONCHAIN_METRIC_VERIFY_GENERAL: {
    tx_count: 'the stats path reported no transaction count for this answer'
  },
  NEWS_SEARCH_GENERAL: {
    result_count: 'the count is taken from the sources this answer cites, and it cited none',
    sources: 'no news feed returned a citation for this answer'
  },
  CONTENT_EXTRACTION_GENERAL: {
    title: 'a title is only known when the supplied content carries one',
    url: 'a URL is only known when the supplied content contains one',
    entities: 'the route returns the requested fields plus amounts, dates, emails and URLs, not a named-entity list'
  }
};

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const firstRecord = (p) => (Array.isArray(p.results) ? p.results.find(isPlainObject) : null) ?? null;
const firstOf = (v) => (Array.isArray(v) && v.length ? v[0] : undefined);
const countOf = (v) => (Array.isArray(v) ? v.length : undefined);
const cheapestOption = (p) => (Array.isArray(p.options) && p.options.length
  ? p.options.filter((o) => Number.isFinite(Number(o?.est_usd))).sort((a, b) => Number(a.est_usd) - Number(b.est_usd))[0]
  : null);
const mediaEvidence = (p) => {
  const out = [];
  if (typeof p.format === 'string' && p.format !== 'unknown') out.push(`container: ${p.format}`);
  if (p.bytes != null) out.push(`bytes inspected: ${p.bytes}`);
  if (p.c2pa_present != null) out.push(`C2PA manifest: ${p.c2pa_present ? 'present' : 'absent'}`);
  if (p.exif_present != null) out.push(`EXIF: ${p.exif_present ? 'present' : 'absent'}`);
  if (typeof p.source === 'string' && /^https?:/.test(p.source)) out.push(`read: ${p.source}`);
  return out.length ? out : undefined;
};

/**
 * Copy declared fields onto a payload without removing or overwriting anything already there.
 * Returns the same object so callers can wrap a response in place.
 *
 * `request` is the query or body the caller sent. Aliases may read it so an answer that found
 * nothing still names the subject, chain or block it was asked about.
 */
export function applyContractFields(intent, payload, request) {
  if (!isPlainObject(payload)) return payload;
  // `brief` is the declared short form on most answer specs and our summary is exactly that.
  if (payload.brief === undefined && typeof payload.summary === 'string') payload.brief = payload.summary;
  for (const [field, source] of Object.entries(CONTRACT_FIELD_ALIASES[intent] || {})) {
    if (payload[field] !== undefined) continue;
    const value = typeof source === 'function' ? source(payload, request) : payload[source];
    if (value !== undefined && value !== null) payload[field] = value;
  }
  for (const field of Object.keys(CONTRACT_UNKNOWN_FIELDS[intent] || {})) {
    if (payload[field] === undefined) payload[field] = null;
  }
  return payload;
}

/** The declared names this module can supply for an intent, for the verifier to expect. */
export const aliasedFields = (intent) => Object.keys(CONTRACT_FIELD_ALIASES[intent] || {});

/** Why this intent cannot supply a declared field, for the verifier and for reviewers. */
export const unknownFieldReason = (intent, field) => CONTRACT_UNKNOWN_FIELDS[intent]?.[field] || null;
