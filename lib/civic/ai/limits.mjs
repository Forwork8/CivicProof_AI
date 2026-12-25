/**
 * Rate limiting and call budgeting (Phase 2.2 of Prompt 04, rewritten).
 *
 * Two enforcement layers:
 *  - Shared store (Upstash Redis REST) when UPSTASH_REDIS_REST_URL and
 *    UPSTASH_REDIS_REST_TOKEN are configured. Windows are atomic across
 *    instances via the official /multi-exec REST TRANSACTION endpoint: the
 *    body is a two-dimensional JSON array [["INCR", key],
 *    ["EXPIRE", key, ttl, "NX"]], executed ATOMICALLY by Redis, so the count
 *    window and its TTL are created together and no other client's commands
 *    can interleave (per the Upstash REST documentation, /pipeline is NOT
 *    atomic — transactions are). Responses are strictly validated — a
 *    malformed response is a store failure, never a bypass.
 *  - In-memory per-instance windows as the fallback: bounded protection
 *    against runaway loops and casual abuse; explicitly NOT a global quota
 *    and never presented as one.
 *
 * Separate daily budgets (all optional, all counted individually):
 *   - incoming requests (per session / per IP / global daily)
 *   - LLM generation calls (every attempt, retries included)
 *   - embedding calls
 *   - transcription requests
 *
 * Identifiers are HMAC-SHA256 derived when RATE_LIMIT_HMAC_KEY is set (plain
 * SHA-256 otherwise) — no raw questions, names, or personal values ever
 * enter the store; only derived keys and integer counters.
 *
 * Failure policy (v2.6.2 production activation policy): a PAID provider
 * (openai) may NEVER run without distributed spending/abuse protection —
 * this is NOT optional and NOT behind a flag. The store must be configured
 * (valid HTTPS endpoint + token) AND healthy; an unconfigured,
 * unreachable, malformed or partial store blocks paid EXTERNAL inference
 * unconditionally (see consumeBudget and paidInferenceProtection). The
 * per-instance in-memory fallback is explicitly NOT distributed protection
 * and can never stand in for it for paid calls. General request abuse
 * protection (consumeAIRequest) is SEPARATE: it counts every request
 * (session/IP/daily windows) regardless of provider, so genuine abuse is
 * still rate-limited while the deterministic offline citizen guidance path
 * is never disabled by store availability. The free sandbox zai provider is
 * exempt from the paid gate and is always labeled host-local. Process-local
 * limits are never presented as global protection, and real-store
 * concurrency remains unverified without an authorized Upstash integration
 * test (transport doubles are test seams only).
 */
import { createHash, createHmac } from 'node:crypto';

const WINDOW_MS = 60 * 60 * 1000;
const WINDOW_SECONDS = 3600;
const DAY_SECONDS = 86400;

const redisUrl = () => process.env.UPSTASH_REDIS_REST_URL || '';
const redisToken = () => process.env.UPSTASH_REDIS_REST_TOKEN || '';
/** A configured endpoint must be a credential-free HTTPS URL — anything else is malformed configuration. */
function validStoreEndpoint(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
  } catch {
    return false;
  }
}
export function sharedStoreConfigured() {
  return Boolean(redisUrl() && redisToken() && validStoreEndpoint(redisUrl()));
}
export function rateLimitRequired() {
  return /^(1|true|yes)$/i.test(process.env.RATE_LIMIT_REQUIRED || '');
}

/**
 * Production activation policy for PAID providers (v2.6.2): external paid
 * inference is authorized ONLY when the distributed spending/abuse
 * protection store is configured with a valid endpoint. This is NOT
 * optional — no flag relaxes it. Free (sandbox) providers and the
 * deterministic offline citizen path never depend on the store.
 * @returns {{protected:boolean, reason:string|null}}
 */
export function paidInferenceProtection() {
  const configured = sharedStoreConfigured();
  return {
    protected: configured,
    reason: configured
      ? null
      : 'paid inference requires the distributed rate-limit store (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN with a valid https endpoint) to be configured',
  };
}

const hmacKey = () => process.env.RATE_LIMIT_HMAC_KEY || '';

/** Derive the store key for an identifier (HMAC when configured). */
function hashId(kind, id) {
  const material = kind + ':' + String(id);
  if (hmacKey()) {
    return createHmac('sha256', hmacKey()).update(material).digest('hex').slice(0, 24);
  }
  return createHash('sha256').update(material).digest('hex').slice(0, 24);
}

/**
 * Atomic Upstash REST transaction: INCR + EXPIRE NX on /multi-exec.
 * Returns the new count, or null when the store fails or the response is
 * malformed.
 *
 * Upstash REST contract (per the official REST documentation):
 *  - The TRANSACTION endpoint is "/multi-exec"; commands are sent as a
 *    TWO-DIMENSIONAL JSON array — each row is one command with its
 *    arguments: [["INCR", key], ["EXPIRE", key, ttl, "NX"]].
 *  - The response is an ARRAY of per-command objects, e.g.
 *    [{result: 1}, {result: true}]; a failed command carries {error: "..."}.
 *  - A transaction executes ATOMICALLY (unlike /pipeline, where other
 *    clients' commands can interleave), so the count window can never
 *    exist without its TTL.
 * @param {string} key
 * @param {number} ttlSeconds
 * @param {{fetch?:Function}} [transport] test seam
 */
async function redisWindowIncr(key, ttlSeconds, transport) {
  const fetchImpl = transport?.fetch || fetch;
  try {
    const res = await fetchImpl(redisUrl().replace(/\/$/, '') + '/multi-exec', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + redisToken(), 'Content-Type': 'application/json' },
      body: JSON.stringify([['INCR', key], ['EXPIRE', key, String(ttlSeconds), 'NX']]),
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    // Transaction response: an array with one entry per command; each element
    // must be an object carrying a result, never an error.
    if (!Array.isArray(json) || json.length !== 2) return null;
    const first = json[0];
    const second = json[1];
    // BOTH command results are validated: the INCR result must be a finite
    // count ≥ 1 and the EXPIRE result must be present (true or false — NX
    // legitimately reports false when the TTL already exists). A command
    // carrying an error, an omitted result object, or a non-array body is a
    // PARTIAL/FAILED TRANSACTION — always a store failure, never a bypass.
    if (!first || typeof first !== 'object' || first.error || !('result' in first)) return null;
    if (!second || typeof second !== 'object' || second.error || !('result' in second)) return null;
    const count = first.result;
    if (!Number.isSafeInteger(count) || count < 1) return null;
    if (![true, false, 0, 1].includes(second.result)) return null;
    return count;
  } catch {
    return null;
  }
}

/** Last shared-store health for status reporting (no personal data). */
let storeHealth = { ok: null, error: null, at: 0 };
export function getStoreHealth() {
  return { ...storeHealth, configured: sharedStoreConfigured() };
}
function recordStore(ok, error) {
  storeHealth = { ok, error: ok ? null : String(error || 'store failure').slice(0, 80), at: Date.now() };
}

let localLLMReservations = 0; // successful LLM reservations on this runtime, including global-store path
const buckets = new Map(); // per-instance fallback windows
const localBudgets = { day: new Date().toISOString().slice(0, 10), llm: 0, embedding: 0, transcription: 0, requests: 0 };

function rollDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (localBudgets.day !== today) {
    localBudgets.day = today;
    localBudgets.llm = 0;
    localLLMReservations = 0;
    localBudgets.embedding = 0;
    localBudgets.transcription = 0;
    localBudgets.requests = 0;
  }
}

function takeLocal(key, max) {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, remaining: max - 1 };
  }
  if (bucket.count >= max) return { allowed: false, remaining: 0 };
  bucket.count += 1;
  return { allowed: true, remaining: max - bucket.count };
}

/** Drop only EXPIRED buckets so the map stays bounded. */
function sweep() {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
}

/** Test-only reset. */
export function resetLimitsForTest() {
  buckets.clear();
  rollDay();
  localLLMReservations = 0;
  localBudgets.llm = 0;
  localBudgets.embedding = 0;
  localBudgets.transcription = 0;
  localBudgets.requests = 0;
  storeHealth = { ok: null, error: null, at: 0 };
}

/**
 * Consume one REQUEST slot for this session/IP and check the daily budget —
 * GENERAL API ABUSE PROTECTION, separated (v2.6.2) from paid-provider
 * authorization. Every request is counted regardless of provider; windows
 * are atomic+global through the shared store when configured, per-instance
 * otherwise. Paid EXTERNAL inference is separately fail-closed in
 * consumeBudget()/paidInferenceProtection() and can never be enabled by
 * this request gate — so a blocked paid provider produces a labeled
 * offline answer instead of disabling the deterministic guidance path.
 * @param {{sessionId?:string, ip?:string, provider?:string, limits:{maxRequestsPerSession:number,maxRequestsPerIp:number,dailyBudget:number}, transport?:{fetch:Function}}} args
 * @returns {Promise<{allowed:boolean, reason?:'session-limit'|'ip-limit'|'daily-budget', retryAfterSeconds?:number, remaining?:number, scope?:'global'|'per-instance'|'per-instance (store failed)'}>}
 */
export async function consumeAIRequest({ sessionId, ip, provider, limits, transport }) {
  sweep();
  rollDay();
  void provider; // requests are counted identically for every provider
  const useStore = sharedStoreConfigured();
  const checks = [];
  if (sessionId) checks.push(['rl:s:' + hashId('session', sessionId), limits.maxRequestsPerSession, 'session-limit']);
  if (ip) checks.push(['rl:i:' + hashId('ip', ip), limits.maxRequestsPerIp, 'ip-limit']);
  checks.push(['rl:d:' + new Date().toISOString().slice(0, 10), limits.dailyBudget, 'daily-budget']);

  let storeFailed = false;
  if (useStore) {
    for (const [key, max, reason] of checks) {
      const count = await redisWindowIncr(key, reason === 'daily-budget' ? DAY_SECONDS : WINDOW_SECONDS, transport);
      if (count == null) { storeFailed = true; break; }
      if (count > max) {
        recordStore(true);
        return { allowed: false, reason, retryAfterSeconds: reason === 'daily-budget' ? DAY_SECONDS : WINDOW_SECONDS, scope: 'global' };
      }
    }
    if (storeFailed) {
      // Store failure degrades this gate to per-instance windows ONLY. Paid
      // external inference is fail-closed separately in consumeBudget(); the
      // offline citizen guidance path is never disabled here.
      recordStore(false, 'store unreachable or malformed response');
    } else {
      recordStore(true);
      return { allowed: true, scope: 'global' };
    }
  }
  for (const [key, max, reason] of checks) {
    if (reason === 'daily-budget' && localBudgets.requests >= limits.dailyBudget) {
      return { allowed: false, reason, retryAfterSeconds: DAY_SECONDS, scope: 'per-instance' };
    }
    if (reason !== 'daily-budget') {
      const r = takeLocal(key, max);
      if (!r.allowed) return { allowed: false, reason, retryAfterSeconds: WINDOW_SECONDS, scope: 'per-instance' };
    }
  }
  localBudgets.requests += 1;
  return { allowed: true, remaining: Math.max(0, limits.dailyBudget - localBudgets.requests), scope: storeFailed ? 'per-instance (store failed)' : 'per-instance' };
}

/**
 * Count one BILLABLE call against its separate daily budget — this is the
 * EXTERNAL-INFERENCE AUTHORIZATION gate. Kind ∈ llm | embedding |
 * transcription. Global (shared store) when configured, per-instance
 * otherwise — honestly labeled via the scope field.
 *
 * PRODUCTION ACTIVATION POLICY (v2.6.2): a PAID provider (openai) may never
 * consume a billable budget without the distributed protection store —
 * configured AND healthy. Unconditional: RATE_LIMIT_REQUIRED cannot relax
 * it (it is implied for paid), the per-instance fallback is never accepted
 * as distributed protection for paid calls, and a missing, malformed,
 * unreachable or partially-failing store blocks paid external inference.
 * Free providers are unaffected.
 * @param {{kind:'llm'|'embedding'|'transcription', limits:{dailyBudget:number}, provider?:string, transport?:{fetch:Function}}} args
 * @returns {Promise<{allowed:boolean, budget:'llm'|'embedding'|'transcription', scope:'global'|'per-instance'|'not-configured', reason?:'distributed-protection-required'|'daily-budget', retryAfterSeconds?:number, consumed:number}>}
 */
export async function consumeBudget({ kind, limits, provider, transport }) {
  rollDay();
  // FAIL-CLOSED FIRST: paid external inference requires the shared store,
  // by default and always. Missing or malformed configuration cannot enable
  // a paid provider.
  if (provider === 'openai' && !sharedStoreConfigured()) {
    recordStore(false, 'paid budget refused: distributed protection store not configured');
    return { allowed: false, budget: kind, scope: 'not-configured', reason: 'distributed-protection-required', retryAfterSeconds: DAY_SECONDS, consumed: 0 };
  }
  const key = 'budget:' + kind + ':' + new Date().toISOString().slice(0, 10);
  if (sharedStoreConfigured()) {
    const count = await redisWindowIncr(key, DAY_SECONDS, transport);
    if (count == null) {
      recordStore(false, 'store unreachable or malformed response');
      // Redis failure blocks EXTERNAL paid inference (always) while free
      // providers degrade to per-instance budgets.
      if (provider === 'openai') {
        return { allowed: false, budget: kind, scope: 'global', reason: 'distributed-protection-required', retryAfterSeconds: WINDOW_SECONDS, consumed: 0 };
      }
    } else if (count > limits.dailyBudget) {
      recordStore(true);
      return { allowed: false, budget: kind, scope: 'global', reason: 'daily-budget', retryAfterSeconds: DAY_SECONDS, consumed: count - 1 };
    } else {
      recordStore(true);
      if (kind === 'llm') localLLMReservations += 1;
      return { allowed: true, budget: kind, scope: 'global', consumed: count };
    }
  }
  const current = ++localBudgets[kind];
  if (kind === 'llm' && current <= limits.dailyBudget) localLLMReservations += 1;
  return { allowed: current <= limits.dailyBudget, budget: kind, scope: 'per-instance', reason: current > limits.dailyBudget ? 'daily-budget' : undefined, retryAfterSeconds: current > limits.dailyBudget ? DAY_SECONDS : undefined, consumed: current };
}

/**
 * Back-compat synchronous wrapper used by the assistant pipeline before a
 * chat attempt: consumeBudget({kind:'llm'}) without a transport.
 * @param {{dailyBudget:number}} limits
 * @returns {boolean} false when the LLM budget is exhausted (per-instance view).
 */
export function consumeModelCall(limits) {
  rollDay();
  localBudgets.llm += 1;
  const allowed = localBudgets.llm <= limits.dailyBudget;
  if (allowed) localLLMReservations += 1;
  return allowed;
}

/** Calls consumed today by budget kind (status reporting; no personal data). */
export function budgetSnapshot() {
  rollDay();
  return { day: localBudgets.day, llm: localBudgets.llm, embedding: localBudgets.embedding, transcription: localBudgets.transcription, requests: localBudgets.requests, store: getStoreHealth() };
}

/**
 * Per-instance LLM model calls consumed today. Used by the opt-in live
 * verification (tests/live.mjs) to bound its model-call budget. (v2.6.2 fix:
 * this export was referenced by tests/live.mjs but missing in v2.6.1, which
 * broke `npm run test:ai:live` at import time — a real defect, now closed.)
 */
export function modelCallCount() {
  rollDay();
  return localLLMReservations;
}
