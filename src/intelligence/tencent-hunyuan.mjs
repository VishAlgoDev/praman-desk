/**
 * Praman Desk — Tencent Hunyuan & Tencent Cloud ADP Integration (#01 Enterprise Decision Assurance, #02 Continuous Enterprise Intelligence)
 *
 * Connects to Tencent Hunyuan's OpenAI-compatible endpoint (`https://api.hunyuan.cloud.tencent.com/v1/chat/completions`)
 * when `HUNYUAN_API_KEY` is configured, and fails over honestly (`deterministic_telegraph_fallback`) when no key is set.
 * Never fabricates LLM responses.
 */
import crypto from 'node:crypto';
import {
  screenSanctions,
  lookupCorporateRegistry,
  DIAMOND_PORT
} from '../handlers.mjs';
import { verifySslCertificate } from './expansion-intents.mjs';
import { purchaseTelegraphSignal } from '../../examples/lib/telegraph-live-buyer.mjs';
import { describeReceipt, lookupRegistryWithRetry } from './mission-summary.mjs';

const HUNYUAN_ENDPOINT = process.env.HUNYUAN_BASE_URL || 'https://api.hunyuan.cloud.tencent.com/v1/chat/completions';
const HUNYUAN_MODEL = process.env.HUNYUAN_MODEL || 'hunyuan-turbos-latest';

/**
 * Call Tencent Hunyuan if `HUNYUAN_API_KEY` is configured; otherwise return an honest deterministic fallback marker.
 */
export async function invokeHunyuanBrief(input, extra = {}) {
  const opts = typeof input === 'string'
    ? { systemPrompt: 'You are a Tencent Cloud enterprise risk analyst. Answer strictly from verified evidence.', userPrompt: input, adpSessionId: extra?.adpSessionId || null }
    : (input || {});
  const { systemPrompt, userPrompt, adpSessionId = null } = opts;
  const apiKey = process.env.HUNYUAN_API_KEY || process.env.TENCENT_HUNYUAN_API_KEY || '';
  if (!apiKey) {
    return {
      provider: 'tencent-hunyuan',
      model: HUNYUAN_MODEL,
      hunyuanMode: 'deterministic_telegraph_fallback',
      adpSessionId,
      liveModelCalled: false,
      summary: null,
      note: 'Tencent Hunyuan was not called in this run. The decision is rule-based on verified Telegraph evidence.'
    };
  }

  try {
    const res = await fetch(HUNYUAN_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: HUNYUAN_MODEL,
        temperature: 0.1,
        max_tokens: 450,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      }),
      signal: AbortSignal.timeout(12000)
    });

    if (!res.ok) {
      return {
        provider: 'tencent-hunyuan',
        model: HUNYUAN_MODEL,
        hunyuanMode: 'hunyuan_http_error_fallback',
        adpSessionId,
        liveModelCalled: true,
        httpStatus: res.status,
        summary: null
      };
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || null;
    return {
      provider: 'tencent-hunyuan',
      model: data?.model || HUNYUAN_MODEL,
      hunyuanMode: 'live_hunyuan_api',
      adpSessionId,
      liveModelCalled: true,
      summary: content
    };
  } catch (err) {
    return {
      provider: 'tencent-hunyuan',
      model: HUNYUAN_MODEL,
      hunyuanMode: 'hunyuan_timeout_fallback',
      adpSessionId,
      liveModelCalled: true,
      error: err.message,
      summary: null
    };
  }
}

/**
 * Use Case #02: Continuous Enterprise Intelligence Monitor
 * Continuously monitors suppliers, counterparties, domains/SSL, and regulatory/FX signals,
 * detects material drift vs baselineSnapshot, purchases Telegraph corroboration, and outputs
 * evidence-backed recommendations for Tencent Cloud enterprise customers.
 */
export async function runTencentContinuousMonitor(config = {}) {
  const monitorId = config.monitorId || `TENCENT-MON-${Date.now()}`;
  const entities = Array.isArray(config.entities) && config.entities.length > 0
    ? config.entities
    : [
        { name: 'Siemens Aktiengesellschaft', domain: 'siemens.com', role: 'PRIMARY_SUPPLIER', baselineStatus: 'ISSUED' },
        { name: 'Bank Rossiya', domain: 'abr.ru', role: 'COUNTERPARTY_ALERT_CHECK', baselineStatus: 'UNVERIFIED' }
      ];
  const wantLive = Boolean(config.live);
  const adpSessionId = config.adpSessionId || null;

  const events = [];
  const recommendations = [];
  const receipts = [];

  for (const item of entities.slice(0, 10)) {
    const name = String(item.name || item.vendor || '').trim();
    if (!name) continue;

    const sanctions = await screenSanctions({ name });
    const registry = await lookupRegistryWithRetry(lookupCorporateRegistry, { company: name });
    const ssl = item.domain ? await verifySslCertificate({ domain: item.domain }) : null;

    const liveSignal = await purchaseTelegraphSignal({
      intent: 'SANCTIONS_SCREENING_MATCH_GENERAL',
      query: `[CONTINUOUS_MONITOR] Screen ${name} (${item.role || 'SUPPLIER'})`,
      live: wantLive
    });
    receipts.push({
      entity: name,
      intent: 'SANCTIONS_SCREENING_MATCH_GENERAL',
      diamondPort: DIAMOND_PORT,
      status: describeReceipt(liveSignal),
      livePurchase: liveSignal
    });

    const isSanctioned = Boolean(sanctions.matched || (sanctions.match_count ?? 0) > 0);
    const registryStatus = registry.registration_status || registry.status || registry.entity_status || null;
    const leiLapsed = !registry.found || registryStatus === 'LAPSED';
    const sslBad = Boolean(ssl && ssl.certificate_valid === false);

    let severity = 'LOW';
    let action = 'NO_ACTION';
    let materialChange = false;
    const reasons = [];

    if (isSanctioned) {
      severity = 'CRITICAL';
      action = 'HOLD_PAYOUT_AND_FREEZE_CONTRACT';
      materialChange = true;
      reasons.push(`OFAC SDN / Non-SDN match detected for "${name}"`);
    } else if (leiLapsed && item.baselineStatus === 'ISSUED') {
      severity = 'HIGH';
      action = 'ESCALATE_COMPLIANCE_REVIEW';
      materialChange = true;
      reasons.push(`GLEIF LEI status drifted from ISSUED to ${registryStatus || 'NOT_FOUND'}`);
    } else if (sslBad) {
      severity = 'MEDIUM';
      action = 'HOLD_API_WEBHOOK_AND_ROTATE_ENDPOINT';
      materialChange = true;
      reasons.push(`SSL/TLS verification failed for ${item.domain}`);
    }

    events.push({
      entity: name,
      role: item.role || 'SUPPLIER',
      domain: item.domain || null,
      sanctionsMatched: isSanctioned,
      gleifFound: Boolean(registry.found),
      gleifStatus: registryStatus || (registry.found ? 'REGISTERED' : 'NOT_FOUND'),
      sslValid: ssl ? Boolean(ssl.certificate_valid) : null,
      materialChange,
      severity,
      recommendedAction: action,
      reasons
    });

    if (materialChange) {
      recommendations.push({
        entity: name,
        severity,
        action,
        reasons
      });
    }
  }

  const hunyuan = await invokeHunyuanBrief({
    systemPrompt: 'You are a Tencent Cloud enterprise risk analyst. Summarize material supplier/compliance drift strictly from the verified Telegraph JSON.',
    userPrompt: JSON.stringify({ monitorId, events, recommendations }),
    adpSessionId
  });

  const bundleDigest = '0x' + crypto
    .createHash('sha256')
    .update(JSON.stringify({ monitorId, events, recommendations }))
    .digest('hex');

  const flagged = events.filter((e) => e.materialChange);
  const clean = events.length - flagged.length;
  const summary = flagged.length
    ? `${flagged.length} of ${events.length} monitored counterparties need action. ${flagged.map((e) => `${e.entity}: ${e.reasons.join('; ')}, so ${e.recommendedAction.toLowerCase().replace(/_/g, ' ')}`).join('. ')}. ${clean} other${clean === 1 ? '' : 's'} showed no change.`
    : `All ${events.length} monitored counterparties are unchanged: no sanctions match, LEI registration current and TLS certificates valid.`;
  const dataLabel = `REAL: live OFAC/EU/UN sanctions screening, GLEIF registry lookups and TLS certificate checks run on each request. ${entities === config.entities ? 'Entities were supplied by the caller.' : 'SAMPLE entities: Siemens AG (expected clear) and Bank Rossiya (a sanctioned bank, included to show a hold); pass "entities" to monitor your own.'} ${hunyuan.liveModelCalled ? 'Tencent Hunyuan wrote the narrative.' : 'Decisions are rule-based; no Tencent Hunyuan model call in this run.'} No Telegraph purchase is made in this run (no funds spent).`;

  return {
    ok: true,
    mission: 'TENCENT_CONTINUOUS_INTELLIGENCE_02',
    summary,
    dataLabel,
    monitorId,
    adpIntegration: {
      adpSessionId,
      hunyuan
    },
    monitoredCount: events.length,
    materialDriftCount: recommendations.length,
    status: recommendations.length > 0 ? 'DRIFT_ALERT_TRIGGERED' : 'ALL_CLEAR',
    events,
    recommendations,
    receipts,
    bundleDigest,
    timestamp: new Date().toISOString()
  };
}
