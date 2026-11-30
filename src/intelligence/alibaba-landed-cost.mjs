/**
 * Alibaba Landed Cost — Commercial Use Case #58
 * ECB FX reference, duty heuristics, OFAC counterparty screen.
 */
import { lookupFxNow } from './comparator-market-intents.mjs';

const DEFAULT_DUTY_RATE = 0.05;
const DEFAULT_FREIGHT_USD = 0.08;

function parseMoney(v) {
  const n = Number(String(v ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/**
 * @param {object} params — fobUsd, originCountry, destCountry, hsCode, supplierName
 * @param {object} deps — screenSanctions, lookupCorporateRegistry
 */
export async function runAlibabaLandedCost(params = {}, deps = {}) {
  const { screenSanctions, lookupCorporateRegistry } = deps;
  const supplier = String(params.supplier || params.supplierName || params.vendor || 'Guangzhou Electronics Co., Ltd.').trim();
  const originCountry = String(params.originCountry || params.origin || 'CN').trim().toUpperCase();
  const destCountry = String(params.destCountry || params.destination || 'US').trim().toUpperCase();
  const hsCode = String(params.hsCode || params.hs || '8471.30').trim();
  const fobUsd = parseMoney(params.fobUsd ?? params.fob ?? params.amount ?? 10000);
  const destCurrency = destCountry === 'US' ? 'USD' : destCountry === 'GB' ? 'GBP' : 'EUR';

  const [fx, sanctions, registry] = await Promise.all([
    lookupFxNow({ base: 'USD', quote: destCurrency, currency: destCurrency }),
    screenSanctions ? screenSanctions({ name: supplier }) : Promise.resolve({ matched: false, verdict: 'CLEAR' }),
    lookupCorporateRegistry
      ? lookupCorporateRegistry({ company: supplier, jurisdiction: originCountry })
      : Promise.resolve({ found: false })
  ]);

  const ecbRate = Number(fx.rate ?? fx.ecb_rate ?? fx.mid);
  const rateSource = fx.source || 'ECB reference (Frankfurter)';
  const rateOk = Number.isFinite(ecbRate) && ecbRate > 0;
  const fobDest = rateOk && destCurrency !== 'USD' ? fobUsd * ecbRate : fobUsd;

  const hsDigits = hsCode.replace(/\D/g, '').slice(0, 4);
  let dutyRate = DEFAULT_DUTY_RATE;
  if (hsDigits.startsWith('84') || hsDigits.startsWith('85')) dutyRate = 0.025;
  if (hsDigits.startsWith('62') || hsDigits.startsWith('61')) dutyRate = 0.12;
  if (originCountry === 'CN' && destCountry === 'US') dutyRate += 0.025;

  const freightUsd = fobUsd * DEFAULT_FREIGHT_USD;
  const dutyUsd = fobUsd * dutyRate;
  const landedUsd = fobUsd + freightUsd + dutyUsd;
  const landedDest = rateOk && destCurrency !== 'USD' ? landedUsd * ecbRate : landedUsd;

  const ofacBlocked = sanctions.matched === true || sanctions.verdict === 'SANCTIONED' || sanctions.verdict === 'NEAR_MISS_REVIEW';

  return {
    ok: !ofacBlocked && rateOk,
    useCase: 'ALIBABA_58_LANDED_COST',
    supplier,
    originCountry,
    destCountry,
    hsCode,
    fobUsd,
    fx: {
      rate: ecbRate,
      destCurrency,
      source: rateSource,
      fobInDestCurrency: Number(fobDest.toFixed(2))
    },
    duties: {
      heuristicRate: dutyRate,
      dutyUsd: Number(dutyUsd.toFixed(2)),
      freightUsd: Number(freightUsd.toFixed(2))
    },
    landedCostUsd: Number(landedUsd.toFixed(2)),
    landedCostDest: Number(landedDest.toFixed(2)),
    compliance: {
      sanctions: {
        verdict: sanctions.verdict,
        matched: sanctions.matched,
        blocked: ofacBlocked
      },
      registry: {
        found: registry?.found,
        lei: registry?.lei || registry?.registration_id
      }
    },
    verdict: ofacBlocked ? 'HALT_OFAC_REVIEW' : rateOk ? 'LANDED_COST_COMPUTED' : 'FX_FEED_UNAVAILABLE',
    timestamp: new Date().toISOString()
  };
}