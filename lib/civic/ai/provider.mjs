import { sharedStoreConfigured, consumeBudget } from './limits.mjs';

/**
 * Server-side AI provider abstraction. Server-only: never import from client
 * components, never expose credentials through NEXT_PUBLIC_* or API responses.
 * Providers:
 *  - "openai" — OpenAI-compatible chat completions API (OPENAI_API_KEY,
 *    optional OPENAI_BASE_URL, model AI_CHAT_MODEL; GEMINI_API_KEY works only
 *    on Google's official OpenAI-compatible endpoint).
 *  - "zai" — the sandbox development SDK, for local demonstration inference
 *    where sandbox credentials exist. It is NOT a production deployment.
 *
 * Honest status contract (Phase 2.1). States:
 *   DISABLED              AI_ENABLED=false
 *   NOT_CONFIGURED        required credentials are absent on this host
 *   CONFIGURED_UNVERIFIED credentials present; no verified model call yet
 *   LIVE_VERIFIED         a real inference call succeeded; the actual model
 *                         identifier returned by the provider is recorded
 *   PROVIDER_UNAVAILABLE  the last real call failed (with a bounded TTL)
 *   OFFLINE_FALLBACK      callers fall back to the deterministic path
 *
 * Rendering a status NEVER makes an inference call: it uses the cached probe
 * and the recorded verification only. Live verification happens either on a
 * real assistant request or through the explicit controlled smoke test
 * (verifyProvider). No mock provider exists anywhere in this module.
 */

export const AI_DEFAULTS = Object.freeze({
  chatModel: 'gpt-4o-mini',
  embeddingModel: 'text-embedding-3-small',
  timeoutMs: 20000,
  maxOutputTokens: 900,
  maxRequestsPerSession: 10,
  maxRequestsPerIp: 20,
  dailyBudget: 500,
});

/**
 * Conservative defaults for PAID providers (v2.6.2 production activation
 * policy): public paid inference starts from tighter request and daily
 * budgets than the free path. Owners with spending authorization may still
 * set AI_MAX_REQUESTS_PER_SESSION / AI_MAX_REQUESTS_PER_IP / AI_DAILY_BUDGET
 * explicitly — an explicit owner value is an authorized decision, the
 * DEFAULT remains conservative.
 */
export const PAID_PROVIDER_LIMITS = Object.freeze({
  maxRequestsPerSession: 10,
  maxRequestsPerIp: 20,
  dailyBudget: 200,
});

/** Provider-failure TTL: after this window the state returns to unverified. */
const FAILURE_TTL_MS = 5 * 60 * 1000;
const GEMINI_OPENAI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';

// Never send a Gemini credential to a user-configured third-party origin.
function providerCredential(config, env = process.env) {
  return config.baseUrl === GEMINI_OPENAI_URL
    ? (env.GEMINI_API_KEY || env.OPENAI_API_KEY)
    : env.OPENAI_API_KEY;
}

/**
 * @param {Record<string,string|undefined>} [env]
 */
export function resolveAIConfig(env = process.env) {
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  const provider = env.AI_PROVIDER === 'zai' || env.AI_PROVIDER === 'openai'
    ? env.AI_PROVIDER
    : env.OPENAI_API_KEY ? 'openai' : 'zai';
  // Conservative defaults for paid providers; explicit owner values override.
  const limitDefaults = provider === 'openai' ? PAID_PROVIDER_LIMITS : AI_DEFAULTS;
  const config = {
    enabled: env.AI_ENABLED === 'false' || env.AI_ENABLED === '0' ? false : true,
    provider,
    chatModel: env.AI_CHAT_MODEL || (provider === 'zai' ? 'glm-4-plus' : AI_DEFAULTS.chatModel),
    embeddingModel: env.AI_EMBEDDING_MODEL || AI_DEFAULTS.embeddingModel,
    timeoutMs: num(env.AI_TIMEOUT_MS, AI_DEFAULTS.timeoutMs),
    maxOutputTokens: num(env.AI_MAX_OUTPUT_TOKENS, AI_DEFAULTS.maxOutputTokens),
    limits: {
      maxRequestsPerSession: num(env.AI_MAX_REQUESTS_PER_SESSION, limitDefaults.maxRequestsPerSession),
      maxRequestsPerIp: num(env.AI_MAX_REQUESTS_PER_IP, limitDefaults.maxRequestsPerIp),
      dailyBudget: num(env.AI_DAILY_BUDGET, limitDefaults.dailyBudget),
    },
  };
  if (provider === 'openai') {
    config.baseUrl = (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  }
  return config;
}

/**
 * One-time, cached probe: can the zai development SDK initialize here?
 * Configuration load only — never an inference call. Fails fast (4s guard).
 */
let zaiProbe = null;
export function probeZai() {
  if (!zaiProbe) {
    zaiProbe = Promise.race([
      import('z-ai-web-dev-sdk')
        .then((m) => { if (!m?.default?.create) throw new Error('zai sdk shape unexpected'); return m.default.create(); })
        .then(() => true)
        .catch(() => false),
      new Promise((resolve) => setTimeout(() => resolve(false), 4000)),
    ]);
  }
  return zaiProbe;
}

/** Recorded verification state (module-level; per runtime instance). */
let verification = { provider: null, state: null, verifiedModel: null, verifiedAt: null, error: null, expiresAt: null };

/** Record a successful real inference with the model the provider reported. */
export function recordVerification(provider, model, requestedModel = model) {
  verification = { provider, state: model ? 'LIVE_VERIFIED' : 'CONFIGURED_UNVERIFIED', requestedModel, verifiedModel: model || null, verifiedAt: new Date().toISOString(), error: null, expiresAt: null };
}

/** Record a provider failure with a bounded TTL. */
export function recordProviderFailure(provider, error) {
  verification = { provider, state: 'PROVIDER_UNAVAILABLE', verifiedModel: null, verifiedAt: new Date().toISOString(), error: 'Provider temporarily unavailable; check server configuration and connectivity', expiresAt: Date.now() + FAILURE_TTL_MS };
}

/** Test-only reset of recorded verification. */
export function resetVerificationForTest() {
  verification = { provider: null, state: null, verifiedModel: null, verifiedAt: null, error: null, expiresAt: null };
}

/** The recorded verification (never includes credentials). */
export function getVerification() {
  const v = { ...verification };
  if (v.expiresAt && v.expiresAt <= Date.now()) {
    return { provider: null, state: null, verifiedModel: null, verifiedAt: null, error: null, expiresAt: null };
  }
  return v;
}

function validProviderEndpoint(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash; } catch { return false; }
}

function failureActive(provider) {
  const v = getVerification();
  return v.provider === provider && v.state === 'PROVIDER_UNAVAILABLE';
}

/**
 * Honest availability status. Safe to expose through the API (no secrets, no
 * inference). Async only because the zai configuration probe is.
 * @param {ReturnType<typeof resolveAIConfig>} [config]
 */
export async function providerStatus(config = resolveAIConfig()) {
  if (!config.enabled) {
    return { state: 'DISABLED', provider: config.provider, available: false, verifiedModel: null, verifiedAt: null, chatModel: config.chatModel, reason: 'AI_ENABLED is false', mode: 'offline' };
  }
  const v = getVerification();
  const verified = () => v.provider === config.provider && v.state === 'LIVE_VERIFIED' && v.verifiedModel && v.requestedModel === config.chatModel;
  const liveStatus = () => ({ state: 'LIVE_VERIFIED', provider: config.provider, available: true, verifiedModel: v.verifiedModel, verifiedAt: v.verifiedAt, chatModel: v.verifiedModel, reason: '', mode: 'live' });
  if (config.provider === 'openai') {
    if (!validProviderEndpoint(config.baseUrl)) {
      return { state: 'NOT_CONFIGURED', provider: 'openai', available: false, verifiedModel: null, verifiedAt: null, chatModel: config.chatModel, reason: 'OPENAI_BASE_URL must be an HTTPS endpoint without embedded credentials', mode: 'offline' };
    }
    if (!providerCredential(config)) {
      return { state: 'NOT_CONFIGURED', provider: 'openai', available: false, verifiedModel: null, verifiedAt: null, chatModel: config.chatModel, reason: 'Provider API key is not set (OPENAI_API_KEY, or GEMINI_API_KEY on the official Google endpoint)', mode: 'offline' };
    }
    // Production activation policy (v2.6.2): missing or malformed store
    // configuration CANNOT enable a paid provider — the key alone never
    // activates paid inference.
    if (!sharedStoreConfigured()) {
      return { state: 'NOT_CONFIGURED', provider: 'openai', available: false, verifiedModel: null, verifiedAt: null, chatModel: config.chatModel, reason: 'Provider API key is set, but paid inference is NOT activated: the distributed spending/abuse protection store (Upstash Redis REST) is not configured. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN to activate the paid provider.', mode: 'offline' };
    }
    if (verified()) return liveStatus();
    if (failureActive('openai')) {
      return { state: 'PROVIDER_UNAVAILABLE', provider: 'openai', available: false, verifiedModel: null, verifiedAt: null, chatModel: config.chatModel, reason: getVerification().error, mode: 'offline' };
    }
    return { state: 'CONFIGURED_UNVERIFIED', provider: 'openai', available: true, verifiedModel: null, verifiedAt: null, chatModel: config.chatModel, reason: 'credentials present; no verified model call yet', mode: 'unverified' };
  }
  // zai: configured only where the sandbox SDK initializes (probe = config
  // load, not inference). A zai verification is a host-local demonstration,
  // never a production deployment claim.
  const ok = await probeZai();
  if (!ok) {
    return { state: 'NOT_CONFIGURED', provider: 'zai', available: false, verifiedModel: null, verifiedAt: null, chatModel: config.chatModel, reason: 'sandbox SDK credentials not present on this host', mode: 'offline' };
  }
  if (verified()) return liveStatus();
  if (failureActive('zai')) {
    return { state: 'PROVIDER_UNAVAILABLE', provider: 'zai', available: false, verifiedModel: null, verifiedAt: null, chatModel: config.chatModel, reason: getVerification().error, mode: 'offline' };
  }
  return { state: 'CONFIGURED_UNVERIFIED', provider: 'zai', available: true, verifiedModel: null, verifiedAt: null, chatModel: config.chatModel, reason: 'sandbox SDK present on this host; no verified model call yet (host-local demonstration, not a production deployment)', mode: 'unverified' };
}

/**
 * Controlled verification smoke test: one bounded real inference call
 * ("reply PONG"), recording the actual model identifier the provider reports.
 * Callers must rate-limit this. Never used to render passive status.
 * @param {ReturnType<typeof resolveAIConfig>} [config]
 */
export async function verifyProvider(config = resolveAIConfig()) {
  if (!config.enabled) return { state: 'DISABLED', verified: false, model: null, content: '', error: 'AI_ENABLED is false' };
  try {
    const status = await providerStatus(config);
    if (!status.available) throw new Error('Provider not available');
    const budget = await consumeBudget({ kind: 'llm', limits: config.limits, provider: config.provider });
    if (!budget.allowed) throw new Error('Provider budget/protection refused smoke test');
    const content = await chatCompletion([{ role: 'user', content: 'Return exactly this JSON object: {"pong":true}' }], config);
    if (JSON.parse(String(content))?.pong !== true) throw new Error('Unexpected smoke response');
    const v = getVerification();
    if (!v.verifiedModel) throw new Error('Provider did not report a model identifier');
    return { state: 'LIVE_VERIFIED', verified: true, model: v.verifiedModel, content: String(content).slice(0, 40), verifiedAt: v.verifiedAt, error: null };
  } catch (err) {
    recordProviderFailure(config.provider, 'smoke failed');
    return { state: 'PROVIDER_UNAVAILABLE', verified: false, model: null, content: '', error: 'Smoke test failed: configuration, budget, transport, or response validation' };
  }
}

/**
 * Call the configured chat provider. Returns ONLY message content. Records
 * the actual model identifier reported by the provider on success, and the
 * failure state on transport errors.
 * @param {{role:'system'|'user'|'assistant',content:string}[]} messages
 * @param {ReturnType<typeof resolveAIConfig>} [config]
 */
export async function chatCompletion(messages, config = resolveAIConfig()) {
  if (!config.enabled) throw new Error('AI is disabled');
  if (config.provider === 'openai') {
    const apiKey = providerCredential(config);
    if (!apiKey) throw new Error('Provider API key is not configured');
    if (!validProviderEndpoint(config.baseUrl)) throw new Error('Invalid HTTPS provider endpoint');
    // Hard boundary (v2.6.2): the external paid call itself refuses to run
    // without distributed protection — no caller can enable paid inference
    // without the shared store, whatever the configuration path.
    if (!sharedStoreConfigured()) {
      throw new Error('Paid provider not activated: distributed spending/abuse protection (Upstash Redis REST) is not configured');
    }
    try {
      const res = await fetch(config.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
        body: JSON.stringify({
          model: config.chatModel,
          messages,
          max_tokens: config.maxOutputTokens,
          temperature: 0.2,
          response_format: { type: 'json_object' },
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (!res.ok) throw new Error('Chat provider error: HTTP ' + res.status);
      const json = await res.json();
      const content = json.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) throw new Error('Chat provider returned no content');
      recordVerification('openai', typeof json.model === 'string' ? json.model : null, config.chatModel);
      return content;
    } catch (err) {
      recordProviderFailure('openai', err?.message || err);
      throw err;
    }
  }
  // zai (sandbox development provider; host-local demonstration)
  try {
    const mod = await import('z-ai-web-dev-sdk');
    const ZAI = mod.default;
    const zai = await ZAI.create();
    const completion = await zai.chat.completions.create({
      messages,
      thinking: { type: 'disabled' },
    });
    const content = completion.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('Chat provider returned no content');
    recordVerification('zai', typeof completion.model === 'string' ? completion.model : null, config.chatModel);
    return content;
  } catch (err) {
    recordProviderFailure('zai', err?.message || err);
    throw err;
  }
}
