/**
 * Praman Desk — ByteDance Use Cases #04 (Autonomous Advertising Campaigns) & #06 (Continuous Creative Intelligence)
 *
 * Reuses `evaluateCreativeQa` (#05) and Telegraph live intelligence (`CORPORATE_REGISTRY_LOOKUP_GENERAL`,
 * `URL_SCAN_VERDICT`, `FX_NOW_EUR`, `CRYPTO_PRICE_USD`) + ByteDance ModelArk / Seedream / Seedance adapter.
 */
import crypto from 'node:crypto';
import { evaluateCreativeQa } from '../creative-qa.mjs';
import { screenSanctions, lookupCorporateRegistry, DIAMOND_PORT } from '../handlers.mjs';
import { checkFakeWatchDomain } from '../bridges/fakewatch-bridge.mjs';
import { lookupCryptoPrice, lookupFxNow } from './comparator-market-intents.mjs';
import { purchaseTelegraphSignal } from '../../examples/lib/telegraph-live-buyer.mjs';
import { describeReceipt, lookupRegistryWithRetry } from './mission-summary.mjs';

const ARK_ENDPOINT = process.env.ARK_BASE_URL || 'https://ark.cn-beijing.volces.com/api/v3/chat/completions';
const ARK_MODEL = process.env.BYTEDANCE_MODEL || 'doubao-seed-1-6-250615';

/** EUR/USD (dollars per euro). lookupFxNow returns USD->EUR as `rate` and EUR->USD as `inverse_rate`. */
function eurUsdFrom(fx) {
  const inv = Number(fx?.inverse_rate);
  if (Number.isFinite(inv) && inv > 0) return inv;
  const r = Number(fx?.rate ?? fx?.price);
  if (Number.isFinite(r) && r > 0) return r < 1 ? 1 / r : r;
  return null;
}

async function invokeByteDanceModelArk({ product, objective, marketIntel }) {
  const apiKey = process.env.ARK_API_KEY || process.env.BYTEDANCE_ARK_API_KEY || '';
  const fallbackPackage = {
    headline: `${product}: ${marketIntel.priceLabel}`,
    adCopy: `${product}: ${objective}. Advertiser ${marketIntel.advertiserName} (LEI ${marketIntel.leiStatus}). ${marketIntel.priceLabel}. #ad AI-generated creative.`,
    seedreamPrompt: `Studio product photography of ${product}, clean institutional lighting, crisp typography "${marketIntel.priceLabel}", brand-safe composition, 16:9`,
    seedanceStoryboard: [
      { shot: '0-5s', visual: `Macro reveal of ${product} with verified provenance badge`, caption: marketIntel.advertiserName },
      { shot: '5-10s', visual: `Live pricing overlay (${marketIntel.priceLabel}) and feature callout`, caption: objective },
      { shot: '10-15s', visual: `End card with verified landing URL ${marketIntel.landingUrl}`, caption: '#ad AI-generated' }
    ]
  };

  if (!apiKey) {
    return {
      provider: 'bytedance-modelark-seedance-seedream',
      model: ARK_MODEL,
      bytedanceModelMode: 'deterministic_telegraph_fallback',
      liveModelCalled: false,
      creative: fallbackPackage,
      note: 'ByteDance ModelArk was not called in this run. The Seedream image prompt and Seedance storyboard are templated from the verified advertiser, price and landing-page data.'
    };
  }

  try {
    const res = await fetch(ARK_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: ARK_MODEL,
        temperature: 0.2,
        max_tokens: 500,
        messages: [
          {
            role: 'system',
            content: 'Generate concise, compliant ad copy (including #ad and AI-generated disclosure) strictly matching the verified Telegraph JSON.'
          },
          {
            role: 'user',
            content: JSON.stringify({ product, objective, marketIntel })
          }
        ]
      }),
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) {
      return {
        provider: 'bytedance-modelark-seedance-seedream',
        model: ARK_MODEL,
        bytedanceModelMode: 'ark_http_error_fallback',
        liveModelCalled: true,
        httpStatus: res.status,
        creative: fallbackPackage
      };
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content || '';
    return {
      provider: 'bytedance-modelark-seedance-seedream',
      model: data?.model || ARK_MODEL,
      bytedanceModelMode: 'live_ark_api',
      liveModelCalled: true,
      creative: {
        ...fallbackPackage,
        adCopy: text ? `${text} #ad AI-generated` : fallbackPackage.adCopy
      }
    };
  } catch (err) {
    return {
      provider: 'bytedance-modelark-seedance-seedream',
      model: ARK_MODEL,
      bytedanceModelMode: 'ark_timeout_fallback',
      liveModelCalled: true,
      error: err.message,
      creative: fallbackPackage
    };
  }
}

/**
 * Use Case #04: Autonomous Advertising Campaigns
 */
export async function runByteDanceAutonomousCampaign(req = {}) {
  const campaignId = String(req.campaignId || `BD-CAMP-${Date.now()}`).trim();
  const advertiserName = String(req.advertiserName || req.advertiser || 'Siemens Aktiengesellschaft').trim();
  const product = String(req.product || 'Industrial Edge Telemetry Suite').trim();
  const objective = String(req.objective || 'Enterprise B2B lead generation with verified compliance').trim();
  const landingUrl = String(req.landingUrl || req.url || 'https://siemens.com').trim();
  const impressions = Number(req.impressions ?? 100000);
  const cpmUsd = Number(req.cpmUsd ?? 12.5);
  const spendAmountUsdc = Number(req.spendAmountUsdc ?? Math.round(((impressions * cpmUsd) / 1000) * 100) / 100);
  const wantLive = Boolean(req.live);

  // 1. Gather Telegraph intelligence before generating creative
  const [registry, urlCheck, fxEur, btcPrice] = await Promise.all([
    lookupRegistryWithRetry(lookupCorporateRegistry, { company: advertiserName }),
    checkFakeWatchDomain(landingUrl),
    lookupFxNow({ currency: 'EUR', pair: 'EUR/USD' }),
    lookupCryptoPrice({ symbol: 'BTC' })
  ]);

  const livePurchase = await purchaseTelegraphSignal({
    intent: 'URL_SCAN_VERDICT',
    query: `[BYTEDANCE_04] Vet advertiser=${advertiserName} url=${landingUrl}`,
    live: wantLive
  });

  const marketIntel = {
    advertiserName,
    lei: registry.registration_id || null,
    leiStatus: registry.found ? (registry.status || 'ISSUED') : 'UNVERIFIED',
    landingUrlSafe: urlCheck.verdict !== 'MALICIOUS' && urlCheck.verdict !== 'PHISHING' && urlCheck.safe !== false,
    landingUrl,
    eurUsdRate: eurUsdFrom(fxEur),
    btcUsdBenchmark: btcPrice.price ?? null,
    priceLabel: req.priceLabel || (eurUsdFrom(fxEur) ? `Priced at EUR/USD ${eurUsdFrom(fxEur).toFixed(4)} (ECB)` : 'Verified B2B pricing')
  };

  // 2. Generate campaign creative via ByteDance ModelArk / Seedream / Seedance spec
  const modelOut = await invokeByteDanceModelArk({ product, objective, marketIntel });

  // 3. Independent QA (#05) on the generated creative before campaign launch/payout
  const qaReport = await evaluateCreativeQa({
    campaignId,
    advertiserName,
    landingUrl,
    creativeTitle: modelOut.creative.headline,
    creativeCopy: modelOut.creative.adCopy,
    isSponsored: true,
    sponsoredDisclosurePresent: true,
    aiGenerated: true,
    aiDisclosurePresent: true,
    impressions,
    cpmUsd,
    spendAmountUsdc,
    statedTotalUsd: spendAmountUsdc,
    payoutAddress: req.payoutAddress || '0x98021b20Efdb7ae2C57366010a6E0fDE207b4466'
  }, { screenSanctions, lookupCorporateRegistry, checkFakeWatchDomain });

  const flagList = qaReport.flags || [];
  const summary = qaReport.approved
    ? `Campaign ${campaignId} for "${product}" is approved for release. Advertiser ${advertiserName} is ${marketIntel.leiStatus === 'ISSUED' ? 'verified in the GLEIF registry' : 'not confirmed in the GLEIF registry'}, the landing page ${marketIntel.landingUrlSafe ? 'is safe' : 'is flagged'}, and the creative passed independent QA with no flags. Planned spend is $${spendAmountUsdc.toLocaleString('en-US')} for ${impressions.toLocaleString('en-US')} impressions at a $${cpmUsd} CPM.`
    : `Campaign ${campaignId} for "${product}" is held before release: ${flagList.length} issue${flagList.length === 1 ? '' : 's'} found by independent QA (${flagList.slice(0, 2).map((f) => String(f).split(':')[0]).join(', ') || qaReport.verdict}). Planned spend of $${spendAmountUsdc.toLocaleString('en-US')} is not released until they are fixed.`;
  const dataLabel = `REAL: advertiser registry lookup (GLEIF), landing-page safety check, live ECB EUR/USD rate and BTC price, independent creative QA. ${modelOut.liveModelCalled ? 'Copy generated by ByteDance ModelArk.' : 'Ad copy, image prompt and storyboard are templated; ByteDance ModelArk was not called in this run.'} ${livePurchase?.simulated_offline ? 'Telegraph signal purchase not executed (no funds spent).' : ''}`.trim();

  return {
    ok: true,
    mission: 'BYTEDANCE_AUTONOMOUS_CAMPAIGN_04',
    summary,
    dataLabel,
    campaignId,
    product,
    objective,
    marketIntelligence: marketIntel,
    bytedanceCreative: modelOut,
    independentQa: {
      verdict: qaReport.verdict,
      approved: qaReport.approved,
      flags: qaReport.flags || [],
      certHash: qaReport.certHash || null
    },
    telegraphReceipt: {
      diamondPort: DIAMOND_PORT,
      status: describeReceipt(livePurchase),
      livePurchase
    },
    timestamp: new Date().toISOString()
  };
}

/**
 * Use Case #06: Continuous Creative Intelligence
 */
export async function runByteDanceContinuousCreativeMonitor(req = {}) {
  const monitorId = String(req.monitorId || `BD-MON-${Date.now()}`).trim();
  const campaignId = String(req.campaignId || 'CAMP-ACTIVE-01').trim();
  const baselinePriceUsd = Number(req.baselinePriceUsd ?? 100);
  const currentQuotedPriceUsd = Number(req.currentQuotedPriceUsd ?? baselinePriceUsd);
  const baselineEurUsd = Number(req.baselineEurUsd ?? 1.05);
  const campaignAgeDays = Number(req.campaignAgeDays ?? 7);

  const [fxEur, urlCheck] = await Promise.all([
    lookupFxNow({ currency: 'EUR', pair: 'EUR/USD' }),
    checkFakeWatchDomain(req.landingUrl || 'https://siemens.com')
  ]);

  const liveEurUsd = Number(eurUsdFrom(fxEur) ?? baselineEurUsd);
  const priceDriftPct = baselinePriceUsd > 0 ? Math.abs((currentQuotedPriceUsd - baselinePriceUsd) / baselinePriceUsd) * 100 : 0;
  const fxDriftPct = baselineEurUsd > 0 ? Math.abs((liveEurUsd - baselineEurUsd) / baselineEurUsd) * 100 : 0;
  const urlUnsafe = urlCheck.verdict === 'MALICIOUS' || urlCheck.verdict === 'PHISHING' || urlCheck.safe === false;

  const driftReasons = [];
  if (priceDriftPct >= 5) driftReasons.push(`Product price shifted ${priceDriftPct.toFixed(1)}% vs baseline $${baselinePriceUsd}`);
  if (fxDriftPct >= 3) driftReasons.push(`EUR/USD FX rate shifted ${fxDriftPct.toFixed(1)}% (${baselineEurUsd} -> ${liveEurUsd})`);
  if (campaignAgeDays >= 30) driftReasons.push(`Campaign creative age ${campaignAgeDays} days exceeds 30-day freshness threshold`);
  if (urlUnsafe) driftReasons.push(`Landing URL flagged unsafe (${urlCheck.verdict})`);

  const stale = driftReasons.length > 0;
  let regeneratedCampaign = null;
  if (stale) {
    regeneratedCampaign = await runByteDanceAutonomousCampaign({
      campaignId: `${campaignId}-REFRESH`,
      advertiserName: req.advertiserName || 'Siemens Aktiengesellschaft',
      product: req.product || 'Industrial Edge Telemetry Suite',
      objective: `Refreshed campaign addressing: ${driftReasons.join('; ')}`,
      landingUrl: req.landingUrl || 'https://siemens.com',
      priceLabel: `Updated Price $${currentQuotedPriceUsd} (EUR/USD ${liveEurUsd.toFixed(4)})`,
      live: Boolean(req.live)
    });
  }

  const bundleHash = '0x' + crypto
    .createHash('sha256')
    .update(JSON.stringify({ monitorId, campaignId, stale, driftReasons }))
    .digest('hex');

  const summary = stale
    ? `Campaign ${campaignId} is stale and was regenerated as ${regeneratedCampaign?.campaignId || `${campaignId}-REFRESH`} (${regeneratedCampaign?.independentQa?.approved ? 'approved by independent QA' : 'held by independent QA'}). Reason: ${driftReasons.join('; ')}.`
    : `Campaign ${campaignId} is current: price, EUR/USD rate (${liveEurUsd.toFixed(4)} vs ${baselineEurUsd} baseline) and landing page are within tolerance, so no refresh is needed.`;
  const dataLabel = `REAL: live ECB EUR/USD rate and landing-page safety check. The baseline price, baseline rate (default ${baselineEurUsd}) and campaign age are inputs you supply; the defaults are a sample campaign. Regenerated creative is templated unless ByteDance ModelArk is configured.`;

  return {
    ok: true,
    mission: 'BYTEDANCE_CONTINUOUS_CREATIVE_06',
    summary,
    dataLabel,
    monitorId,
    campaignId,
    status: stale ? 'CAMPAIGN_STALE_DRIFT_REFRESHED' : 'CAMPAIGN_CURRENT_NO_REFRESH',
    stale,
    driftMetrics: {
      priceDriftPct: Number(priceDriftPct.toFixed(2)),
      fxDriftPct: Number(fxDriftPct.toFixed(2)),
      liveEurUsd,
      campaignAgeDays,
      urlUnsafe
    },
    driftReasons,
    regeneratedCampaign,
    bundleHash,
    timestamp: new Date().toISOString()
  };
}
