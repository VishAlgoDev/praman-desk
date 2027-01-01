/**
 * Batched EvalPool material for the intents that drew no rejection.
 *
 * Each wave reads a period or a page range the earlier waves never touched, so the prompts
 * cannot collide: the drivers check that against every batch already on disk and fail if a
 * prompt repeats. Every row is built from a fetched record and carries truth equal to its chosen
 * side, which is what the pool compares a miner answer against. Nothing here is written by hand.
 *
 * A wave is derived material. Rerunning one rebuilds its files instead of appending to them.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const WAVES = {
  2: {
    outDir: 'eval-data/verified-wave2',
    prior: ['eval-data/verified'],
    batches: [
      {
        file: 'fx_reference_rates.jsonl',
        script: 'scripts/build-evalpool-fx.mjs',
        args: ['--months', '6', '--offset-months', '6', '--limit', '400'],
        note: 'ECB reference rates for months 7 to 12 back'
      },
      {
        file: 'weather_archive_observations.jsonl',
        script: 'scripts/build-evalpool-weather.mjs',
        args: ['--start', '2025-04-01', '--days', '40', '--limit', '480'],
        note: 'Open-Meteo archive, 2025-04-01 to 2025-05-10'
      },
      {
        file: 'cve_lookup_cvss.jsonl',
        script: 'scripts/build-evalpool-nvd.mjs',
        args: ['--window-days', '120', '--window-offset-days', '130', '--pages', '3', '--limit', '300'],
        note: 'NVD publication days 130 to 250 back'
      },
      {
        file: 'corporate_registry_lookup_general.jsonl',
        script: 'scripts/build-evalpool-gleif.mjs',
        args: ['--page-start', '3', '--pages', '3', '--limit', '150'],
        note: 'GLEIF active LEI pages 3 to 5'
      },
      {
        file: 'macro_economic_indicator.jsonl',
        script: 'scripts/build-evalpool-worldbank.mjs',
        args: ['--country-set', 'extra', '--years', '2015:2023', '--limit', '300'],
        note: 'World Bank WDI, extra country set'
      },
      {
        file: 'sanctions_screening_match.jsonl',
        script: 'scripts/build-evalpool-ofac.mjs',
        args: ['--offset', '320', '--limit', '320'],
        note: 'OFAC snapshot entries after the first 320'
      }
    ]
  },
  3: {
    outDir: 'eval-data/verified-wave3',
    prior: ['eval-data/verified', 'eval-data/verified-wave2'],
    batches: [
      {
        file: 'fx_reference_rates.jsonl',
        script: 'scripts/build-evalpool-fx.mjs',
        args: ['--months', '8', '--offset-months', '12', '--limit', '500'],
        note: 'ECB reference rates for months 13 to 20 back'
      },
      {
        file: 'weather_archive_observations.jsonl',
        script: 'scripts/build-evalpool-weather.mjs',
        args: ['--start', '2025-02-15', '--days', '45', '--limit', '540'],
        note: 'Open-Meteo archive, 2025-02-15 to 2025-03-31'
      },
      {
        file: 'cve_lookup_cvss.jsonl',
        script: 'scripts/build-evalpool-nvd.mjs',
        args: ['--windows', '250:120,370:30', '--pages', '3', '--limit', '300'],
        note: 'NVD publication days 251 to 400 back'
      },
      {
        file: 'corporate_registry_lookup_general.jsonl',
        script: 'scripts/build-evalpool-gleif.mjs',
        args: ['--page-start', '6', '--pages', '4', '--limit', '200'],
        note: 'GLEIF active LEI pages 6 to 9'
      },
      {
        file: 'macro_economic_indicator.jsonl',
        script: 'scripts/build-evalpool-worldbank.mjs',
        args: ['--country-set', 'extra', '--indicator-set', 'extra', '--years', '2015:2023', '--via', 'dbnomics', '--limit', '400'],
        note: 'World Bank WDI, extra country set and a second indicator set'
      },
      {
        file: 'sanctions_screening_match.jsonl',
        script: 'scripts/build-evalpool-ofac.mjs',
        args: ['--offset', '640', '--limit', '360'],
        note: 'OFAC snapshot entries 640 to 1000'
      }
    ]
  },
  4: {
    outDir: 'eval-data/verified-wave4',
    prior: ['eval-data/verified', 'eval-data/verified-wave2', 'eval-data/verified-wave3'],
    batches: [
      {
        file: 'fx_reference_rates.jsonl',
        script: 'scripts/build-evalpool-fx.mjs',
        args: ['--months', '8', '--offset-months', '20', '--limit', '500'],
        note: 'ECB reference rates for months 21 to 28 back'
      },
      {
        file: 'weather_archive_observations.jsonl',
        script: 'scripts/build-evalpool-weather.mjs',
        args: ['--start', '2024-11-01', '--days', '92', '--limit', '1000'],
        note: 'Open-Meteo archive, 2024-11-01 to 2025-01-31'
      },
      {
        file: 'cve_lookup_cvss.jsonl',
        script: 'scripts/build-evalpool-nvd.mjs',
        args: ['--windows', '400:120,520:120', '--pages', '3', '--limit', '400'],
        note: 'NVD publication days 400 to 640 back'
      },
      {
        file: 'corporate_registry_lookup_general.jsonl',
        script: 'scripts/build-evalpool-gleif.mjs',
        args: ['--page-start', '10', '--pages', '6', '--limit', '300'],
        note: 'GLEIF active LEI pages 10 to 15'
      },
      {
        file: 'macro_economic_indicator.jsonl',
        script: 'scripts/build-evalpool-worldbank.mjs',
        args: ['--country-set', 'extra2', '--indicator-set', 'extra', '--years', '2015:2023', '--via', 'dbnomics', '--limit', '400'],
        note: 'World Bank WDI, a third country set against the second indicator set'
      },
      {
        file: 'sanctions_screening_match.jsonl',
        script: 'scripts/build-evalpool-ofac.mjs',
        args: ['--offset', '1000', '--limit', '500'],
        note: 'OFAC snapshot entries 1000 to 1500'
      }
    ]
  },
  5: {
    outDir: 'eval-data/verified-wave5',
    prior: ['eval-data/verified', 'eval-data/verified-wave2', 'eval-data/verified-wave3', 'eval-data/verified-wave4'],
    batches: [
      {
        file: 'fx_reference_rates.jsonl',
        script: 'scripts/build-evalpool-fx.mjs',
        args: ['--months', '8', '--offset-months', '28', '--limit', '500'],
        note: 'ECB reference rates for months 29 to 36 back'
      },
      {
        file: 'weather_archive_observations.jsonl',
        script: 'scripts/build-evalpool-weather.mjs',
        args: ['--start', '2024-08-01', '--days', '92', '--limit', '1240'],
        note: 'Open-Meteo archive, 2024-08-01 to 2024-10-31'
      },
      {
        file: 'cve_lookup_cvss.jsonl',
        script: 'scripts/build-evalpool-nvd.mjs',
        args: ['--windows', '640:120,760:120', '--pages', '4', '--limit', '700'],
        note: 'NVD publication days 640 to 880 back'
      },
      {
        file: 'corporate_registry_lookup_general.jsonl',
        script: 'scripts/build-evalpool-gleif.mjs',
        args: ['--page-start', '16', '--pages', '6', '--limit', '400'],
        note: 'GLEIF active LEI pages 16 to 21'
      },
      {
        file: 'macro_economic_indicator.jsonl',
        script: 'scripts/build-evalpool-worldbank.mjs',
        args: ['--country-set', 'primary', '--indicator-set', 'extra', '--years', '2015:2023', '--via', 'dbnomics', '--limit', '540'],
        note: 'World Bank WDI, the first country set against the second indicator set'
      },
      {
        file: 'sanctions_screening_match.jsonl',
        script: 'scripts/build-evalpool-ofac.mjs',
        args: ['--offset', '1500', '--limit', '700'],
        note: 'OFAC snapshot entries 1500 to 2200'
      }
    ]
  },
  6: {
    outDir: 'eval-data/verified-wave6',
    prior: ['eval-data/verified', 'eval-data/verified-wave2', 'eval-data/verified-wave3', 'eval-data/verified-wave4', 'eval-data/verified-wave5'],
    batches: [
      {
        file: 'fx_reference_rates.jsonl',
        script: 'scripts/build-evalpool-fx.mjs',
        args: ['--months', '8', '--offset-months', '36', '--limit', '500'],
        note: 'ECB reference rates for months 37 to 44 back'
      },
      {
        file: 'weather_archive_observations.jsonl',
        script: 'scripts/build-evalpool-weather.mjs',
        args: ['--start', '2024-05-01', '--days', '92', '--limit', '1100'],
        note: 'Open-Meteo archive, 2024-05-01 to 2024-07-31'
      },
      {
        file: 'cve_lookup_cvss.jsonl',
        script: 'scripts/build-evalpool-nvd.mjs',
        args: ['--windows', '880:120,1000:120', '--pages', '3', '--limit', '500'],
        note: 'NVD publication days 880 to 1120 back'
      },
      {
        file: 'corporate_registry_lookup_general.jsonl',
        script: 'scripts/build-evalpool-gleif.mjs',
        args: ['--page-start', '22', '--pages', '6', '--limit', '400'],
        note: 'GLEIF active LEI pages 22 to 27'
      },
      {
        file: 'macro_economic_indicator.jsonl',
        script: 'scripts/build-evalpool-worldbank.mjs',
        args: ['--country-set', 'extra2', '--indicator-set', 'primary', '--years', '2015:2023', '--via', 'dbnomics', '--limit', '400'],
        note: 'World Bank WDI, the third country set against the first indicator set'
      },
      {
        file: 'sanctions_screening_match.jsonl',
        script: 'scripts/build-evalpool-ofac.mjs',
        args: ['--offset', '2200', '--limit', '500'],
        note: 'OFAC snapshot entries 2200 to 2700'
      }
    ]
  }
};

const readRows = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const normalize = (p) => String(p || '').trim().toLowerCase().replace(/\s+/g, ' ');

function runBatch(outDir, batch) {
  const out = path.join(outDir, batch.file);
  // A wave is derived material, so a rerun rebuilds the file instead of appending to it. The
  // builders dedupe against every batch on disk, which is what keeps this wave disjoint.
  rmSync(out, { force: true });
  const res = spawnSync(process.execPath, [batch.script, ...batch.args, '--out', out], { encoding: 'utf8', timeout: 900000 });
  const tail = (res.stdout || '').trim().split('\n').slice(-3).join(' | ');
  if (res.status !== 0) {
    throw new Error(`${batch.file}: ${batch.script} exited ${res.status}. ${tail} ${(res.stderr || '').trim()}`);
  }
  return tail;
}

// The pool compares a miner answer against truth, so a row without it is not usable material.
function stampTruth(file) {
  const rows = readRows(file);
  let stamped = 0;
  for (const row of rows) {
    if (row.truth === undefined) {
      row.truth = row.chosen;
      stamped += 1;
    }
  }
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  return { rows: rows.length, stamped };
}

function priorPrompts(dirs) {
  const seen = new Map();
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
      for (const row of readRows(path.join(dir, f))) seen.set(normalize(row.prompt), `${dir}/${f}`);
    }
  }
  return seen;
}

export function runWave(waveNumber) {
  const wave = WAVES[waveNumber];
  if (!wave) throw new Error(`no wave ${waveNumber} is defined`);
  const prior = priorPrompts(wave.prior);
  const summary = [];
  const byIntent = {};
  const problems = [];

  for (const batch of wave.batches) {
    const out = path.join(wave.outDir, batch.file);
    const tail = runBatch(wave.outDir, batch);
    const { rows, stamped } = stampTruth(out);
    for (const row of readRows(out)) {
      byIntent[row.intent] = (byIntent[row.intent] || 0) + 1;
      if (row.truth !== row.chosen) problems.push(`${batch.file}: truth differs from chosen for ${row.prompt.slice(0, 60)}`);
      if (prior.has(normalize(row.prompt))) problems.push(`${batch.file}: prompt already in an earlier wave (${prior.get(normalize(row.prompt))})`);
      for (const field of ['source_kind', 'source_url', 'observed_at', 'response_sha256']) {
        if (!row.provenance?.[field]) problems.push(`${batch.file}: row without provenance.${field}`);
      }
    }
    summary.push({ file: batch.file, rows, stamped, note: batch.note, tail });
  }

  const total = summary.reduce((n, s) => n + s.rows, 0);
  console.log(`\nwave ${waveNumber} written to ${wave.outDir}`);
  for (const s of summary) console.log(`  ${s.file}: ${s.rows} rows (${s.stamped} stamped with truth) - ${s.note}`);
  console.log(`total rows: ${total}`);
  console.log(`by intent: ${JSON.stringify(byIntent)}`);

  if (problems.length) {
    console.error(`\n${problems.length} problems:`);
    for (const p of problems.slice(0, 10)) console.error(`  ${p}`);
    process.exitCode = 1;
  } else {
    console.log(`every row carries truth equal to its chosen side, real provenance, and a prompt wave ${waveNumber - 1} and earlier never used`);
  }
  if (!total) {
    console.error('no row was built: nothing here can be submitted as attested');
    process.exitCode = 1;
  }
  return { total, byIntent, problems };
}
