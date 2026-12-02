#!/usr/bin/env node
/**
 * Pull recent Vercel runtime logs and append Devnode grader calls (logged by
 * sendJson in src/handlers.mjs) to scratch/grader-calls.jsonl, de-duplicated.
 * Hobby-plan log retention is short, so run this every ~20 minutes while grading.
 * Usage: node scripts/collect-grader-calls.mjs [sinceMinutes=40]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync, mkdirSync } from 'node:fs';

const since = `${Number(process.argv[2] || 40)}m`;
const file = new URL('../scratch/grader-calls.jsonl', import.meta.url);
mkdirSync(new URL('../scratch/', import.meta.url), { recursive: true });
const seen = new Set(existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => { try { const j = JSON.parse(l); return `${j.ts}|${j.url}`; } catch { return ''; } }) : []);
const raw = execFileSync(process.platform === 'win32' ? 'vercel.cmd' : 'vercel', ['logs', '--since', since, '--limit', '3000', '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' });
let added = 0;
for (const line of raw.split(/\r?\n/)) {
  if (!line.includes('grader_call')) continue;
  try {
    const l = JSON.parse(line);
    const msg = String(l.data?.message || l.data?.text || '');
    const m = JSON.parse(msg.slice(msg.indexOf('{')));
    m.ts = l.data?.timestamp || null;
    const key = `${m.ts}|${m.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    appendFileSync(file, `${JSON.stringify(m)}\n`);
    added++;
  } catch { /* skip non-JSON lines */ }
}
console.log(`added ${added}, total ${seen.size}`);
