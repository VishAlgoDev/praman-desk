#!/usr/bin/env node
/**
 * Build the final moat batch of EvalPool rows, into eval-data/verified-wave6/.
 *
 * Waves 1 to 5 stay exactly as submitted. Each builder reads a period or a page range none of them
 * touched: FX months 37 to 44 back, the Open-Meteo archive for 2024-05-01 to 2024-07-31, NVD
 * publication days 880 to 1120 back in two 120-day ranges, GLEIF pages 22 to 27, the third World
 * Bank country set against the first indicator set, and OFAC entries 2200 to 2700.
 *
 * Usage:
 *   node scripts/build-evalpool-wave6.mjs
 */
import { runWave } from './lib/evalpool-wave-runner.mjs';

runWave(6);
