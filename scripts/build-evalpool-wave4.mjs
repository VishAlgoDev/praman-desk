#!/usr/bin/env node
/**
 * Build a fourth batch of EvalPool rows for the six intents that still drew no rejection, into
 * eval-data/verified-wave4/.
 *
 * Waves 1 to 3 stay exactly as submitted. Each builder reads a period or a page range none of
 * them touched: FX months 21 to 28 back, the Open-Meteo archive for 2024-11-01 to 2025-01-31,
 * NVD publication days 400 to 640 back in two 120-day ranges, GLEIF pages 10 to 15, a third
 * World Bank country set against the second indicator set, and OFAC entries 1000 to 1500.
 *
 * Usage:
 *   node scripts/build-evalpool-wave4.mjs
 */
import { runWave } from './lib/evalpool-wave-runner.mjs';

runWave(4);
