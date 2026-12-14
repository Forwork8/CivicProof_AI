# CivicProof AI — One-Page Project Summary

**Team AGI · International AI Builders Congress 2026 · CivicSphere AI / Transparent Government challenge**
**Independent prototype. Synthetic documents only. No government affiliation, no real citizen data.**

## 1. The citizen problem and target users

Bangladesh citizens preparing an e-Passport re-issue face preparation barriers that an online portal does not remove: identity fields that differ between documents (a one-letter name mismatch), documentation rules that change with circumstances (lost passport, correction, marital change), and occasional counter requests the citizen cannot tie to any published instruction. The result is repeated trips, guesswork and a fear of doing something wrong. Target users: Bengali-first citizens preparing a passport re-issue (the initial scope), plus the clerks and reviewers who need a legible, evidence-linked preparation file — not a claim of eligibility.

## 2. The CivicProof solution

A bilingual (Bangla-first) browser workspace that makes the evidence visible BEFORE the office visit: document intelligence with human confirmation, a six-state conservative comparison, a conditional checklist that changes with the citizen's circumstances, an evidence-grounded assistant that quotes the exact official passages, a citizen-reported timeline, and an editable clarification letter that respectfully asks which published instruction applies. Nothing is ever submitted automatically; the citizen stays in control of every next action.

## 3. The Amina Rahman demonstration (reproducible, one click)

Two synthetic documents — NID "Amina Rahman", passport "Amina Rahaman", DOB consistent. The engine identifies the one-letter spelling discrepancy, preserves original and normalized values, applies the correction rules when "information is changing" is enabled, and drafts the bilingual clarification. An unsupported request ("a bank statement") is honestly answered with "needs official clarification" — missing information is never treated as proof that a request is unlawful.

## 4. Actual architecture (AI + deterministic, honestly separated)

- **Deterministic core (authoritative):** three-valued comparison (explicit UNKNOWN, never silently false), conditional requirement rules, BM25 + hashed-lexical-vector + RRF hybrid retrieval over a versioned registry of 12 official sources and 28 clause-level evidence chunks, editable letter templates.
- **AI layers (gated):** browser-local Tesseract OCR (Bengali/English); a server-side LLM generation path where the model NEVER authors the visible answer — validated claims + verbatim evidence only, engine abstentions override model confidence; optional voice input behind an explicit `AI_TRANSCRIPTION_ENABLED=true` opt-in with server-enforced consent, strict audio validation and server-measured duration for every accepted container (WAV/RIFF, WebM/EBML, MP4/mvhd; unverifiable audio is rejected).
- **Fail-closed security:** paid external inference requires the distributed rate-limit store unconditionally (v2.6.2 activation policy — unconfigured, malformed, unreachable or partial stores block it; conservative paid budgets by default); the deterministic offline workflow never depends on any external service.
- **Read-only MCP integration surface:** a local stdio server exposes exactly three tools — evidence search (the assistant's own retrieval, same PII redaction), source provenance, and generated-report summaries. There is no write, mutate or delete tool; arguments are schema-validated and bounded, and every negative case is tested.

## 5. Measured evaluation results (and limitations)

| Evidence | Result | Honest limitation |
|---|---|---|
| Offline regression | 429/429 | Developer-authored expectations |
| Behavioral browser suite | 130 checks, all viewports, both languages | Local build |
| Database permissions (RLS + workflow authority) | 54/54 on real PostgreSQL 16 | Hosted Supabase not configured |
| MCP server acceptance (read-only, exactly 3 tools) | 37/37 with a real stdio client | Local service, not a hosted endpoint |
| Retrieval (held-out) | Hit@5 19/20 · MRR 0.950 | 20-query benchmark; no neural embeddings |
| OCR (frozen synthetic fixtures) | name 19/20 · DOB 18/20 · type 16/20 | 4 cropped-heading variants honestly UNKNOWN; rotation degrades |
| Privacy benchmark | 0/71 observed leaks with all layers (incl. local Presidio service) | fictional formats only |
| Voice (provider-aware run) | English WER 3.1% | Bengali 159.8% / Banglish 100% — English-only, production voice disabled |
| LLM | strict live verification 8/8 + frozen evaluation 10/10 (glm-4-plus, validated claims; live-ai-evaluation.json) | development sandbox only; production runs the labeled offline path |

All artifacts are generated (`public/reports/*.json`), each carries a reproducible SHA-256 source fingerprint (`scripts/verify-reports.mjs`), and registry evidence numbers are drift-guarded by the SYNC-01..03 checks — no number above is hand-entered.

## 6. Privacy and uncertainty safeguards

Browser-local document processing (raw files and OCR never leave the browser); a defense-in-depth outbound privacy guard before any external inference; session state in memory only with explicit clearing; three-valued logic so unstated conditions stay UNKNOWN rather than false; every answer cites verbatim official passages; abstention with "needs official clarification" when evidence is missing; the workspace relay never persists anything to storage. Audio disclosure and consent are enforced server-side; audio never persists.

## 7. Business-model hypothesis (untested)

Free citizen preparation workspace (trust-building) → optional assisted-preparation and document-readiness review services for citizens (freemium) → licensing the evidence-grounding, audit and reviewer-workflow layer to legal-aid clinics, NGOs and (eventually, after specialist rule review and authorization) service desks as a preparation-integrity layer. No revenue exists today; no customer conversations are claimed.

## 8. Potential impact and next steps

Impact hypothesis: fewer wasted office trips, legible evidence files for clerks, and a respectful channel for clarifying unexpected document requests — starting with one service done honestly rather than many services done superficially. Next steps (owner/genuine human actions): qualified specialist review of the 19 draft rule mappings, official requirement confirmation, recorded 3-minute video, production credentials for the optional AI layers, and a real usability study with participants (none has occurred).

## 9. Team and canonical links

**Team AGI** (project lead: Adil). Canonical deployment: https://civic-ten-nu.vercel.app/ · Source of truth: https://github.com/Shamimhasan8/CivicProof_AI (every deployment publishes its version and deploying commit). The 3-minute video narration storyboard is VIDEO_SCRIPT.md — the video has NOT been recorded or uploaded. A historical ChatGPT Sites deployment exists as a non-canonical alternative only.

*One page. Every claim above is limited to what was actually executed and measured; nothing about users, customers, partnerships or legal authority is claimed.*
