#!/usr/bin/env node
// Every script `npm test` runs has to be in the repository. Two suites were wired into the test
// chain while .gitignore still ignored them, so the suite passed locally and the CI checkout died
// on a missing module. This fails before the chain starts instead of inside it.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

let pass = 0;
function ok(cond, label) {
  if (!cond) { console.error(`FAIL  ${label}`); process.exit(1); }
  pass += 1;
  console.log(`PASS  ${label}`);
}

const chain = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts.test;
const referenced = [...new Set(chain.match(/scripts\/[\w./-]+\.(?:mjs|js|py)/g) || [])];

let tracked = null;
try {
  tracked = new Set(execFileSync('git', ['ls-files', 'scripts'], { encoding: 'utf8' }).split('\n').filter(Boolean));
} catch {
  console.log('SKIP  not a git checkout, so tracked-file membership cannot be checked');
}

ok(referenced.length >= 25, `the test chain references its scripts (${referenced.length})`);
for (const file of referenced) {
  ok(existsSync(new URL(`../${file}`, import.meta.url)), `${file} exists`);
  if (tracked) ok(tracked.has(file), `${file} is committed, so a clean checkout can run it`);
}

console.log(`\n${pass}/${pass} test manifest checks passed`);
