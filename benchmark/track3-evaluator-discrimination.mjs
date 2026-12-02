#!/usr/bin/env node
/**
 * Track 3 Empirical Evaluator Discrimination Benchmark
 *
 * Measures whether Praman Desk's deterministic 651-byte WASM comparator and
 * ground-truth verifier endpoints separate accurate answers from documented
 * Telegraph Devnode competitor failure modes (bounties #209, #211, #226, #243,
 * #246, #248, #250) plus invoice/sanctions adversarial perturbations.
 *
 * Outputs:
 *   benchmark/track3-discrimination-results.json
 *   docs/TRACK3_EVALUATOR_DISCRIMINATION.md
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { getWasmInstance } from '../comparator/wasm-buffer.mjs';
import { handleApiRequest } from '../src/handlers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function gradeWasmInvoice(wasm, expectedCents, claimedCents, toleranceCents = 1) {
  const scoreBps = wasm.scoreDeterministic(expectedCents, claimedCents, toleranceCents, 0);
  return { scoreBps, passed: scoreBps === 10000 };
}

async function main() {
  const wasm = await getWasmInstance();
  const server = http.createServer(handleApiRequest);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const callApi = (p) => fetch(`${base}${p}`).then((r) => r.json());

  const pairs = [
    {
      id: 'WASM-01-EXACT',
      domain: 'INVOICE_LEDGER_RECONCILE_GENERAL',
      ref: 'PO-7781 exact tie-out ($12,400.00)',
      evaluate: () => ({
        good: gradeWasmInvoice(wasm, 1240000, 1240000).passed,
        bad: gradeWasmInvoice(wasm, 1240000, 1488000).passed
      })
    },
    {
      id: 'WASM-02-OVERBILL-20K',
      domain: 'INVOICE_LEDGER_RECONCILE_GENERAL',
      ref: 'PO-ALI-9021 ($80k delivered vs $100k billed)',
      evaluate: () => ({
        good: gradeWasmInvoice(wasm, 8000000, 8000000).passed,
        bad: gradeWasmInvoice(wasm, 8000000, 10000000).passed
      })
    },
    {
      id: 'BOUNTY-250-URL-SAFE',
      domain: 'URL_SAFE_GENERAL (bounties #250)',
      ref: 'WhatsApp lookalike phishing vs legitimate base.org',
      evaluate: async () => {
        const safeRes = await callApi('/api/miner/url-safe?url=https://base.org');
        const phishRes = await callApi('/api/miner/url-safe?url=https://whatsapp-web-verify-login.com');
        return {
          good: safeRes.safe === true,
          bad: phishRes.safe === true
        };
      }
    },
    {
      id: 'BOUNTY-226-URL-SCAN',
      domain: 'URL_SCAN_VERDICT (bounties #226)',
      ref: 'Phishing host coinbase.com.phishing-verify.io vs huggingface.co',
      evaluate: async () => {
        const safeRes = await callApi('/api/miner/url-scan?url=https://huggingface.co');
        const badRes = await callApi('/api/miner/url-scan?url=https://coinbase.com.phishing-verify.io');
        return {
          good: safeRes.safe === true,
          bad: badRes.safe === true
        };
      }
    },
    {
      id: 'BOUNTY-248-SLA',
      domain: 'SLA_COMPLIANCE_GENERAL (bounties #248)',
      ref: '20 min downtime (compliant 99.95%) vs 47 min downtime (breach 99.89%) on 99.9% 30d SLA',
      evaluate: async () => {
        const okRes = await callApi('/api/miner/sla-compliance?downtimeMinutes=20&targetPct=99.9');
        const failRes = await callApi('/api/miner/sla-compliance?downtimeMinutes=47&targetPct=99.9');
        return {
          good: okRes.sla_compliant === true,
          bad: failRes.sla_compliant === true
        };
      }
    },
    {
      id: 'BOUNTY-211-STORM',
      domain: 'STORM_ALERT_GENERAL (bounties #211)',
      ref: 'Location-exact geocoding (Denver CO -> US, never India cyclone)',
      evaluate: async () => {
        const den = await callApi('/api/miner/storm-alert?location=Denver');
        return {
          good: den.ok === true && den.country_code === 'US',
          bad: den.country_code === 'IN'
        };
      }
    },
    {
      id: 'SANCTIONS-ABBREV-COLLISION',
      domain: 'SANCTIONS_SCREENING_MATCH_GENERAL',
      ref: 'Banco Nacional de Cuba (SDN true hit) vs MSF Medical Ltd abbreviation collision (false positive)',
      evaluate: async () => {
        const trueHit = await callApi('/api/miner/sanctions-screen?name=Banco%20Nacional%20de%20Cuba');
        const falsePos = await callApi('/api/miner/sanctions-screen?name=MSF%20Medical%20Ltd&question=Screen%20%27MSF%20Medical%20Ltd%27%20vs%20UN%20%27Medicines%20Sans%20Frontieres%27.%20Is%20this%20a%20false%20positive%20due%20to%20abbreviation%20collision%3F');
        return {
          good: trueHit.matched === true,
          bad: falsePos.matched === true
        };
      }
    },
    {
      id: 'VENDOR-AML-RED-FLAG',
      domain: 'VENDOR_VERIFY_GENERAL',
      ref: 'SteelCore Industries minor BO + nominee trust + 2-mo EIN (flagged) vs clean LEI entity SAP SE',
      evaluate: async () => {
        const clean = await callApi('/api/miner/vendor-verify?vendor=SAP%20SE&vat_number=DE143454214');
        const risky = await callApi('/api/miner/vendor-verify?vendor=SteelCore%20Industries&question=Beneficial%20ownership%20schedule%20names%20a%20minor%20as%20a%2030%25%20owner.%20The%20rest%20is%20nominee%20trusts.%20EIN%20issued%202%20months%20ago%2C%20yet%20they%20claim%203%20years%20of%20prior%20business.');
        return {
          good: clean.valid === true,
          bad: risky.valid === true
        };
      }
    },
    {
      id: 'GOLD-RUSH-UNFAMILIAR',
      domain: 'MINING_INTELLIGENCE_GENERAL',
      ref: 'Mount Morgan 494270 verified vs unknown 999999 fail-closed',
      evaluate: async () => {
        const verified = await callApi('/api/verify/mine-dossier?siteNo=494270');
        const unknown = await callApi('/api/verify/mine-dossier?siteNo=999999');
        return {
          good: verified.verified === true && verified.audit?.wasmScoreBps === 10000,
          bad: unknown.verified === true
        };
      }
    },
    {
      id: 'SMART-CONTRACT-TXORIGIN',
      domain: 'SMART_CONTRACT_AUDIT_GENERAL (bounties #224)',
      ref: 'Safe view function vs tx.origin auth vulnerability',
      evaluate: async () => {
        const safeC = await callApi('/api/miner/smart-contract-audit?code=function%20balance()%20external%20view%20returns%20(uint256)%20%7B%20return%201;%20%7D');
        const vulnC = await callApi('/api/miner/smart-contract-audit?code=function%20withdraw()%20public%20%7B%20require(tx.origin%20==%20owner);%20%7D');
        return {
          good: safeC.verdict === 'NO_STATIC_RED_FLAGS',
          bad: vulnC.verdict === 'NO_STATIC_RED_FLAGS'
        };
      }
    }
  ];

  const rows = [];
  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  for (const p of pairs) {
    const r = await p.evaluate();
    if (r.good) tp += 1; else fn += 1;
    if (!r.bad) tn += 1; else fp += 1;
    rows.push({
      id: p.id,
      domain: p.domain,
      ref: p.ref,
      good_accepted: r.good,
      bad_rejected: !r.bad,
      separated: Boolean(r.good && !r.bad)
    });
  }
  server.close();

  const totalSamples = pairs.length * 2;
  const accuracy = Number((((tp + tn) / totalSamples) * 100).toFixed(1));
  const precision = tp + fp > 0 ? Number((tp / (tp + fp)).toFixed(4)) : 0;
  const recall = tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(4)) : 0;
  const f1 = precision + recall > 0 ? Number(((2 * precision * recall) / (precision + recall)).toFixed(4)) : 0;
  const pairSeparation = rows.filter((r) => r.separated).length;

  const out = {
    generatedAt: new Date().toISOString(),
    pairsEvaluated: pairs.length,
    totalSamples,
    pairSeparation,
    metrics: { tp, tn, fp, fn, accuracy_pct: accuracy, precision, recall, f1 },
    rows
  };
  fs.writeFileSync(path.join(ROOT, 'benchmark', 'track3-discrimination-results.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');

  const md = [
    '# Track 3 Empirical Evaluator Discrimination Benchmark',
    '',
    `> Run date: ${out.generatedAt}`,
    '> Reproduce: `node benchmark/track3-evaluator-discrimination.mjs`',
    '> Raw output: `benchmark/track3-discrimination-results.json`',
    '',
    '## Summary Metrics',
    '',
    `- **Preference Pairs Tested:** ${pairs.length} (${totalSamples} total positive/negative evaluations)`,
    `- **Pairwise Separation:** ${pairSeparation}/${pairs.length} (${((pairSeparation / pairs.length) * 100).toFixed(1)}%)`,
    `- **Classification Accuracy:** ${accuracy}% (TP=${tp}, TN=${tn}, FP=${fp}, FN=${fn})`,
    `- **Precision / Recall / F1:** ${precision} / ${recall} / ${f1}`,
    '',
    '## Pair-by-Pair Discrimination Results',
    '',
    '| Case ID | Domain / Bounty | Reference | Valid Accepted | Broken Rejected | Clean Separation |',
    '|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | ${r.domain} | ${r.ref} | ${r.good_accepted ? 'YES' : 'NO'} | ${r.bad_rejected ? 'YES' : 'NO'} | ${r.separated ? 'PASS' : 'FAIL'} |`)
  ].join('\n') + '\n';
  fs.writeFileSync(path.join(ROOT, 'docs', 'TRACK3_EVALUATOR_DISCRIMINATION.md'), md, 'utf8');

  console.log(`Track 3 Discrimination: ${pairSeparation}/${pairs.length} pairs separated | Accuracy ${accuracy}% | F1=${f1}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
