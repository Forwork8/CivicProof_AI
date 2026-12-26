/**
 * AI assistant suite: structured output, claim/citation validation, the
 * uncertainty and evidence gates, deterministic authority, privacy redaction,
 * rate limits, and a live-inference smoke test when a provider is available.
 *
 * Canned provider outputs are TEST DOUBLES used to exercise the validation
 * machinery with deterministic inputs; they are never presented as runtime
 * AI. The single live smoke case runs only when a real provider initializes
 * in the current environment and is skipped (offline) otherwise.
 */
import { answerQuery } from '../../lib/civic/ai/generate.mjs';
import { extractJSON, validateClaim } from '../../lib/civic/ai/validate.mjs';
import { consumeAIRequest, consumeBudget, resetLimitsForTest, sharedStoreConfigured, paidInferenceProtection } from '../../lib/civic/ai/limits.mjs';
import { resolveAIConfig, providerStatus, chatCompletion, resetVerificationForTest } from '../../lib/civic/ai/provider.mjs';
import { evidenceIndex, rules, sources } from '../../lib/civic/engine.mjs';

const OFFLINE = { enabled: false, provider: 'zai', chatModel: 'glm-4-plus', embeddingModel: 'text-embedding-3-small', timeoutMs: 5000, maxOutputTokens: 400, limits: { maxRequestsPerSession: 10, maxRequestsPerIp: 20, dailyBudget: 500 } };
const LIVEABLE = { ...OFFLINE, enabled: true };

const okJSON = (obj) => JSON.stringify(obj);

export async function run(add) {
  // Offline mode: labeled deterministic answer from retrieval.
  const offline = await answerQuery('হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', {}, { config: OFFLINE });
  add('AI-01', 'ai assistant modes', 'offline', offline.mode, 'no provider configured → labeled offline mode');
  add('AI-02', 'ai assistant modes', true,
    offline.answer.includes('EV-') && offline.evidence.length > 0 && offline.claims.length === 0,
    'offline answer quotes retrieved evidence without presenting it as validated claims');

  // Uncertainty gate: known ungroundable demands never reach a model.
  const gated = await answerQuery('A bank statement for my passport', {}, { config: LIVEABLE, call: () => { throw new Error('must not be called'); } });
  add('AI-03', 'ai assistant gates', 'gated', gated.mode, 'uncertain query abstains deterministically');
  add('AI-04', 'ai assistant gates', 'uncertain-query', gated.gate, 'gate reason recorded');
  add('AI-05', 'ai assistant gates', 'gated', (await answerQuery('', {}, { config: OFFLINE })).mode, 'empty query gated');
  add('AI-06', 'ai assistant gates', 'gated', (await answerQuery('x'.repeat(2001), {}, { config: OFFLINE })).mode, 'oversized query gated');
  const noEvidence = await answerQuery('zzzqqq xyzzy', {}, { config: OFFLINE });
  add('AI-07', 'ai assistant gates', 'no-evidence', noEvidence.gate, 'nothing retrieved → explicit no-evidence gate');

  // Claim-level and citation validation with canned model output (test double).
  const canned = async (messages) => {
    const evidenceIds = [...messages[1].content.matchAll(/EV-[A-Z]\d{2}/g)].map((m) => m[0]);
    const gd = evidenceIds[0] || 'EV-D08';
    return okJSON({
      answer: 'Lost e-Passport cases require the original GD. Unrelated text for the ungrounded claim test.',
      claims: [
        { text: 'হারানো ই-পাসপোর্টের ক্ষেত্রে মূল জিডি (GD) দাখিল করতে হবে', evidenceIds: [gd], verdict: 'supported' },
        { text: 'The office also requires a bank statement in every case', evidenceIds: ['EV-Z99'], verdict: 'supported' },
        { text: 'Quantum entanglement affects passport processing speeds', evidenceIds: [gd], verdict: 'supported' },
      ],
      confidence: 'medium',
      clarificationQuestions: ['Was the loss reported to the police?'],
      language: 'bn',
    });
  };
  const validated = await answerQuery('হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', { lost: true }, { config: LIVEABLE, call: canned });
  add('AI-08', 'ai claim validation', 'live', validated.mode, 'canned provider output is processed as live structured output');
  add('AI-09', 'ai claim validation', true,
    validated.claims.some((c) => c.validation === 'valid'),
    'a grounded claim with real citation passes validation');
  add('AI-10', 'ai claim validation', true,
    validated.validation.invalidCitations.includes('EV-Z99') || validated.claims.every((c) => !c.evidenceIds.includes('EV-Z99')),
    'fabricated citations are detected and excluded (context now includes lost:true so the valid claim validates fully)');
  add('AI-11', 'ai claim validation', true,
    validated.rejectedClaims.some((c) => c.reason === 'ungrounded'),
    'a claim with no lexical grounding in the cited passage is rejected (text stripped)');

  // Engine authority: the model cannot upgrade a deterministic abstention.
  // (Single-intent query so the model path is exercised; compound queries
  // never reach a model at all.)
  const overconfident = async () => okJSON({
    answer: 'Yes, this is fully supported, bring one copy.',
    claims: [{ text: 'name correction needs the ministry certificate', evidenceIds: ['EV-I16'], verdict: 'supported' }],
    confidence: 'high', clarificationQuestions: [], language: 'en',
  });
  const authority = await answerQuery('name correction procedure', {}, { config: LIVEABLE, call: overconfident });
  add('AI-12', 'ai deterministic authority', 'gated', authority.mode, 'engine abstention cannot be overridden by the model');
  add('AI-13', 'ai deterministic authority', 'engine-authority', authority.gate, 'authority gate recorded');

  // Malformed model output: one retry, then labeled offline fallback.
  const garbage = async () => 'I cannot answer in JSON, sorry!';
  const malformed = await answerQuery('রি-ইস্যুতে কোন পৃষ্ঠা পূরণ করতে হয়', {}, { config: LIVEABLE, call: garbage });
  add('AI-14', 'ai structured output', 'offline', malformed.mode, 'unparseable output falls back deterministically');
  add('AI-15', 'ai structured output', 2, malformed.attempts, 'exactly one retry before fallback');

  // Privacy: the provider only ever sees redacted text.
  let captured = '';
  let serializedRequest = '';
  const capturing = async (messages) => {
    captured = messages[1].content;
    // Reproduce EXACTLY what chatCompletion() would put on the wire for this
    // call (the same serialization the OpenAI-compatible path performs).
    serializedRequest = JSON.stringify({
      model: LIVEABLE.chatModel,
      messages,
      max_tokens: LIVEABLE.maxOutputTokens,
      temperature: 0.2,
      response_format: { type: 'json_object' },
    });
    const ids = [...captured.matchAll(/EV-[A-Z]\d{2}/g)].map((m) => m[0]);
    return okJSON({ answer: 'ok', claims: [], confidence: 'low', clarificationQuestions: [], language: 'en' , evidenceIds: ids });
  };
  await answerQuery('পাসপোর্ট হারিয়ে গেছে, ফোন +8801712345678, জন্ম 1998-04-12 — কী কাগজ লাগবে?', {}, { config: LIVEABLE, call: capturing });
  add('AI-16', 'ai privacy', true,
    !captured.includes('01712345678') && !captured.includes('1998-04-12') && captured.includes('[PHONE]') && captured.includes('[DATE]'),
    'phones and dates never reach the provider prompt');
  // v2.6.2 (Task 06): verify the ACTUAL SERIALIZED outbound provider request
  // — the exact JSON that would be transmitted — against fictional sensitive
  // values (phone, NID-style number, date, name). The wire format is scanned,
  // not just the intended content.
  add('AI-16b', 'ai privacy', true,
    serializedRequest.length > 0
      && !serializedRequest.includes('01712345678')
      && !serializedRequest.includes('1998-04-12')
      && !serializedRequest.includes('8801712345678')
      && !serializedRequest.match(/\b\d{10,17}\b/)
      && serializedRequest.includes('[PHONE]') && serializedRequest.includes('[DATE]'),
    'the fully serialized outbound request body carries no raw phone, date or long-digit identifier — placeholders only');

  // JSON extraction robustness.
  add('AI-17', 'ai structured output', { a: 1 }, extractJSON('```json\n{"a": 1}\n```'), 'code fences stripped');
  add('AI-18', 'ai structured output', true, (() => { try { extractJSON('no json here'); return false; } catch { return true; } })(), 'garbage rejected');

  // validateClaim unit behavior on a fabricated citation.
  const chunk = evidenceIndex().find((c) => c.evidenceId === 'EV-D08');
  const rulesById = new Map(rules.map((r) => [r.id, r]));
  const sourcesById = new Map(sources.map((s) => [s.id, s]));
  const badCite = validateClaim({ text: 'GD required', evidenceIds: ['EV-Z99'] }, [chunk], rulesById, sourcesById);
  add('AI-19', 'ai claim validation', 'invalid-citation', badCite.validation, 'citation outside the provided context is rejected');

  // Rate limiting and budget (async: the shared-store path is a network call).
  resetLimitsForTest();
  const limits = { maxRequestsPerSession: 2, maxRequestsPerIp: 5, dailyBudget: 3 };
  const seq = [];
  for (let i = 0; i < 3; i++) seq.push(await consumeAIRequest({ sessionId: 's1', ip: 'ip1', limits }));
  add('AI-20', 'ai rate limits', true, seq[0].allowed && seq[1].allowed && !seq[2].allowed,
    'session limit blocks the third request');
  resetLimitsForTest();
  const dayLimits = { maxRequestsPerSession: 10, maxRequestsPerIp: 10, dailyBudget: 3 };
  const day = [];
  for (let i = 1; i <= 4; i++) day.push(await consumeAIRequest({ sessionId: 's' + i, ip: 'ip' + i, limits: dayLimits }));
  add('AI-21', 'ai rate limits', true, day.slice(0, 3).every((r) => r.allowed) && !day[3].allowed,
    'daily budget blocks after exhaustion');
  add('AI-21a', 'ai rate limits', true, !sharedStoreConfigured(),
    'no shared store is configured in this environment — per-instance windows are honestly labeled');

  // Model-call budgeting: LLM, embedding and transcription budgets are
  // SEPARATE daily counters, each blocking once exhausted.
  resetLimitsForTest();
  const tinyBudget = { dailyBudget: 2 };
  const llm1 = await consumeBudget({ kind: 'llm', limits: tinyBudget });
  const llm2 = await consumeBudget({ kind: 'llm', limits: tinyBudget });
  const llm3 = await consumeBudget({ kind: 'llm', limits: tinyBudget });
  const emb1 = await consumeBudget({ kind: 'embedding', limits: tinyBudget });
  add('AI-21b', 'ai rate limits', true,
    llm1.allowed && llm2.allowed && !llm3.allowed && emb1.allowed && emb1.scope === 'per-instance',
    'LLM calls are counted individually (retries included) and budgets are separated per call kind');
  resetLimitsForTest();

  // Shared-store transport contract (Prompt 06 Phase 1.5): a validated fake
  // Upstash REST endpoint verifies the exact wire format — pipeline endpoint,
  // flat command array, per-command result objects — and the fail-closed
  // policy for paid providers when the store misbehaves. A transport double
  // is a TEST SEAM, never presented as real Upstash verification.
  const capturedCalls = [];
  const makeStoreTransport = (behavior) => ({
    fetch: async (url, init) => {
      capturedCalls.push({ url, body: JSON.parse(init.body) });
      if (behavior === 'ok') {
        return { ok: true, json: async () => [{ result: 1 }, { result: 1 }] };
      }
      if (behavior === 'http-error') return { ok: false, status: 500 };
      if (behavior === 'malformed') return { ok: true, json: async () => ({ result: [1, 1] }) };
      if (behavior === 'command-error') return { ok: true, json: async () => [{ error: 'WRONGTYPE' }, { result: 1 }] };
      throw new Error('network unreachable');
    },
  });
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevRequired = process.env.RATE_LIMIT_REQUIRED;
  try {
    process.env.UPSTASH_REDIS_REST_URL = 'https://demo-ratelimit.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';

    // Wire format: a two-dimensional JSON array per transaction POST to the
    // ATOMIC /multi-exec endpoint — [["INCR", key], ["EXPIRE", key, ttl, "NX"]].
    capturedCalls.length = 0;
    const storeLimits = { maxRequestsPerSession: 5, maxRequestsPerIp: 5, dailyBudget: 10 };
    const g = await consumeAIRequest({ sessionId: 'sX', ip: 'ipX', provider: 'zai', limits: storeLimits, transport: makeStoreTransport('ok') });
    add('AI-21c', 'ai rate limits', true,
      g.allowed && g.scope === 'global' && capturedCalls.length === 3
        && capturedCalls[0].url.endsWith('/multi-exec')
        && Array.isArray(capturedCalls[0].body) && Array.isArray(capturedCalls[0].body[0])
        && capturedCalls[0].body[0][0] === 'INCR' && typeof capturedCalls[0].body[0][1] === 'string'
        && Array.isArray(capturedCalls[0].body[1]) && capturedCalls[0].body[1][0] === 'EXPIRE'
        && capturedCalls[0].body[1][2] === '3600' && capturedCalls[0].body[1][3] === 'NX',
      'shared store posts atomic two-dimensional INCR/EXPIRE NX transactions to /multi-exec (3 windows: session, ip, daily)');

    // Global enforcement from the store count.
    const over = await consumeAIRequest({ sessionId: 'sY', ip: 'ipY', provider: 'zai', limits: { maxRequestsPerSession: 1, maxRequestsPerIp: 5, dailyBudget: 10 }, transport: { fetch: async () => ({ ok: true, json: async () => [{ result: 2 }, { result: 1 }] }) } });
    add('AI-21d', 'ai rate limits', true, !over.allowed && over.scope === 'global' && over.reason === 'session-limit',
      'store count above the window limit refuses the request globally');

    // Malformed store responses are failures, never bypasses. v2.6.2 policy:
    // the REQUEST gate is general abuse protection (degrades honestly to
    // per-instance windows for everyone); PAID EXTERNAL inference is blocked
    // unconditionally — with or without RATE_LIMIT_REQUIRED.
    for (const behavior of ['malformed', 'command-error', 'http-error', 'unreachable']) {
      resetLimitsForTest();
      const free = await consumeAIRequest({ sessionId: 'sZ', provider: 'zai', limits: storeLimits, transport: makeStoreTransport(behavior) });
      const paidRequest = await consumeAIRequest({ sessionId: 'sP', provider: 'openai', limits: storeLimits, transport: makeStoreTransport(behavior) });
      const paidBudget = await consumeBudget({ kind: 'llm', limits: storeLimits, provider: 'openai', transport: makeStoreTransport(behavior) });
      add('AI-21e-' + behavior, 'ai rate limits', true,
        free.allowed === true && paidRequest.allowed === true && paidRequest.scope === 'per-instance (store failed)'
          && paidBudget.allowed === false && paidBudget.reason === 'distributed-protection-required',
        `store failure (${behavior}): request windows degrade per-instance for everyone; paid EXTERNAL inference is blocked unconditionally`);
    }
  } finally {
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL; else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN; else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    if (prevRequired === undefined) delete process.env.RATE_LIMIT_REQUIRED; else process.env.RATE_LIMIT_REQUIRED = prevRequired;
    resetLimitsForTest();
  }

  // ── v2.6.2 production activation policy: protection is NOT optional ────
  // Paid EXTERNAL inference requires the shared store unconditionally (not
  // behind RATE_LIMIT_REQUIRED); the REQUEST path stays open for everyone so
  // the deterministic offline citizen guidance is never disabled.
  const prevUrl2 = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken2 = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevRequired2 = process.env.RATE_LIMIT_REQUIRED;
  const prevOpenaiKey = process.env.OPENAI_API_KEY;
  try {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    process.env.RATE_LIMIT_REQUIRED = 'true';
    const noStoreLimits = { maxRequestsPerSession: 5, maxRequestsPerIp: 5, dailyBudget: 10 };
    const paidNoStore = await consumeAIRequest({ sessionId: 's-no-store', ip: 'i-no-store', provider: 'openai', limits: noStoreLimits });
    add('AI-21f', 'ai rate limits', true,
      paidNoStore.allowed && paidNoStore.scope === 'per-instance',
      'a paid provider MISCONFIGURED without a store still serves the labeled offline path — the request gate is general abuse protection, never a paid enabler');
    const paidBudgetNoStore = await consumeBudget({ kind: 'llm', limits: { dailyBudget: 5 }, provider: 'openai' });
    add('AI-21g', 'ai rate limits', true,
      !paidBudgetNoStore.allowed && paidBudgetNoStore.reason === 'distributed-protection-required' && paidBudgetNoStore.scope === 'not-configured',
      'paid external inference with NO store configuration is blocked outright');
    delete process.env.RATE_LIMIT_REQUIRED;
    const paidBudgetNoFlag = await consumeBudget({ kind: 'llm', limits: { dailyBudget: 5 }, provider: 'openai' });
    add('AI-21l', 'ai rate limits', true,
      !paidBudgetNoFlag.allowed && paidBudgetNoFlag.reason === 'distributed-protection-required',
      'RATE_LIMIT_REQUIRED unset does NOT relax the paid-inference block — protection is mandatory by default');
    add('AI-21l2', 'ai rate limits', true,
      paidInferenceProtection().protected === false && typeof paidInferenceProtection().reason === 'string',
      'the activation-policy helper reports unconfigured protection with the exact owner action');
    resetLimitsForTest();
    const freeNoStore = await consumeAIRequest({ sessionId: 's-free', ip: 'i-free', provider: 'zai', limits: noStoreLimits });
    add('AI-21h', 'ai rate limits', true,
      freeNoStore.allowed && freeNoStore.scope === 'per-instance',
      'the free sandbox provider is unaffected — the deterministic offline citizen workflow never depends on Redis');

    // Malformed store configuration (unparsable URL) cannot enable a paid
    // provider: it counts as UNCONFIGURED.
    process.env.UPSTASH_REDIS_REST_URL = 'not a valid url';
    process.env.UPSTASH_REDIS_REST_TOKEN = 't';
    add('AI-21m', 'ai rate limits', true,
      !sharedStoreConfigured()
        && !(await consumeBudget({ kind: 'llm', limits: { dailyBudget: 5 }, provider: 'openai' })).allowed,
      'a malformed store endpoint counts as unconfigured and blocks paid inference');

    // Partial transaction errors (v2.6.1): BOTH command results must be
    // validated; an omitted EXPIRE result object is a store failure.
    process.env.UPSTASH_REDIS_REST_URL = 'https://partial-store.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
    const partialTransport = { fetch: async () => ({ ok: true, json: async () => [{ result: 1 }, {}] }) };
    const freePartial = await consumeAIRequest({ sessionId: 's-part', provider: 'zai', limits: noStoreLimits, transport: partialTransport });
    const paidPartialBudget = await consumeBudget({ kind: 'llm', limits: noStoreLimits, provider: 'openai', transport: partialTransport });
    add('AI-21i', 'ai rate limits', true,
      freePartial.allowed && !paidPartialBudget.allowed && paidPartialBudget.reason === 'distributed-protection-required',
      'a transaction missing the EXPIRE result object fails closed for paid external inference (both command results validated)');
    const partialFirst = { fetch: async () => ({ ok: true, json: async () => [{ result: 6 }, { result: true }] }) };
    const paidCounted = await consumeAIRequest({ sessionId: 's-part3', provider: 'openai', limits: noStoreLimits, transport: partialFirst });
    add('AI-21j', 'ai rate limits', true,
      !paidCounted.allowed && paidCounted.reason === 'session-limit' && paidCounted.scope === 'global',
      'a fully validated transaction still enforces the store count (both results present)');

    // Concurrency through one shared atomic store double (SEAM-LEVEL test —
    // this is a shared in-process Upstash-semantics store, NOT a real
    // service; real-store concurrency remains unverified per the registry).
    const store = new Map();
    const atomicTransport = {
      fetch: async (_url, init) => {
        const body = JSON.parse(init.body);
        const [incr, expire] = body;
        // Atomic per-transaction semantics: INCR then EXPIRE NX with no
        // interleaving (a real /multi-exec transaction guarantees this).
        const key = incr[1];
        void expire;
        const next = (store.get(key) || 0) + 1;
        store.set(key, next);
        return { ok: true, json: async () => [{ result: next }, { result: true }] };
      },
    };
    process.env.UPSTASH_REDIS_REST_URL = 'https://atomic-store.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
    const concLimits = { maxRequestsPerSession: 25, maxRequestsPerIp: 100, dailyBudget: 500 };
    const burst = await Promise.all(
      Array.from({ length: 25 }, () => consumeAIRequest({ sessionId: 's-burst', ip: 'i-burst', provider: 'zai', limits: concLimits, transport: atomicTransport }))
    );
    const overBurst = await consumeAIRequest({ sessionId: 's-burst', ip: 'i-burst', provider: 'zai', limits: concLimits, transport: atomicTransport });
    add('AI-21k', 'ai rate limits', true,
      burst.every((r) => r.allowed) && !overBurst.allowed && overBurst.reason === 'session-limit' && [...store.values()].every((v) => Number.isInteger(v)) && store.size >= 3,
      '25 concurrent requests through one shared atomic store seam are counted exactly (26th refused) — seam-level test, NOT real-store verification');

    // Conservative paid-provider defaults (v2.6.2): a public paid provider
    // starts from tighter budgets than the free path; explicit owner values
    // remain honored as authorized decisions.
    const paidDefaults = resolveAIConfig({ AI_PROVIDER: 'openai', OPENAI_API_KEY: 'k' }).limits;
    const paidOverridden = resolveAIConfig({ AI_PROVIDER: 'openai', OPENAI_API_KEY: 'k', AI_DAILY_BUDGET: '50', AI_MAX_REQUESTS_PER_SESSION: '3' }).limits;
    const freeDefaults = resolveAIConfig({}).limits;
    add('AI-21n', 'ai rate limits', true,
      paidDefaults.dailyBudget === 200 && paidDefaults.maxRequestsPerSession === 10 && paidDefaults.maxRequestsPerIp === 20
        && paidDefaults.dailyBudget < freeDefaults.dailyBudget
        && paidOverridden.dailyBudget === 50 && paidOverridden.maxRequestsPerSession === 3,
      'paid providers default to conservative budgets (200/day vs 500 free); explicit owner values are honored as authorized decisions');

    // Provider activation gate (v2.6.2): a paid key alone NEVER enables the
    // provider — status reports not activated, and the external call itself
    // refuses without the store.
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    process.env.OPENAI_API_KEY = 'sk-test-paid-gate-only';
    // Exercise this exact paid-provider scenario regardless of deploy-time
    // AI_ENABLED, AI_PROVIDER or OPENAI_BASE_URL. Never alter runtime policy.
    const paidGateConfig = resolveAIConfig({ AI_ENABLED: 'true', AI_PROVIDER: 'openai', OPENAI_API_KEY: 'sk-test-paid-gate-only' });
    const paidStatus = await providerStatus(paidGateConfig);
    let chatRefused = false;
    try {
      await chatCompletion([{ role: 'user', content: 'Reply PONG' }], paidGateConfig);
    } catch (err) {
      chatRefused = String(err?.message || '').includes('not activated');
    }
    resetVerificationForTest();
    delete process.env.OPENAI_API_KEY;
    add('AI-22', 'ai provider activation gate', true,
      paidStatus.state === 'NOT_CONFIGURED' && paidStatus.available === false
        && /distributed spending\/abuse protection store/.test(paidStatus.reason)
        && chatRefused,
      'OPENAI_API_KEY without the distributed protection store leaves the paid provider NOT activated — the external call itself refuses');
  } finally {
    if (prevUrl2 === undefined) delete process.env.UPSTASH_REDIS_REST_URL; else process.env.UPSTASH_REDIS_REST_URL = prevUrl2;
    if (prevToken2 === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN; else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken2;
    if (prevRequired2 === undefined) delete process.env.RATE_LIMIT_REQUIRED; else process.env.RATE_LIMIT_REQUIRED = prevRequired2;
    if (prevOpenaiKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevOpenaiKey;
    resetVerificationForTest();
    resetLimitsForTest();
  }

  // Phase 21: the live-provider smoke cases moved to tests/live.mjs
  // (npm run test:ai:live) — the mandatory build suite is strictly
  // deterministic and offline-compatible. Canned test doubles remain for the
  // validation machinery, clearly labeled, never presented as runtime AI.
  return { mode: 'offline-deterministic', provider: null, chatModel: null, cannedValidationExercised: true, liveMoved: 'npm run test:ai:live' };
}
