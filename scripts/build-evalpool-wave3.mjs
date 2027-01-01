#!/usr/bin/env node
/**
 * Build a third batch of EvalPool rows for the six intents that still drew no rejection, into
 * eval-data/verified-wave3/.
 *
 * Waves 1 and 2 stay exactly as submitted. Each builder reads a period or a page range neither
 * earlier wave touched: FX months 13 to 20 back, the Open-Meteo archive for 2025-02-15 to
 * 2025-03-31, NVD publication days 251 to 400 back, GLEIF pages 6 to 9, the extra country set
 * against a second World Bank indicator set, and OFAC entries 640 to 1000.
 *
 * Usage:
 *   node scripts/build-evalpool-wave3.mjs
 */
import { runWave } from './lib/evalpool-wave-runner.mjs';

runWave(3);
