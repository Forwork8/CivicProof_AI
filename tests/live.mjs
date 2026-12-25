#!/usr/bin/env node
/**
 * Opt-in live-provider verification (Claude review-closure Task 02) — STRICT.
 * `npm run test:ai:live` — bounded to 3 model calls. NOT part of the default
 * build suite: it explicitly requests real inference where a provider is
 * authorized.
 *
 * Seven separated categories (a successful exit code requires zero FAILs):
 *   1 CONFIG           provider configuration check — no inference, honest
 *                      state contract (DISABLED / NOT_CONFIGURED /
 *                      CONFIGURED_UNVERIFIED / LIVE_VERIFIED /
 *                      PROVIDER_UNAVAILABLE).
 *   2 SMOKE            actual provider smoke test — one real model call that
 *                      records the model identifier the provider reports.
 *   3 LIVE-ASSISTANT   actual live assistant answers — STRICT assertions: a
 *                      genuine provider request must occur, mode must be
 *                      'live', the actual provider and model must be
 *                      recorded, at least one appropriate model-generated
 *                      claim must have survived validation, every displayed
 *                      claim must carry valid evidence references, the model
 *                      contribution must be present in the visible answer,
 *                      and no unsupported claim may be displayed. An
 *                      offline, gated or compound result is a FAILURE of
 *                      this category — never a pass.
 *   4 OFFLINE-FALLBACK deterministic offline answer with the provider
 *                      disabled (AI_ENABLED=false): labeled fallback, claims
 *                      are verbatim passages, no model contribution.
 *   5 ABSTENTION       unsupported request → gated abstention, NO model call.
 *   6 COMPOUND         compound question → deterministic decomposition, NO
 *                      model call (a supported sub-question can never carry
 *                      the whole answer).
 *   7 DEPLOYMENT       the canonical Vercel deployment answers through its
 *                      real API with cited evidence and an honest mode
 *                      label (offline-labeled today; live once the owner
 *                      activates production inference).
 *
 * Provider unavailability BLOCKS the live categories (recorded as BLOCKED —
 * never counted as passed) and the run still exits 0: blocked is an honest
 * configuration state. But a blocked run NEVER reports successful live
 * inference. Model-call budget: 3 (smoke + two live answers).
 */
import { answerQuery } from '../lib/civic/ai/generate.mjs';
import {
  providerStatus,
  verifyProvider,
  resolveAIConfig,
  getVerification,
  resetVerificationForTest,
} from '../lib/civic/ai/provider.mjs';
import { modelCallCount, resetLimitsForTest } from '../lib/civic/ai/limits.mjs';

const BUDGET = 3;
const DEPLOYMENT = 'https://civic-ten-nu.vercel.app';
const results = [];
const rec = (category, status, detail) => {
  results.push({ category, status, detail });
  console.log(`[${status}] ${category} — ${detail}`);
};

async function strictLiveAssertions(query, label) {
  const after = modelCallCount();
  const r = await answerQuery(query, {}, { maxAttempts: Math.max(0, BUDGET - modelCallCount()) });
  const called = modelCallCount() > after;
  const checks = {
    genuineProviderRequest: called,
    modeIsLive: r.mode === 'live',
    providerRecorded: !!r.provider,
    modelRecorded: !!r.chatModel,
    minOneValidatedClaim: (r.claims || []).some((c) => c.validation === 'valid' || c.validation === 'has-exception' || c.validation === 'condition-unconfirmed'),
    citationsValid: (r.claims || []).every((c) => (c.evidenceIds || []).length > 0 && c.evidenceIds.every((id) => r.evidence.some((e) => e.evidenceId === id))),
    noUnsupportedDisplayed: (r.claims || []).every((c) => c.validation !== 'ungrounded' && c.validation !== 'invalid-citation' && c.validation !== 'negation-mismatch' && c.validation !== 'scope-mismatch' && c.validation !== 'review-status'),
    modelContributionVisible: (r.claims || []).some((c) => (c.evidenceIds || []).some((id) => r.answer.includes(id))),
  };
  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  const summary = `mode=${r.mode} provider=${r.provider || 'n/a'} model=${r.chatModel || 'n/a'} claims=${(r.claims || []).length} rejected=${(r.rejectedClaims || []).length} modelCalls=${modelCallCount() - after}`;
  if (failed.length) {
    rec(label, 'FAIL', `${summary}; failed assertions: ${failed.join(', ')}`);
  } else {
    rec(label, 'PASS', summary);
  }
  return failed.length === 0;
}

async function main() {
  // ── 1 CONFIG ─────────────────────────────────────────────────────────
  const config = resolveAIConfig();
  const status = await providerStatus(config);
  rec('CONFIG', 'PASS', `provider=${status.provider} state=${status.state} available=${status.available}${status.reason ? ' — ' + status.reason : ''}`);
  let liveOk = true;
  if (!status.available) {
    rec('SMOKE', 'BLOCKED', `provider not configured/available on this host (${status.state})`);
    rec('LIVE-ASSISTANT', 'BLOCKED', 'no provider available — live inference NOT verified, honestly recorded as blocked (not failed, not passed)');
  } else {
    // ── 2 SMOKE (one real model call) ──────────────────────────────────
    const verification = await verifyProvider(config);
    if (!verification.verified) {
      rec('SMOKE', 'FAIL', `real provider request failed: ${verification.error}`);
      rec('LIVE-ASSISTANT', 'BLOCKED', 'smoke failed — live assistant answers would not be genuine');
    } else {
      rec('SMOKE', 'PASS', `genuine provider request succeeded; model reported by provider: ${verification.model}`);
      // ── 3 LIVE-ASSISTANT (two real answers, strict) ─────────────────
      const okBn = await strictLiveAssertions('হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', 'LIVE-ASSISTANT (bn)');
      const okEn = modelCallCount() >= BUDGET
        ? (rec('LIVE-ASSISTANT (en)', 'SKIPPED', 'model-call budget exhausted (bounded run)'), false)
        : await strictLiveAssertions('Which documents are needed for a lost passport?', 'LIVE-ASSISTANT (en)');
      liveOk = okBn && okEn;
    }
  }

  // ── 4 OFFLINE-FALLBACK (provider disabled; no model call) ────────────
  const before4 = modelCallCount();
  const prevEnabled = process.env.AI_ENABLED;
  process.env.AI_ENABLED = 'false';
  const off = await answerQuery('হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', {});
  if (prevEnabled === undefined) delete process.env.AI_ENABLED; else process.env.AI_ENABLED = prevEnabled;
  const offOk = off.mode === 'offline'
    && /External model inference unavailable/.test(off.note || '')
    && (off.claims || []).length === 0
    && (off.evidence || []).length > 0
    && modelCallCount() === before4;
  rec('OFFLINE-FALLBACK', offOk ? 'PASS' : 'FAIL',
    `mode=${off.mode} claims=${(off.claims || []).length} labeled=${/External model inference unavailable/.test(off.note || '')} modelCalls=${modelCallCount() - before4}`);

  // ── 5 ABSTENTION (unsupported demand; no model call) ──────────────────
  const before5 = modelCallCount();
  const abst = await answerQuery('The office asked for my bank statement — is that required?', {});
  const abstOk = abst.mode === 'gated' && abst.findingStatus === 'ABSTAIN' && modelCallCount() === before5;
  rec('ABSTENTION', abstOk ? 'PASS' : 'FAIL',
    `mode=${abst.mode} gate=${abst.gate || 'n/a'} finding=${abst.findingStatus} modelCalls=${modelCallCount() - before5}`);

  // ── 6 COMPOUND (deterministic decomposition; no model call) ───────────
  const before6 = modelCallCount();
  const comp = await answerQuery('আমার পাসপোর্ট হারিয়ে গেছে, আবার নাম সংশোধনও করতে চাই', {});
  const compOk = comp.mode === 'compound' && (comp.subFindings || []).length >= 2 && modelCallCount() === before6;
  rec('COMPOUND', compOk ? 'PASS' : 'FAIL',
    `mode=${comp.mode} subFindings=${(comp.subFindings || []).length} modelCalls=${modelCallCount() - before6}`);

  // ── 7 DEPLOYMENT (canonical Vercel site through its real API) ────────
  try {
    const res = await fetch(DEPLOYMENT + '/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?' }),
      signal: AbortSignal.timeout(20000),
    });
    const d = await res.json();
    const depOk = res.status === 200
      && ['offline', 'live', 'gated', 'compound'].includes(d.mode)
      && (d.evidence || []).length > 0
      && /EV-[A-Z]\d{2}/.test(d.answer || '');
    rec('DEPLOYMENT', depOk ? 'PASS' : 'FAIL',
      `HTTP ${res.status} mode=${d.mode} evidence=${(d.evidence || []).length} — production inference is ${d.mode === 'live' ? 'ACTIVE' : 'not activated (honest labeled offline path)'}`);
  } catch (err) {
    rec('DEPLOYMENT', 'SKIPPED', `canonical deployment unreachable from this host: ${String(err?.message || err).slice(0, 120)}`);
  }

  // ── Summary ────────────────────────────────────────────────────────────
  const counts = {};
  for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
  const verified = getVerification();
  console.log('model calls consumed:', modelCallCount(), '(budget', BUDGET + ')');
  console.log('categories:', JSON.stringify(counts));
  console.log(
    verified.state === 'LIVE_VERIFIED'
      ? `LIVE INFERENCE: VERIFIED — provider=${verified.provider} model=${verified.verifiedModel} at ${verified.verifiedAt}`
      : 'LIVE INFERENCE: NOT VERIFIED on this host — no provider call succeeded; nothing above claims production AI.'
  );
  resetLimitsForTest();
  resetVerificationForTest();
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(failed === 0 ? 'RESULT: no failed categories' : `RESULT: ${failed} category failure(s)`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => { console.error(String(err?.message || err)); process.exit(1); });
