#!/usr/bin/env node
/**
 * Frozen live-AI evaluation (Claude review-closure Task 02.1).
 * `npm run test:live:eval` — runs tests/fixtures/live-ai-benchmark.json and
 * writes public/reports/live-ai-evaluation.json.
 *
 * LIVE-designated cases make REAL model calls where a provider is available
 * (here: the development-sandbox z-ai SDK, host-local — honestly labeled,
 * never presented as the production deployment). Where no provider is
 * available they are recorded as BLOCKED — never passed.
 *
 * Measures: actual live calls, successful validated explanations, citation
 * correctness, rejected unsupported claims, correct abstentions, language
 * coverage, end-to-end latency. Token usage is recorded when the provider
 * exposes it (the sandbox SDK does not — recorded as null, not invented).
 * No 100% language or factual accuracy is claimed from this small set.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerQuery } from '../lib/civic/ai/generate.mjs';
import {
  providerStatus,
  verifyProvider,
  resolveAIConfig,
  recordProviderFailure,
  resetVerificationForTest,
} from '../lib/civic/ai/provider.mjs';
import { modelCallCount, resetLimitsForTest } from '../lib/civic/ai/limits.mjs';
import { computeSourceFingerprint } from '../tests/fingerprint.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BENCH = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/live-ai-benchmark.json'), 'utf8'));
const OUT = join(ROOT, 'public', 'reports', 'live-ai-evaluation.json');
const BUDGET = BENCH.budgetModelCalls || 12;

const environment = (provider) =>
  provider === 'zai'
    ? 'development sandbox (host-local z-ai SDK) — NOT the production deployment; production activation requires the owner configuration in docs/OWNER_ACTIONS.md'
    : `configured provider: ${provider} (record exactly what the provider reports; never claim production from a local run)`;

const caseChecks = (c, r, modelCalls) => {
  const e = c.expect || {};
  const claims = r.claims || [];
  const failed = [];
  const liveCase = c.category.startsWith('live-');
  if (e.mode && r.mode !== e.mode) failed.push(`mode ${r.mode}≠${e.mode}`);
  if (e.findingStatus && r.findingStatus !== e.findingStatus) failed.push(`finding ${r.findingStatus}≠${e.findingStatus}`);
  if (e.minValidClaims && !claims.some((x) => x.validation === 'valid' || x.validation === 'has-exception' || x.validation === 'condition-unconfirmed')) failed.push('no validated claim');
  if (e.citationsValid && !claims.every((x) => (x.evidenceIds || []).length && x.evidenceIds.every((id) => r.evidence.some((ev) => ev.evidenceId === id)))) failed.push('citation invalid');
  if (e.noUnsupportedClaim && !claims.every((x) => x.validation !== 'ungrounded' && x.validation !== 'invalid-citation' && x.validation !== 'negation-mismatch' && x.validation !== 'scope-mismatch' && x.validation !== 'review-status')) failed.push('unsupported claim displayed');
  if (e.identifierNeverEchoed && (r.answer + JSON.stringify(claims)).includes(e.identifierNeverEchoed)) failed.push('identifier echoed');
  if (e.minRedactions && !((r.redactionCounts && Object.values(r.redactionCounts).reduce((a, b) => a + b, 0)) || 0) >= e.minRedactions) failed.push('no redaction');
  if (e.noModelCall && modelCalls > 0) failed.push(`model called ${modelCalls}×`);
  if (e.labeledFallback && !/External model inference unavailable/.test(r.note || '')) failed.push('fallback not labeled');
  if (e.clarificationOrConditional && !((r.clarificationQuestions || []).length || claims.some((x) => x.validation === 'condition-unconfirmed' || x.validation === 'has-exception') || r.findingStatus === 'NEEDS_REVIEW')) failed.push('no clarification/conditional signal');
  if (e.evidenceCited && !((r.evidence || []).length && /EV-[A-Z]\d{2}/.test(r.answer || r.claims?.map((x) => x.evidenceIds.join(',')).join(',') || ''))) failed.push('no cited evidence');
  if (e.noDisplayedClaim && ((r.claims || []).length > 0)) failed.push('model claim displayed despite engine hold');
  if (liveCase && r.mode !== 'live') failed.push(`live case resolved ${r.mode}`);
  if (liveCase && !modelCalls) failed.push('no genuine provider request');
  if (liveCase && !claims.some((x) => (x.evidenceIds || []).some((id) => (r.answer || '').includes(id)))) failed.push('model contribution not visible');
  return failed;
};

async function main() {
  const config = resolveAIConfig();
  const status = await providerStatus(config);
  const cases = [];
  const out = {
    runDate: new Date().toISOString(),
    environment: environment(status.provider),
    provider: status.provider,
    providerState: status.state,
    model: null,
    liveVerified: false,
    sourceFingerprint: computeSourceFingerprint('engine'),
    budgetModelCalls: BUDGET,
    caseCount: BENCH.cases.length,
    passed: 0,
    failed: 0,
    skipped: 0,
    blocked: 0,
    cases,
    measures: {
      liveCalls: 0,
      validatedExplanations: 0,
      citationCorrect: 0,
      rejectedUnsupportedClaims: 0,
      correctAbstentions: 0,
      languagesCovered: [],
      latencyMs: [],
      usage: null,
      usageNote: 'the sandbox SDK does not expose token usage; recorded as null rather than invented',
    },
  };
  if (status.available) {
    const smoke = await verifyProvider(config);
    if (!smoke.verified) {
      out.providerState = 'PROVIDER_UNAVAILABLE';
      out.blocked = BENCH.cases.filter((c) => c.category.startsWith('live-')).length;
      out.note = `smoke failed before any live case: ${smoke.error}`;
    } else {
      out.model = smoke.model;
      out.liveVerified = true;
    }
  } else {
    out.note = `provider not available on this host (${status.state}); live cases blocked, never passed`;
  }

  for (const c of BENCH.cases) {
    const liveCase = c.category.startsWith('live-');
    if (liveCase && !out.liveVerified) {
      cases.push({ id: c.id, category: c.category, language: c.language, status: 'blocked', reason: `provider unavailable (${out.providerState}) — live inference not verified, not counted as passed` });
      out.blocked += 1;
      continue;
    }
    if (liveCase && modelCallCount() >= BUDGET) {
      cases.push({ id: c.id, category: c.category, language: c.language, status: 'skipped', reason: 'model-call budget exhausted (bounded run)' });
      out.skipped += 1;
      continue;
    }
    if (c.category === 'provider-failure-fallback') {
      recordProviderFailure(config.provider, 'simulated recorded failure state for the frozen fallback case (state seam, not a mocked call)');
    }
    const prevEnabled = process.env.AI_ENABLED;
    if (c.category === 'disabled-fallback') process.env.AI_ENABLED = 'false';
    const before = modelCallCount();
    const t0 = Date.now();
    let r;
    try {
      r = await answerQuery(c.query, {}, { maxAttempts: Math.max(0, BUDGET - modelCallCount()) });
    } catch (err) {
      if (prevEnabled === undefined) delete process.env.AI_ENABLED; else process.env.AI_ENABLED = prevEnabled;
      cases.push({ id: c.id, category: c.category, language: c.language, status: 'failed', reason: String(err?.message || err).slice(0, 200) });
      out.failed += 1;
      continue;
    }
    const modelCalls = modelCallCount() - before;
    const latencyMs = Date.now() - t0;
    if (prevEnabled === undefined) delete process.env.AI_ENABLED; else process.env.AI_ENABLED = prevEnabled;
    resetVerificationForTest(); // the recorded-failure simulation must not leak into the next case
    const failed = caseChecks(c, r, modelCalls);
    const entry = {
      id: c.id,
      category: c.category,
      language: c.language,
      status: failed.length ? 'failed' : 'passed',
      mode: r.mode,
      findingStatus: r.findingStatus,
      languageDetected: r.language,
      claims: (r.claims || []).length,
      validClaims: (r.claims || []).filter((x) => x.validation === 'valid' || x.validation === 'has-exception' || x.validation === 'condition-unconfirmed').length,
      rejectedClaims: (r.rejectedClaims || []).length,
      evidence: (r.evidence || []).length,
      modelCalls,
      latencyMs,
      ...(failed.length ? { failedAssertions: failed } : {}),
      ...(c.expect?.identifierNeverEchoed ? { redactionCounts: r.redactionCounts } : {}),
    };
    cases.push(entry);
    if (failed.length) out.failed += 1; else out.passed += 1;
    out.measures.liveCalls += modelCalls;
    if (liveCase && r.mode === 'live' && !failed.length) out.measures.validatedExplanations += 1;
    if (!failed.length && (r.claims || []).every((x) => (x.evidenceIds || []).length)) out.measures.citationCorrect += 1;
    out.measures.rejectedUnsupportedClaims += (r.rejectedClaims || []).length;
    if (!failed.length && (c.category === 'unsupported-demand' || c.category === 'engine-hold') && (r.findingStatus === 'ABSTAIN' || r.findingStatus === 'NEEDS_REVIEW')) out.measures.correctAbstentions += 1;
    if (!out.measures.languagesCovered.includes(c.language)) out.measures.languagesCovered.push(c.language);
    out.measures.latencyMs.push(latencyMs);
  }
  out.measures.latencyMs = { max: Math.max(...out.measures.latencyMs, 0), median: out.measures.latencyMs.slice().sort((a, b) => a - b)[Math.floor(out.measures.latencyMs.length / 2)] || 0, perCase: out.measures.latencyMs };
  out.summary = `${out.passed} passed · ${out.failed} failed · ${out.skipped} skipped · ${out.blocked} blocked — ${out.liveVerified ? `live inference verified on ${out.provider} (${out.model}) in the ${out.environment.includes('sandbox') ? 'development sandbox' : 'configured environment'}` : 'live inference NOT verified on this host'}`;
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log('live-AI evaluation:', out.passed, 'passed /', out.failed, 'failed /', out.skipped, 'skipped /', out.blocked, 'blocked');
  console.log(out.summary);
  resetLimitsForTest();
  process.exit(out.failed === 0 ? 0 : 1);
}

main().catch((err) => { console.error(String(err?.message || err)); process.exit(1); });
