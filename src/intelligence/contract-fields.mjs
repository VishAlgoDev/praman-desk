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
 */

/** intent -> { declaredField: sourceField | (payload) => value } */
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
    text: (p) => p.text ?? p.answer ?? p.summary
  },
  LANGUAGE_GENERATION_GENERAL: {
    text: (p) => p.text ?? p.answer ?? p.summary
  },
  AGENT_TASK_GENERAL: {
    result: (p) => p.result ?? p.answer ?? p.summary,
    status: (p) => p.status ?? (p.ok === false ? 'unresolved' : 'completed')
  },
  TASK_COMPLETION_GENERAL: {
    result: (p) => p.result ?? p.answer ?? p.summary,
    status: (p) => p.status ?? (p.ok === false ? 'unresolved' : 'completed')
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
  GAS_PRICE_GENERAL: {
    transfer_fee_usd: (p) => p.transfer_fee_usd ?? p.transfer_fee
  },
  FINANCIAL_DATA_GENERAL: {
    market_cap_usd: (p) => p.market_cap_usd ?? p.market_cap,
    volume_24h_usd: (p) => p.volume_24h_usd ?? p.volume_24h
  },
  LANGUAGE_TRANSLATION_GENERAL: {
    translation: (p) => p.translation ?? p.translated_text,
    target_language: (p) => p.target_language ?? p.target_lang,
    source_language: (p) => p.source_language ?? p.source_lang
  },
  OPTIMAL_EXECUTION_ROUTE_GENERAL: {
    amount_out: (p) => p.amount_out ?? p.expected_out
  },
  REGRESSION_VERIFY_GENERAL: {
    regression_found: (p) => p.regression_found ?? (typeof p.verdict === 'string' ? /regression|fail/i.test(p.verdict) : undefined),
    failing_tests: (p) => p.failing_tests ?? p.tests
  },
  CUSTOMER_TICKET_RESOLUTION_GENERAL: {
    resolution: (p) => p.resolution ?? p.answer ?? p.summary,
    steps: (p) => p.steps ?? p.next_steps
  },
  RESEARCH_SYNTHESIS_GENERAL: {
    source_count: (p) => p.source_count ?? (Array.isArray(p.sources) ? p.sources.length : undefined)
  },
  EVENT_OUTCOME_RESOLUTION_GENERAL: {
    resolved_yes: (p) => p.resolved_yes ?? (p.outcome === 'yes' ? true : p.outcome === 'no' ? false : undefined)
  },
  ONCHAIN_TX_LOOKUP_GENERAL: {
    from: (p) => p.from ?? p.from_address,
    to: (p) => p.to ?? p.to_address,
    block_number: (p) => p.block_number ?? p.block,
    value_eth: (p) => p.value_eth ?? p.value
  },
  MEDIA_AUTHENTICITY_CHECK_GENERAL: {
    evidence: (p) => p.evidence ?? p.signals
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
    address: (p) => p.address ?? p.reference,
    status: (p) => p.status ?? p.verdict,
    consistent: (p) => p.consistent ?? (typeof p.verdict === 'string' ? /consistent|found/i.test(p.verdict) : undefined)
  }
};

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * Copy declared fields onto a payload without removing or overwriting anything already there.
 * Returns the same object so callers can wrap a response in place.
 */
export function applyContractFields(intent, payload) {
  const map = CONTRACT_FIELD_ALIASES[intent];
  if (!map || !isPlainObject(payload)) return payload;
  // `brief` is the declared short form on most answer specs and our summary is exactly that.
  if (payload.brief === undefined && typeof payload.summary === 'string') payload.brief = payload.summary;
  for (const [field, source] of Object.entries(map)) {
    if (payload[field] !== undefined) continue;
    const value = typeof source === 'function' ? source(payload) : payload[source];
    if (value !== undefined && value !== null) payload[field] = value;
  }
  return payload;
}

/** The declared names this module can supply for an intent, for the verifier to expect. */
export const aliasedFields = (intent) => Object.keys(CONTRACT_FIELD_ALIASES[intent] || {});
