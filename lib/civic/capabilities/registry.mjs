/**
 * Centralized typed capability registry (Prompt 06, Phase 2).
 *
 * ONE source of truth for every capability claim in the product, the judge
 * portal, and the submission documents. Distinguishes:
 *   implementation  — code exists in this repository
 *   localTested     — verified by the offline suite on real local components
 *   deployedConfig  — the production deployment is configured for it
 *   runtimeVerified — a REAL runtime execution was observed and recorded
 *   verifiedAt/Env  — when and where that verification happened
 *   limitations     — honest weaknesses that remain
 *
 * Consumers MUST render from this module; no consumer may invent a status.
 * A capability with `runtimeVerified: null` is honestly NOT claimed as live.
 */

export const CAPABILITY_STATUS = Object.freeze({
  IMPLEMENTED: 'implemented',
  PLANNED: 'planned',
  NOT_APPLICABLE: 'not-applicable',
});

export const RUNTIME_STATE = Object.freeze({
  VERIFIED: 'runtime-verified',
  UNVERIFIED: 'configured-unverified',
  DISABLED: 'disabled',
  NOT_CONFIGURED: 'not-configured',
  LOCAL_ONLY: 'local-verification-only',
});

/**
 * @typedef {Object} Capability
 * @property {string} id
 * @property {string} area
 * @property {string} title
 * @property {'implemented'|'planned'|'not-applicable'} implementation
 * @property {boolean} localTested
 * @property {boolean} deployedConfig    production deployment configured for it
 * @property {'runtime-verified'|'configured-unverified'|'disabled'|'not-configured'|'local-verification-only'|null} runtime
 * @property {string|null} verifiedAt    ISO date of the last real verification
 * @property {string|null} verifiedEnv    where that verification ran
 * @property {string} algorithm          the actual technique or model
 * @property {string} artifact           supporting evidence artifact
 * @property {string[]} limitations      honest limitations (never dropped)
 */

/** @type {Capability[]} */
export const capabilities = [
  {
    id: 'deterministic-engine',
    area: 'Core engine',
    title: 'Three-valued deterministic comparison and conditional rules',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: true,
    runtime: 'runtime-verified',
    verifiedAt: '2026-12-14',
    verifiedEnv: 'offline regression suite (429/429 offline suite — public/reports/evaluation.json; count guarded by SYNC-01 against drift)',
    algorithm: 'Normalization + explicit UNKNOWN three-valued logic; deterministic findings outrank model confidence',
    artifact: 'public/reports/evaluation.json',
    limitations: ['19 rule mappings are DRAFT — none specialist-reviewed', 'No government circular ingestion automation'],
  },
  {
    id: 'browser-ocr',
    area: 'Document intelligence',
    title: 'Browser-local OCR (Tesseract.js) + PDF.js extraction',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: true,
    runtime: 'runtime-verified',
    verifiedAt: '2026-12-14',
    verifiedEnv: 'local benchmark on FROZEN synthetic fixtures (name 19/20, DOB 18/20, classification 16/20; the measured average latency lives in public/reports/ocr-evaluation.json — machine-dependent, never hardcoded here; accuracy numbers guarded by SYNC-03)',
    algorithm: 'Tesseract.js 5 worker OCR; PDF.js 4.10 text/first-page-OCR; magic-byte validation',
    artifact: 'public/reports/ocr-evaluation.json',
    limitations: ['The 4 cropped-variant fixtures classify as honest UNKNOWN (heading cropped away) — never guessed', 'Rotation and cropped documents degrade recognition', 'OCR language assets load from public CDNs (requires network)'],
  },
  {
    id: 'bm25-retrieval',
    area: 'Retrieval',
    title: 'Multilingual BM25 keyword retrieval',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: true,
    runtime: 'runtime-verified',
    verifiedAt: '2026-12-11',
    verifiedEnv: 'local held-out benchmark (Hit@5 19/20; MRR 0.950)',
    algorithm: 'BM25 over clause-level chunks; Bengali/English/Banglish normalization',
    artifact: 'public/reports/evaluation.json (retrieval section)',
    limitations: ['20-query held-out set only', 'Keyword overlap cannot prove full support for compound requests'],
  },
  {
    id: 'hashed-hybrid-retrieval',
    area: 'Retrieval',
    title: 'Hybrid retrieval: BM25 + hashed-vector fallback + RRF + rerank',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: true,
    runtime: 'runtime-verified',
    verifiedAt: '2026-12-11',
    verifiedEnv: 'local held-out benchmark (Hit@5 19/20 — parity with BM25, not superiority)',
    algorithm: 'RRF fusion of BM25 and deterministic hashed lexical vectors (NOT neural embeddings) + MMR variant',
    artifact: 'public/reports/evaluation.json (retrieval section)',
    limitations: ['Hashed vectors are NOT neural embeddings', 'Hybrid has NOT beaten BM25 on the small benchmark', 'No neural embedding provider configured or verified'],
  },
  {
    id: 'neural-embeddings',
    area: 'Retrieval',
    title: 'Neural multilingual embeddings',
    implementation: 'planned',
    localTested: false,
    deployedConfig: false,
    runtime: 'not-configured',
    verifiedAt: null,
    verifiedEnv: null,
    algorithm: 'No embedding provider is configured; the semantic path uses the deterministic hashed fallback',
    artifact: 'lib/civic/retrieval/semantic.mjs (honest fallback manifest)',
    limitations: ['Not implemented as a live capability; never claimed', 'Would require an authorized provider and a measured benefit over BM25'],
  },
  {
    id: 'llm-generation',
    area: 'AI assistant',
    title: 'Server-side gated LLM generation (provider abstraction)',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: false,
    runtime: 'local-verification-only',
    verifiedAt: '2026-12-14',
    verifiedEnv: 'strict 7-category live verification (npm run test:ai:live, 8/8 categories with real model calls) + frozen 10-case multilingual live-AI evaluation (npm run test:live:eval, 10/10 — bn/en/banglish, validated claims, rejected ungrounded claims, injection isolated deterministically) on glm-4-plus via the host-local sandbox SDK — HOST-LOCAL SANDBOX ONLY, never the production deployment (public/reports/live-ai-evaluation.json)',
    algorithm: 'Structured JSON generation; validated claims + verbatim evidence; engine abstentions override the model',
    artifact: 'tests/live.mjs (strict categories; live-designated cases blocked-never-passed when unconfigured) + scripts/eval-live-ai.mjs',
    limitations: [
      'The model never authors the visible answer',
      'The PRODUCTION DEPLOYMENT has no LLM credentials — the assistant runs the labeled offline deterministic path there; live generation is verified on the development sandbox only',
      'No Bengali-specific generation quality benchmark exists',
      'Paid inference fails closed when required distributed rate-limit protection is unconfigured, unreachable or malformed',
    ],
  },
  {
    id: 'privacy-guard',
    area: 'Privacy',
    title: 'Defense-in-depth outbound privacy guard (JS recognizers)',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: true,
    runtime: 'runtime-verified',
    verifiedAt: '2026-12-11',
    verifiedEnv: 'local 100-case privacy benchmark (0/71 observed leakage with combined layers)',
    algorithm: 'Browser minimization → JS recognizers → (optional Presidio) → placeholder anonymization → outbound validation',
    artifact: 'public/reports/privacy-evaluation.json',
    limitations: ['Benchmark covers fictional Bangladeshi formats only', 'Absence of detected PII never proves input is anonymous'],
  },
  {
    id: 'presidio-service',
    area: 'Privacy',
    title: 'Microsoft Presidio Python service (Bangladesh recognizers)',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: false,
    runtime: 'local-verification-only',
    verifiedAt: '2026-12-11',
    verifiedEnv: 'local pytest 23/23 (service runs on its own host; cannot run on the Vercel runtime)',
    algorithm: 'FastAPI Presidio analyzer/anonymizer with BD NID, phone, passport recognizers',
    artifact: 'public/reports/privacy-evaluation.json',
    limitations: ['NOT deployed publicly — the app honestly reports it unavailable', 'JS recognizers remain the production boundary'],
  },
  {
    id: 'supabase-auth-review',
    area: 'Human review',
    title: 'Supabase authentication + PostgreSQL human-review workflow',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: false,
    runtime: 'local-verification-only',
    verifiedAt: '2026-12-11',
    verifiedEnv: 'embedded PostgreSQL 16 via pgserver + Supabase auth shim (54/54 RLS + workflow matrix incl. migration 0004 negative authorization tests; count guarded by SYNC-02)',
    algorithm: 'RLS deny-by-default + transactional SQL functions + append-only audit chain (prev_hash-bound)',
    artifact: 'public/reports/supabase-rls.json',
    limitations: ['Hosted Supabase is NOT configured — no hosted login or persistence exists in production', 'Local tests use an auth shim, not the hosted platform', 'Auth callback cookie pattern unit-tested 10/10; hosted end-to-end unverifiable without credentials'],
  },
  {
    id: 'voice-input',
    area: 'Voice',
    title: 'Voice recording + server-side transcription',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: false,
    runtime: 'local-verification-only',
    verifiedAt: '2026-12-12',
    verifiedEnv: 'provider-aware benchmark on the selected zai provider through the production transcribeAudio() path (English WER 3.1%, 8/10) — HOST-LOCAL SANDBOX ONLY, never the production deployment',
    algorithm: 'MediaRecorder → bounded /api/transcribe under an EXPLICIT AI_TRANSCRIPTION_ENABLED=true gate → ONE canonical transcription provider identity for capability reporting, authorization, rate limit, budget and invocation; strict MIME↔container validation with a server-verified FORMAT POLICY (WAV/RIFF, WebM/EBML Info, MP4/mvhd measured server-side; Ogg/MP3 rejected as unverifiable — every accepted container is measured, unmeasurable audio is rejected, never client-trusted); server-enforced consent',
    artifact: 'public/reports/voice-evaluation.json (provider-aware run)',
    limitations: [
      'Voice requires an EXPLICIT AI_TRANSCRIPTION_ENABLED=true opt-in: an unset variable never enables it, and the production deployment has no transcription credentials, so the microphone action renders clearly disabled with the exact owner action',
      'Bengali WER 159.8% and Banglish WER 100% on the sandbox provider (2026-12-12 provider-aware run) — English-only label; the sandbox provider is never presented as a multilingual demonstration; no language is claimed verified for the openai provider (no authorized credentials, nothing measured)',
      'Audio leaves the browser before redaction (disclosed and consented)',
      'Typed multilingual questions remain fully available',
    ],
  },
  {
    id: 'distributed-ratelimit',
    area: 'Security',
    title: 'Shared rate limiting and call budgets (Upstash Redis REST)',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: false,
    runtime: 'not-configured',
    verifiedAt: null,
    verifiedEnv: null,
    algorithm: 'Upstash /multi-exec atomic INCR+EXPIRE NX (two-dimensional REST transaction; BOTH command results validated); PAID external inference requires the shared store UNCONDITIONALLY (v2.6.2 activation policy — unconfigured/malformed/unreachable/partial stores block paid calls, with conservative paid budgets by default and provider-specific budget kinds); general request abuse protection separated from paid authorization; HMAC identifiers',
    artifact: 'tests/suites/ai.mjs + privacyGuard.mjs (validated transport seams incl. 25-request concurrency seam)',
    limitations: ['No real Upstash credentials exist — real-store concurrency is UNVERIFIED (transport tests are seams, not service verification)', 'Without the store, windows are per-instance only and paid inference is blocked outright — protection is mandatory by default, not behind RATE_LIMIT_REQUIRED'],
  },
  {
    id: 'letters-export',
    area: 'Citizen workflow',
    title: 'Bilingual clarification letters + export + session clearing',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: true,
    runtime: 'runtime-verified',
    verifiedAt: '2026-12-11',
    verifiedEnv: 'production build browser verification (letters, export, clearing)',
    algorithm: 'Deterministic editable templates; evidence-linked; citizen-initiated only',
    artifact: 'public/reports/evaluation.json (letters suite)',
    limitations: ['Never submitted automatically to any office'],
  },
  {
    id: 'evidence-registry',
    area: 'Evidence',
    title: 'Versioned official-source evidence registry',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: true,
    runtime: 'runtime-verified',
    verifiedAt: '2026-12-11',
    verifiedEnv: 'registry integrity regression (12 sources, 28 clause chunks, corpus hash)',
    algorithm: 'Zod-validated registry; verbatim passages; per-source access status; document hashes',
    artifact: 'public/reports/source-registry.json',
    limitations: ['0 specialist-reviewed records', '1 discovery-only source (SRC-05) is not evidence', '5 sources environment-blocked at retrieval time'],
  },
  {
    id: 'mcp-server',
    area: 'Integration',
    title: 'MCP server: exactly three read-only tools over stdio (JSON-RPC 2.0)',
    implementation: 'implemented',
    localTested: true,
    deployedConfig: false,
    runtime: 'local-verification-only',
    verifiedAt: '2026-12-14',
    verifiedEnv: 'real client/server acceptance (37/37: initialize handshake, exactly-three tools, all three tools executed against the live server, permissions and negative security tests) — public/reports/mcp-validation.json',
    algorithm: 'stdio transport; search_evidence reuses the assistant hybrid retrieval (same redaction pipeline); get_source returns registry provenance; get_report reads a fixed allowlist of generated artifacts; zod-validated bounded arguments; no write tool exists',
    artifact: 'public/reports/mcp-validation.json',
    limitations: [
      'The MCP server is a LOCAL stdio service (node mcp/server.mjs) — it is not exposed as an HTTP endpoint on the Vercel deployment',
      'Only three read-only tools exist by design; write/mutate operations are impossible through this surface',
    ],
  },
];

/** Find a capability by id (throws — silent unknowns hide lies). */
export function capability(id) {
  const c = capabilities.find((x) => x.id === id);
  if (!c) throw new Error('unknown capability: ' + id);
  return c;
}

/**
 * Honest one-line status for badges: never a global "implemented" badge.
 * @param {string} id
 */
export function capabilityBadge(id) {
  const c = capability(id);
  if (c.implementation !== 'implemented') return { tone: 'neutral', label: 'Planned — not implemented' };
  switch (c.runtime) {
    case 'runtime-verified': return { tone: 'green', label: 'Runtime-verified (' + c.verifiedEnv.split('(')[0].trim() + ')' };
    case 'local-verification-only': return { tone: 'amber', label: 'Implemented + locally verified — not deployed' };
    case 'configured-unverified': return { tone: 'amber', label: 'Configured — runtime not yet verified' };
    case 'disabled': return { tone: 'neutral', label: 'Safely disabled' };
    case 'not-configured': return { tone: 'neutral', label: 'Not configured on this deployment' };
    default: return { tone: 'neutral', label: 'Implementation only' };
  }
}

/** Machine-readable export for the submission package and judge portal. */
export function capabilityMatrix() {
  return {
    generatedAt: new Date().toISOString(),
    rule: 'Implementation status, local tests, deployment configuration and runtime verification are SEPARATE fields; a single global "implemented" badge is forbidden.',
    count: capabilities.length,
    implemented: capabilities.filter((c) => c.implementation === 'implemented').length,
    planned: capabilities.filter((c) => c.implementation === 'planned').length,
    runtimeVerified: capabilities.filter((c) => c.runtime === 'runtime-verified').length,
    localOnly: capabilities.filter((c) => c.runtime === 'local-verification-only').length,
    notConfigured: capabilities.filter((c) => c.runtime === 'not-configured').length,
    capabilities,
  };
}
