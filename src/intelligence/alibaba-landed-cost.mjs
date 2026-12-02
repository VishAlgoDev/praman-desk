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

  const [fx, erApi, sanctions, registry] = await Promise.all([
    lookupFxNow({ base: 'USD', quote: destCurrency, currency: destCurrency }),
    destCurrency === 'USD'
      ? Promise.resolve({ rate: 1 })
      : fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(4000) })
          .then(r => (r.ok ? r.json() : null))
          .then(j => ({ rate: Number(j?.rates?.[destCurrency]) }))
          .catch(() => ({ rate: NaN })),
    screenSanctions ? screenSanctions({ name: supplier }) : Promise.resolve({ matched: false, verdict: 'CLEAR' }),
    lookupCorporateRegistry
      ? lookupCorporateRegistry({ company: supplier, jurisdiction: originCountry })
      : Promise.resolve({ found: false })
  ]);

  const ecbRate = Number(fx.rate ?? fx.ecb_rate ?? fx.mid);
  const erRate = Number(erApi?.rate);
  const fxDriftPct = Number.isFinite(ecbRate) && Number.isFinite(erRate) && ecbRate > 0
    ? Number((Math.abs(ecbRate - erRate) / ecbRate * 100).toFixed(3))
    : null;
  const fxConsensusOk = fxDriftPct == null || fxDriftPct <= 2.0;
  const rateSource = fx.source || 'ECB reference (Frankfurter) + open.er-api cross-check';
  const rateOk = Number.isFinite(ecbRate) && ecbRate > 0 && fxConsensusOk;
  const fobDest = rateOk && destCurrency !== 'USD' ? fobUsd * ecbRate : fobUsd;

  const hsDigits = hsCode.replace(/\D/g, '').slice(0, 4);
  let mfnDutyRate = DEFAULT_DUTY_RATE;
  let section301Rate = 0;
  if (hsDigits.startsWith('84') || hsDigits.startsWith('85')) mfnDutyRate = 0.025;
  else if (hsDigits.startsWith('62') || hsDigits.startsWith('61')) mfnDutyRate = 0.12;
  else if (hsDigits.startsWith('72') || hsDigits.startsWith('73')) mfnDutyRate = 0.035;
  if (originCountry === 'CN' && destCountry === 'US') {
    section301Rate = (hsDigits.startsWith('84') || hsDigits.startsWith('85') || hsDigits.startsWith('72') || hsDigits.startsWith('73')) ? 0.25 : 0.075;
  }
  const dutyRate = mfnDutyRate + section301Rate;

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