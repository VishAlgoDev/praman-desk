#!/usr/bin/env node
/**
 * Build a fifth batch of EvalPool rows for the ten intents that still drew no rejection, into
 * eval-data/verified-wave5/.
 *
 * Waves 1 to 4 stay exactly as submitted. Each builder reads a period or a page range none of them
 * touched: FX months 29 to 36 back, the Open-Meteo archive for 2024-08-01 to 2024-10-31, NVD
 * publication days 640 to 880 back in two 120-day ranges, GLEIF pages 16 to 21, the first World
 * Bank country set against the second indicator set, and OFAC entries 1500 to 2200.
 *
 * Usage:
 *   node scripts/build-evalpool-wave5.mjs
 */
import { runWave } from './lib/evalpool-wave-runner.mjs';

runWave(5);
