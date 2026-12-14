# Architecture

The recommended multi-service FastAPI/PostgreSQL stack was reduced to a deployable Next.js application on Vercel (the canonical deployment) and a browser-local synthetic case workspace — Next.js 16 with React 19 and TypeScript. This avoids an unavailable managed Python backend and a persistent sensitive identity store. (Historical note: the earliest build targeted a Cloudflare Worker through the Vinext framework; that path remains in the repository for reference only and is NOT the deployment target.)

```mermaid
flowchart TD
  A[Watermarked synthetic file] --> B[Browser OCR or PDF text]
  B --> C[Citizen confirms fields]
  C --> D[Deterministic three-valued comparison]
  S[Official evidence registry] --> R[Versioned clause-level mappings]
  R --> D
  R --> Q[Hybrid retrieval: BM25 + hashed vectors + RRF]
  D --> F[Inspectable finding]
  Q --> F
  Q --> G[Privacy redaction → gates → grounded generation]
  G --> F
  F --> J[Citizen evidence timeline]
  F --> L[Editable evidence-linked clarification draft]
```

## Components
- `components/civic/app.tsx`: citizen views (including the multilingual assistant), session state, local upload handling, confirmation, exports.
- `lib/civic/engine.mjs`: source registry, clause mappings, strict normalization, extraction, three-valued conditions (TRUE/FALSE/UNKNOWN), conservative abstention, evidence-linked bilingual letter templates.
- `lib/civic/evidence/`: Zod-validated source and evidence schemas, invariant checks, and the canonical registry (12 sources, 28 clause-level evidence chunks with SHA-256 content hashes; snapshots and hashes archived under `docs/evidence-snapshots/`).
- `lib/civic/lang.mjs`: Bengali/English/Banglish/mixed-script normalization, script and language detection, negation-preserving tokenization, and the versioned passport-domain alias dictionary with clitic-tolerant matching.
- `lib/civic/retrieval/`: `bm25.mjs` (exact BM25 formula, k1=1.2, b=0.75, dev-split-tuned only), `semantic.mjs` (provider abstraction: OpenAI-compatible neural embeddings when credentials exist; otherwise a clearly labeled deterministic hashed n-gram lexical fallback at 1024 dims with a 0.1 noise floor, versioned manifest — hashed vectors, never claimed as neural embeddings), `hybrid.mjs` (RRF fusion k=60, scope/conflict checks, deterministic reranker, optional MMR λ=0.7, compound-query decomposition).
- `lib/civic/intent.mjs`, `lib/civic/privacy.mjs`: multilingual intent detection over the alias dictionary; pre-inference redaction (names, identifiers, dates, phones, emails, URLs).
- `lib/civic/ai/`: server-side provider abstraction (`openai` for any OpenAI-compatible endpoint; `zai` sandbox SDK), in-memory rate limits and daily budget with hashed keys, structured-output schema + robust JSON extraction, claim-level and citation validation, and the answer orchestrator with its three gates (uncertain-query abstention, no-evidence abstention, deterministic-authority override). No mock provider exists; without credentials the assistant returns a labeled offline summary.
- `app/api/evidence/route.ts`, `app/api/assistant/route.ts`: GET registry / POST request evaluation; POST assistant answers with redaction, gates, validation, and limits. Request text max 2,000 characters; JSON body max 12,000 characters.
- `public/reports`: generated benchmark (build-time provenance), source registry with evidence and embedding manifests, submission docs, screenshots, source archive.
- `migrations/001_proposed_schema.sql`: validated future schema. Not deployed.

## Runtime model
Tesseract.js 5.1.1 with eng+ben OCR; PDF.js 4.10.38 for PDF parsing. These are pinned external CDN imports and need network access. The retrieval stack (normalization, BM25, hashed-vector lexical search, fusion, reranking) is fully local and deterministic; no vector database is required at the current corpus scale. LLM inference is optional and server-side only: live when a provider is configured (verified on glm-4-plus in the sandbox build), labeled offline otherwise. No fine-tuning, Graph RAG, or autonomous agents are runtime dependencies. A read-only MCP server (exactly three tools) ships in the repository as a separate LOCAL stdio service (see docs/MCP_SERVER.md) — it is not a runtime dependency of the deployed application.

## Data boundaries
File bytes and raw OCR remain browser-local. The checker and assistant APIs receive question text (redacted of personal data before any external model call) and conditions; nothing is logged or persisted server-side, and assistant responses are no-store. No case records are written on the server. Platform identity controls private Site access; no separate user case-account system exists. UI state uses sessionStorage; only language preference persists via localStorage.

## Traceability
Source ID → source version → passage / clause (SHA-256 hashed) → draft rule version → user-reported context or confirmed field → status → explanation → user-controlled action. Retrieval results carry per-retriever ranks, RRF and rerank scores, and the provider/mode used. The specialist-review stage is pending and remains visibly labeled. Case documents are not authenticated government records.
