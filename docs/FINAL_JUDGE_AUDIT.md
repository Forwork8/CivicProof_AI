# CivicProof AI — AI-Assisted Technical Judge Review and Internal Release Assessment (Prompt 06, Phase 12)

**Assessment provenance.** This is an AI-assisted adversarial technical review (Claude Sonnet) executed inside the project's development workflow — **not** an independent human audit and **not** official competition judging. No independent external measurement of any kind has occurred: benchmarks are developer-authored, evaluation labels are developer-generated, teammate feedback was informal, no specialist has reviewed the rule mappings, and no official rubric or score applies. The original document title ("Independent Judge Audit") overstated the independence of this assessment and was corrected in the v2.7.0 review-closure pass. The findings below remain useful as an adversarial self-check.

**Reviewer stance:** a skeptical technical judge simulation. **Date:** 2026-12-11 (assessment) · updated 2026-12-14 (terminology and metrics) · **Release at assessment:** v2.5.0 · Practice assessment only — no official rubric was available to this execution; no official score is claimed.

## Fifteen hard questions, answered from the implementation and measurements

1. **What important citizen problem is solved?** Citizens preparing Bangladesh e-Passport re-issue face inconsistent identity fields, conditional requirements (lost/stolen passports, corrections, marital changes), and occasionally unexpected demands at the counter. The preparation journey wastes trips. CivicProof surfaces the applicable official evidence BEFORE the visit and drafts a respectful clarification request when a demand is unsupported.
2. **Why is an existing government website insufficient?** The e-Passport portal lists requirements but does not compare a citizen's two documents, does not explain WHICH clause applies to WHICH circumstance, and offers no evidence trail for disputes. CivicProof adds cross-document comparison, conditional applicability (three-valued logic with explicit UNKNOWN), clause-level citations, and a citizen-reported journey — without ever impersonating or replacing the official channel.
3. **Meaningful innovation?** The inversion of authority: an LLM is available but NEVER authors the visible answer. Validated claims plus verbatim evidence are composed deterministically; the engine can overrule the model; unsupported requests abstain deterministically. This is the honest form of "AI understands, rules evaluate, evidence supports, humans decide, privacy protects."
4. **Where does runtime AI operate?** (a) Browser-local OCR (Tesseract.js, Bengali+English). (b) Optional server-side LLM generation behind privacy gates and budgets — live-verified once on the HOST-LOCAL SANDBOX provider (glm-4-plus — never a production claim; the deployment has no LLM credentials and runs the offline-labeled fallback). Voice transcription exists behind an explicit opt-in gate but the measured sandbox provider mangles Bengali (WER 159.8% on the 2026-12-12 provider-aware run) and stays honestly restricted.
5. **Why deterministic rules alongside AI?** Rules give auditable, reproducible decisions the citizen can contest; the model only phrases grounded findings. Without rules, a hallucinated requirement would be indistinguishable from a real one — the exact failure this product exists to prevent.
6. **Are the supporting sources applicable?** 12 registered sources, 5 retrieved with content (3 direct, 2 indexed), 28 clause-level records, 19 DRAFT rule mappings — every mapping carries source URL, clause, version, retrieval date. Zero specialist-reviewed: the demo states this on every relevant surface.
7. **What happens when evidence is missing?** Explicit abstention ("Needs official clarification") and a clarification-letter draft; retrieval returning nothing gates the model entirely. An unknown publication date is labeled unverified, never treated as "unpublished."
8. **What prevents unsupported legal claims?** Citation validation against the retrieved context, ungrounded-claim rejection, engine-authority overrides, compound-question decomposition, and adversarial regression (30/30 injection probes rejected in the fresh challenge set).
9. **What protects citizen information?** Browser-local OCR; sessionStorage minimization; redaction before any provider call (Bengali-digit dates and labeled addresses now covered after the challenge-200 finding); Presidio as optional defense-in-depth; 0/71 observed leakage on the fiction benchmark with the full pipeline. No hosted persistence exists (unconfigured), so no real case data is stored anywhere.
10. **Independently measured?** Nothing is independently measured. All benchmarks are developer-authored; labels are developer-generated; no external audit, no user study with participants (a complete kit is provided instead), no specialist review. This is stated plainly.
11. **What remains locally tested only?** Supabase auth + PostgreSQL workflow (54/54 on embedded PostgreSQL 16 with an auth shim, incl. migration 0004 negative authorization tests), Presidio service (23/23 local), Upstash shared rate limiting (transport-level wire-format tests), live provider smoke (one sandbox invocation).
12. **How would it scale?** Static-first Vercel deployment; the deterministic engine is O(small); per-instance windows degrade safely without Redis; a hosted deployment needs the Upstash store, Supabase project, and provider budgets itemized in docs/OWNER_ACTIONS.md. No nationwide scalability is claimed from these experiments.
13. **Who pays?** Hypotheses only (docs/BUSINESS_IMPACT.md): free citizen guidance; institutional licensing; governed service-provider subscriptions. No customers, revenue, or partnerships exist.
14. **Why would citizens trust it?** Because it shows its receipts: every claim links a clause; limitations stay visible; the product never claims government affiliation; the review workflow ends with a human decision; the source of truth is the public repository, and the footer publishes the exact deploying commit.
15. **What if the model or database fails?** Model failure → labeled offline evidence answers (measured path). Database: not in the public loop at all today. Rate-limit store failure → per-instance windows and fail-closed paid inference. No availability theater.

## Scored practice assessment (clearly labeled practice)

| Dimension (practice) | Assessment |
| --- | --- |
| Problem & relevance | Strong — real, evidenced citizen pain; focused scope |
| Innovation | Strong — authority inversion + evidence-first contract |
| Engineering quality | Strong — 429-case regression, 54-case RLS + workflow-authority matrix, 130-check browser suite, real production build gates (current v2.7.0-release numbers; the v2.5.0 assessment ran 414 and 121 respectively); Weak: voice, hosted integrations |
| Honesty of claims | Exceptional — capability registry separates implementation/tests/deployment/runtime |
| Measurability | Good for a prototype; nothing independent |
| Demo reliability | Good — offline fallback is first-class |
| Business case | Honest but unvalidated hypotheses |
| Risks | Real-document misuse guarded by watermark-only check — disclosed prominently |

**Submission-blocking defects at audit time:** none found remaining. Earlier blockers (Bengali-digit date leakage, address leakage in the JS layer, audit chain not binding prev_hash, owner-writable findings, reviewer request column writes, Upstash wire format, voice budget attribution) were each repaired and regression-tested in this release.
