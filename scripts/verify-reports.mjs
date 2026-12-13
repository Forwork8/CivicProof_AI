#!/usr/bin/env node
/**
 * Report-source equivalence verifier (v2.6.2, Prompt 09 Task 9).
 *
 * A committed test report legitimately postdates the evaluated source
 * revision — `npm test` runs BEFORE the release commit, so
 * evaluation.json's gitCommit names the previous head and gitDirty is true.
 * That is not evidence tampering; the PROOF that a committed report was
 * produced from exactly this source is the sourceFingerprint digest embedded
 * in the report (tests/fingerprint.mjs is the ONE canonical computation),
 * which this script recomputes.
 *
 * Run AFTER `npm test` and after the browser gates: exit 0 means every
 * present artifact's fingerprint matches the current tree.
 *
 * Checked artifacts: public/reports/evaluation.json, browser-gates.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeSourceFingerprint } from '../tests/fingerprint.mjs';

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const ENGINE = computeSourceFingerprint('engine');
const APP = computeSourceFingerprint('app');
let failures = 0;

for (const [artifact, expected] of [
  ['public/reports/evaluation.json', ENGINE],
  ['public/reports/browser-gates.json', APP],
]) {
  if (!fs.existsSync(artifact)) {
    console.log('SKIP', artifact, '(not present)');
    continue;
  }
  const report = JSON.parse(fs.readFileSync(artifact, 'utf8'));
  const fp = report.sourceFingerprint;
  if (!fp?.digest) {
    console.log('FAIL', artifact, '— no sourceFingerprint embedded');
    failures += 1;
    continue;
  }
  const match = fp.digest === expected.digest && fp.files === expected.files;
  console.log(match ? 'PASS' : 'FAIL', artifact, `(${fp.files} files, scope ${fp.scope || 'engine'}, ${fp.digest.slice(0, 12)}…, gitCommit ${report.gitCommit || 'n/a'}, gitDirty ${report.gitDirty})`);
  if (!match) {
    failures += 1;
    console.log('     expected:', expected.files, 'files,', expected.digest.slice(0, 12) + '…');
  }
}

if (failures) {
  console.error(failures + ' artifact(s) do not match the current source tree — regenerate them (npm test / browser gates).');
  process.exit(1);
}
console.log('All present artifacts match the current source tree.');
