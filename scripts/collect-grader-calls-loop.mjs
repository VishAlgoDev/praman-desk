#!/usr/bin/env node
// Run collect-grader-calls.mjs every 15 minutes (Vercel Hobby keeps runtime logs ~1 h).
import { execFileSync } from 'node:child_process';
for (;;) {
  try { console.log(new Date().toISOString(), execFileSync(process.execPath, ['scripts/collect-grader-calls.mjs', '50'], { encoding: 'utf8' }).trim()); }
  catch (e) { console.log(new Date().toISOString(), 'collect failed', e.message.slice(0, 200)); }
  await new Promise(r => setTimeout(r, 15 * 60 * 1000));
}
