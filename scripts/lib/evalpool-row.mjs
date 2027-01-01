/**
 * Shared shape for EvalPool rows that are built from a fetched record.
 *
 * A row is only worth what its provenance can prove, so every builder records where the answer
 * came from, when it was read, and a hash of the exact payload. Nothing here composes prose from
 * anything but the record it was handed.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const sha256 = (value) => createHash('sha256')
  .update(typeof value === 'string' ? value : JSON.stringify(value))
  .digest('hex');

export const iso = (d = new Date()) => d.toISOString();

export const preferenceRow = ({ intent, prompt, chosen, rejected, provenance }) => ({
  intent,
  prompt,
  chosen,
  rejected,
  label_kind: 'preference_pair',
  provenance
});

const normalize = (prompt) => String(prompt || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Prompts already on disk, so a rebuild never re-submits a row that is already in the pool. */
export function promptsOnDisk(files) {
  const seen = new Map();
  for (const file of files) {
    if (!existsSync(file)) continue;
    for (const [i, line] of readFileSync(file, 'utf8').split('\n').entries()) {
      if (!line.trim()) continue;
      try {
        seen.set(normalize(JSON.parse(line).prompt), `${file}:${i + 1}`);
      } catch {}
    }
  }
  return seen;
}

/** Drops rows whose prompt already appears on disk or earlier in this batch. */
export function dedupe(rows, seen) {
  const kept = [];
  const dropped = [];
  for (const row of rows) {
    const key = normalize(row.prompt);
    if (seen.has(key)) dropped.push({ prompt: row.prompt, duplicateOf: seen.get(key) });
    else {
      seen.set(key, 'this batch');
      kept.push(row);
    }
  }
  return { kept, dropped };
}

export function writeRows(out, rows) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
}

export const BATCH_DIRS = ['eval-data/verified', 'eval-data/verified-wave2', 'eval-data/verified-wave3', 'eval-data/verified-wave4', 'eval-data/verified-wave5', 'eval-data/verified-wave6'];

/** Every committed batch, so a builder can avoid a prompt that already exists anywhere. */
export function verifiedFiles(dir = 'eval-data/verified') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().map((f) => `${dir}/${f}`);
}

/** Rows from every batch on disk, which is what a new batch has to stay disjoint from. */
export function allVerifiedFiles(dirs = BATCH_DIRS) {
  return dirs.flatMap((dir) => verifiedFiles(dir));
}

export function arg(name, fallback) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}
