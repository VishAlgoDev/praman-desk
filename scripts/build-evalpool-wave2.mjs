#!/usr/bin/env node
/**
 * Build a second batch of EvalPool rows for the six intents whose first batch drew no
 * rejection, into eval-data/verified-wave2/.
 *
 * The first batch stays exactly as submitted. Each builder reads a period or a page range the
 * first batch never touched, so the prompts cannot collide: FX months 7 to 12 back, the
 * Open-Meteo archive for April 2025, NVD publication days 130 to 250 back, GLEIF pages 3 to 5,
 * the extra country set in the World Bank WDI, and OFAC entries after the first 320.
 *
 * Usage:
 *   node scripts/build-evalpool-wave2.mjs
 */
import { runWave } from './lib/evalpool-wave-runner.mjs';

runWave(2);
