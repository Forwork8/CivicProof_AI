/**
 * Privacy guard + distributed rate-limit suite: outbound payload validation,
 * the fail-closed Presidio policy (every failure mode), response-schema
 * validation, defense-in-depth ordering, the honest-status contract, and
 * the validated atomic shared-store windows with separate call budgets.
 */
import { guardOutbound, presidioRequired } from '../../lib/civic/privacy/guard.mjs';
import { presidioConfigured, presidioStatus, presidioAnonymize } from '../../lib/civic/privacy/presidioClient.mjs';
import { redactForInference } from '../../lib/civic/privacy.mjs';
import { consumeAIRequest, consumeBudget, resetLimitsForTest, sharedStoreConfigured } from '../../lib/civic/ai/limits.mjs';

export async function run(add) {
  // Clean text passes and is unmodified.
  const clean = await guardOutbound('What documents are needed for a lost passport?');
  add('PRV-01', 'outbound privacy guard', true, clean.allowed && !clean.scrubbed && !clean.presidioUsed,
    'clean text passes unmodified (no service configured)');

  // Raw identifiers in the outbound prompt are scrubbed or blocked.
  const dirty = await guardOutbound('My number is 1998745612345 and dob 1998-04-12');
  add('PRV-02', 'outbound privacy guard', true,
    dirty.allowed && dirty.scrubbed && !/1998745612345|1998-04-12/.test(dirty.text),
    'raw identifiers scrubbed from the outbound payload before transmission');

  // P4-01 FAIL-CLOSED: PRESIDIO_REQUIRED with a MISSING SERVICE URL blocks.
  delete process.env.PRESIDIO_SERVICE_URL;
  delete process.env.PRESIDIO_SERVICE_TOKEN;
  process.env.PRESIDIO_REQUIRED = 'true';
  const noUrl = await guardOutbound('a question');
  add('PRV-03', 'outbound privacy guard', true,
    !noUrl.allowed && /PRESIDIO_REQUIRED/.test(noUrl.blockedReason || ''),
    'required policy + missing service URL blocks external inference (the Prompt-03 fail-open hole is closed)');
  // Missing TOKEN alone is equally fatal.
  process.env.PRESIDIO_SERVICE_URL = 'http://127.0.0.1:8080';
  const noToken = await guardOutbound('a question');
  add('PRV-04', 'outbound privacy guard', true,
    !noToken.allowed && /not configured/.test(noToken.blockedReason || ''),
    'required policy + missing service token blocks external inference');
  // Unreachable service.
  process.env.PRESIDIO_SERVICE_TOKEN = 't';
  process.env.PRESIDIO_SERVICE_URL = 'http://127.0.0.1:9/api'; // nothing listens here
  const unreachable = await guardOutbound('some question with NID 1998745612345');
  add('PRV-05', 'outbound privacy guard', true,
    !unreachable.allowed && /unavailable/.test(unreachable.blockedReason || ''),
    'required-but-unreachable Presidio blocks external inference (no silent downgrade)');
  // Invalid response schema: a 200 with a malformed body counts as unavailable.
  const schemaTransport = { fetch: async () => ({ ok: true, json: async () => ({ replaced: 'not-a-number' }) }) };
  const schemaBlocked = await guardOutbound('a question', schemaTransport);
  add('PRV-06', 'outbound privacy guard', true,
    !schemaBlocked.allowed && /invalid anonymize response schema/.test(schemaBlocked.blockedReason || ''),
    'a malformed Presidio response schema blocks external inference when required');
  add('PRV-07', 'outbound privacy guard', true, presidioRequired(),
    'PRESIDIO_REQUIRED policy flag is read');
  delete process.env.PRESIDIO_REQUIRED;
  delete process.env.PRESIDIO_SERVICE_URL;
  delete process.env.PRESIDIO_SERVICE_TOKEN;

  // Schema validation also applies to the client directly.
  process.env.PRESIDIO_SERVICE_URL = 'http://privacy.local';
  process.env.PRESIDIO_SERVICE_TOKEN = 't';
  const badSchema = await presidioAnonymize('x', { fetch: async () => ({ ok: true, json: async () => ({ text: 42 }) }) });
  add('PRV-08', 'presidio status contract', true,
    badSchema.available === false && /schema/.test(badSchema.error || ''),
    'non-string text in the response body is rejected by schema validation');
  const okSchema = await presidioAnonymize('x', { fetch: async () => ({ ok: true, json: async () => ({ text: 'redacted', replaced: 1 }) }) });
  add('PRV-09', 'presidio status contract', true,
    okSchema.available === true && okSchema.text === 'redacted',
    'a schema-valid anonymize response is accepted');
  delete process.env.PRESIDIO_SERVICE_URL;
  delete process.env.PRESIDIO_SERVICE_TOKEN;

  // Without a configured service, the client reports unavailable honestly.
  add('PRV-10', 'presidio status contract', true, !presidioConfigured(),
    'Presidio never reported active without full configuration (URL and token)');
  const status = await presidioStatus();
  add('PRV-11', 'presidio status contract', true, status.available === false,
    'unconfigured service probes report unavailable — code existence never implies deployment');

  // Defense in depth ordering: JS recognizers still run independently.
  const redacted = redactForInference('name: Amina Rahman, nid 1998745612345, phone +8801712345678');
  add('PRV-12', 'outbound privacy guard', true,
    redacted.counts.NAME >= 1 && redacted.counts.ID >= 1 && redacted.counts.PHONE >= 1,
    'layer 3 (JS recognizers) remains an independent boundary');

  // ── Distributed rate limiting (validated atomic windows) ────────────────
  // RL-01: the shared-store transport sends the Upstash REST TRANSACTION in
  // the documented wire format — a two-dimensional JSON array posted to the
  // /multi-exec endpoint: [["INCR", key], ["EXPIRE", key, ttl, "NX"]].
  // /multi-exec executes atomically, unlike /pipeline (per the official
  // Upstash REST documentation), so the window and its TTL are created together.
  resetLimitsForTest();
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 't';
  let lastUrl = null;
  let lastBodies = [];
  const recordingTransport = { fetch: async (url, init) => { lastUrl = url; lastBodies.push(JSON.parse(init.body)); return { ok: true, json: async () => [{ result: 1 }, { result: true }] }; } };
  await consumeAIRequest({ sessionId: 's1', ip: 'ip1', limits: { maxRequestsPerSession: 2, maxRequestsPerIp: 5, dailyBudget: 10 }, transport: recordingTransport });
  add('RL-01', 'distributed rate limiting', true,
    lastUrl === 'https://redis.example/multi-exec' && lastBodies.length === 3 && lastBodies.every((b) => Array.isArray(b) && Array.isArray(b[0]) && b[0][0] === 'INCR' && typeof b[0][1] === 'string' && Array.isArray(b[1]) && b[1][0] === 'EXPIRE' && (b[1][2] === '3600' || b[1][2] === '86400') && b[1][3] === 'NX'),
    'the store receives the documented two-dimensional INCR+EXPIRE-NX transaction at the /multi-exec endpoint');

  // RL-02: the global window blocks over the limit (store says count=2 > limit=1).
  const countingTransport = { fetch: async () => ({ ok: true, json: async () => [{ result: 2 }, { result: 1 }] }) };
  const overLimit = await consumeAIRequest({ sessionId: 's2', limits: { maxRequestsPerSession: 1, maxRequestsPerIp: 5, dailyBudget: 10 }, transport: countingTransport });
  add('RL-02', 'distributed rate limiting', true,
    !overLimit.allowed && overLimit.reason === 'session-limit' && overLimit.scope === 'global',
    'the global session window blocks when the store count exceeds the limit');

  // RL-03/04 (v2.6.2): a malformed store response never bypasses enforcement,
  // and a failed store blocks PAID EXTERNAL INFERENCE unconditionally — while
  // general request windows degrade honestly to per-instance and the free
  // provider stays usable.
  const malformedTransport = { fetch: async () => ({ ok: true, json: async () => ({ result: null }) }) };
  resetLimitsForTest();
  const paidBudgetRequired = await consumeBudget({ kind: 'llm', limits: { dailyBudget: 5 }, provider: 'openai', transport: malformedTransport });
  add('RL-03', 'distributed rate limiting', true,
    !paidBudgetRequired.allowed && paidBudgetRequired.reason === 'distributed-protection-required',
    'a malformed store response blocks paid external inference (fail-closed, unconditional — no flag needed)');
  const paidRequest = await consumeAIRequest({ sessionId: 's3', ip: 'i', provider: 'openai', limits: { maxRequestsPerSession: 2, maxRequestsPerIp: 5, dailyBudget: 10 }, transport: malformedTransport });
  const freeProvider = await consumeAIRequest({ sessionId: 's5', ip: 'i', provider: 'zai', limits: { maxRequestsPerSession: 2, maxRequestsPerIp: 5, dailyBudget: 10 }, transport: malformedTransport });
  add('RL-04', 'distributed rate limiting', true,
    paidRequest.allowed && freeProvider.allowed,
    'a failed store degrades request windows to per-instance for everyone (labeled) — the offline citizen path is never disabled');

  // RL-05: budget kinds are separated in the store keys.
  let seenKeys = [];
  const keyTransport = { fetch: async (_u, init) => { const body = JSON.parse(init.body); seenKeys.push(body[0][1]); return { ok: true, json: async () => [{ result: 1 }, { result: true }] }; } };
  resetLimitsForTest();
  await consumeBudget({ kind: 'llm', limits: { dailyBudget: 5 }, transport: keyTransport });
  await consumeBudget({ kind: 'embedding', limits: { dailyBudget: 5 }, transport: keyTransport });
  await consumeBudget({ kind: 'transcription', limits: { dailyBudget: 5 }, transport: keyTransport });
  add('RL-05', 'distributed rate limiting', true,
    seenKeys.length === 3 && new Set(seenKeys).size === 3 && seenKeys.every((k) => k.startsWith('budget:')),
    'LLM, embedding and transcription budgets use separate global store keys');

  // RL-06: HMAC-based identifiers (no raw ids in store keys).
  resetLimitsForTest();
  process.env.RATE_LIMIT_HMAC_KEY = 'test-hmac-key';
  let hmacKeys = [];
  const hmacTransport = { fetch: async (_u, init) => { const body = JSON.parse(init.body); hmacKeys.push(body[0][1]); return { ok: true, json: async () => [{ result: 1 }, { result: true }] }; } };
  await consumeAIRequest({ sessionId: 'citizen-raw-id', limits: { maxRequestsPerSession: 2, maxRequestsPerIp: 5, dailyBudget: 10 }, transport: hmacTransport });
  const withoutHmac = hmacKeys[0];
  delete process.env.RATE_LIMIT_HMAC_KEY;
  let plainKeys = [];
  const plainTransport = { fetch: async (_u, init) => { const body = JSON.parse(init.body); plainKeys.push(body[0][1]); return { ok: true, json: async () => [{ result: 1 }, { result: true }] }; } };
  resetLimitsForTest();
  await consumeAIRequest({ sessionId: 'citizen-raw-id', limits: { maxRequestsPerSession: 2, maxRequestsPerIp: 5, dailyBudget: 10 }, transport: plainTransport });
  add('RL-06', 'distributed rate limiting', true,
    !withoutHmac.includes('citizen-raw-id') && !plainKeys[0].includes('citizen-raw-id') && withoutHmac !== plainKeys[0],
    'identifiers are HMAC-derived (when configured) and never appear raw in store keys');

  // RL-07: honest scope labeling.
  resetLimitsForTest();
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  const localScope = await consumeBudget({ kind: 'llm', limits: { dailyBudget: 5 } });
  add('RL-07', 'distributed rate limiting', true,
    localScope.scope === 'per-instance' && !sharedStoreConfigured(),
    'without a shared store the scope is honestly labeled per-instance, never global');
  resetLimitsForTest();
}
