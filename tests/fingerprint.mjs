/**
 * Reproducible source + fixture fingerprints (v2.6.2, Prompt 09 Task 9).
 *
 * ONE canonical implementation shared by tests/evaluate.mjs (evaluation.json)
 * and scripts/browser-gates.mjs (browser-gates.json), and recomputed by
 * scripts/verify-reports.mjs — a committed report is proven to come from
 * exactly this source tree even when its gitCommit names the pre-release
 * head (tests run before the release commit).
 *
 * Scopes:
 *  - 'engine' (evaluation.json): the deterministic-engine test surface — all
 *    lib/ and tests/ sources plus frozen fixture inputs, EXCLUDING generated
 *    outputs (benchmark.json is written by the very run that produces the
 *    report).
 *  - 'app' (browser-gates.json): everything the deployed application ships —
 *    the engine set PLUS app/ routes, components/, middleware.ts and
 *    next.config.ts, because the browser suite exercises the real app.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';

function listFiles(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = dir + '/' + e.name;
    if (e.isDirectory()) listFiles(p, acc);
    else acc.push(p);
  }
  return acc;
}

export function fingerprintSources(scope = 'engine') {
  const engine = [
    ...listFiles('lib').filter((p) => /\.(mjs|ts)$/.test(p)),
    ...listFiles('tests').filter((p) => /\.mjs$/.test(p)),
    ...listFiles('tests/fixtures').filter((p) => /\.json$/.test(p) && !p.endsWith('benchmark.json')),
    ...listFiles('tests/fixtures/ocr-images').filter((p) => /\.json$/.test(p)),
  ];
  if (scope === 'app') {
    return [
      ...engine,
      ...listFiles('app').filter((p) => /\.(mjs|ts|tsx|css)$/.test(p)),
      ...listFiles('components').filter((p) => /\.(mjs|ts|tsx)$/.test(p)),
      'middleware.ts',
      'next.config.ts',
    ].sort();
  }
  return engine.sort();
}

export function computeSourceFingerprint(scope = 'engine') {
  const sources = fingerprintSources(scope);
  const h = createHash('sha256');
  for (const p of sources) h.update(p + '\0' + fs.readFileSync(p) + '\0');
  return { algorithm: 'sha256', files: sources.length, digest: h.digest('hex'), scope };
}
