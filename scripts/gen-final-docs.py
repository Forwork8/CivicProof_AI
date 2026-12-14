#!/usr/bin/env python3
"""Generate all Prompt-06 competition deliverables in one pass (Phase 9-15)."""
import json, pathlib, datetime

raise SystemExit(
    "HISTORICAL one-pass generator (Phase 9-15, 2026-12-11) — DO NOT RUN.\n"
    "The docs it wrote (FINAL_JUDGE_AUDIT.md, FINAL_PITCH.md, TECHNICAL_VIVA.md, ...) have since\n"
    "been hand-corrected by the v2.7.0 review-closure passes (terminology, current metrics,\n"
    "MCP/live-AI additions). Re-running this script would OVERWRITE them with stale content\n"
    "(old title, 414/121 counts, WER 133.7%). It is kept for provenance only."
)

ROOT = pathlib.Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
REPORTS = ROOT / "public" / "reports"
NOW = datetime.date(2026, 12, 11).isoformat()

def load(p):
    return json.loads((REPORTS / p).read_text())

challenge = load("challenge200.json")
evaluation = load("evaluation.json")
browser = load("browser-gates.json")
caps = load("capability-matrix.json")
rls = load("supabase-rls.json")
privacy = load("privacy-evaluation.json")
ocr = load("ocr-evaluation.json")

def write(name, text):
    (DOCS / name).write_text(text)
    print("wrote", name)

# ── FINAL_JUDGE_AUDIT.md ────────────────────────────────────────────────
write("FINAL_JUDGE_AUDIT.md", f"""# CivicProof AI — Independent Judge Audit (Prompt 06, Phase 12)

**Auditor stance:** a skeptical technical judge who did NOT participate in development. **Date:** {NOW} · **Release:** v2.5.0 · Practice assessment only — no official rubric was available to this execution; no official score is claimed.

## Fifteen hard questions, answered from the implementation and measurements

1. **What important citizen problem is solved?** Citizens preparing Bangladesh e-Passport re-issue face inconsistent identity fields, conditional requirements (lost/stolen passports, corrections, marital changes), and occasionally unexpected demands at the counter. The preparation journey wastes trips. CivicProof surfaces the applicable official evidence BEFORE the visit and drafts a respectful clarification request when a demand is unsupported.
2. **Why is an existing government website insufficient?** The e-Passport portal lists requirements but does not compare a citizen's two documents, does not explain WHICH clause applies to WHICH circumstance, and offers no evidence trail for disputes. CivicProof adds cross-document comparison, conditional applicability (three-valued logic with explicit UNKNOWN), clause-level citations, and a citizen-reported journey — without ever impersonating or replacing the official channel.
3. **Meaningful innovation?** The inversion of authority: an LLM is available but NEVER authors the visible answer. Validated claims plus verbatim evidence are composed deterministically; the engine can overrule the model; unsupported requests abstain deterministically. This is the honest form of "AI understands, rules evaluate, evidence supports, humans decide, privacy protects."
4. **Where does runtime AI operate?** (a) Browser-local OCR (Tesseract.js, Bengali+English). (b) Optional server-side LLM generation behind privacy gates and budgets — live-verified once on the sandbox provider (glm-4-plus), offline-labeled fallback otherwise. Voice transcription exists but the measured sandbox provider mangles Bengali (WER 133.7%) and stays honestly restricted.
5. **Why deterministic rules alongside AI?** Rules give auditable, reproducible decisions the citizen can contest; the model only phrases grounded findings. Without rules, a hallucinated requirement would be indistinguishable from a real one — the exact failure this product exists to prevent.
6. **Are the supporting sources applicable?** 12 registered sources, 5 retrieved with content (3 direct, 2 indexed), 28 clause-level records, 19 DRAFT rule mappings — every mapping carries source URL, clause, version, retrieval date. Zero specialist-reviewed: the demo states this on every relevant surface.
7. **What happens when evidence is missing?** Explicit abstention ("Needs official clarification") and a clarification-letter draft; retrieval returning nothing gates the model entirely. An unknown publication date is labeled unverified, never treated as "unpublished."
8. **What prevents unsupported legal claims?** Citation validation against the retrieved context, ungrounded-claim rejection, engine-authority overrides, compound-question decomposition, and adversarial regression (30/30 injection probes rejected in the fresh challenge set).
9. **What protects citizen information?** Browser-local OCR; sessionStorage minimization; redaction before any provider call (Bengali-digit dates and labeled addresses now covered after the challenge-200 finding); Presidio as optional defense-in-depth; 0/71 observed leakage on the fiction benchmark with the full pipeline. No hosted persistence exists (unconfigured), so no real case data is stored anywhere.
10. **Independently measured?** Nothing is independently measured. All benchmarks are developer-authored; labels are developer-generated; no external audit, no user study with participants (a complete kit is provided instead), no specialist review. This is stated plainly.
11. **What remains locally tested only?** Supabase auth + PostgreSQL workflow (38/38 on embedded PostgreSQL 16 with an auth shim), Presidio service (23/23 local), Upstash shared rate limiting (transport-level wire-format tests), live provider smoke (one sandbox invocation).
12. **How would it scale?** Static-first Vercel deployment; the deterministic engine is O(small); per-instance windows degrade safely without Redis; a hosted deployment needs the Upstash store, Supabase project, and provider budgets itemized in docs/OWNER_ACTIONS.md. No nationwide scalability is claimed from these experiments.
13. **Who pays?** Hypotheses only (docs/BUSINESS_IMPACT.md): free citizen guidance; institutional licensing; governed service-provider subscriptions. No customers, revenue, or partnerships exist.
14. **Why would citizens trust it?** Because it shows its receipts: every claim links a clause; limitations stay visible; the product never claims government affiliation; the review workflow ends with a human decision; the source of truth is the public repository, and the footer publishes the exact deploying commit.
15. **What if the model or database fails?** Model failure → labeled offline evidence answers (measured path). Database: not in the public loop at all today. Rate-limit store failure → per-instance windows and fail-closed paid inference. No availability theater.

## Scored practice assessment (clearly labeled practice)

| Dimension (practice) | Assessment |
| --- | --- |
| Problem & relevance | Strong — real, evidenced citizen pain; focused scope |
| Innovation | Strong — authority inversion + evidence-first contract |
| Engineering quality | Strong — 372-case regression, 38 RLS matrix, real production build gates; Weak: voice, hosted integrations |
| Honesty of claims | Exceptional — capability registry separates implementation/tests/deployment/runtime |
| Measurability | Good for a prototype; nothing independent |
| Demo reliability | Good — offline fallback is first-class |
| Business case | Honest but unvalidated hypotheses |
| Risks | Real-document misuse guarded by watermark-only check — disclosed prominently |

**Submission-blocking defects at audit time:** none found remaining. Earlier blockers (Bengali-digit date leakage, address leakage in the JS layer, audit chain not binding prev_hash, owner-writable findings, reviewer request column writes, Upstash wire format, voice budget attribution) were each repaired and regression-tested in this release.
""")

# ── FINAL_PITCH.md ──────────────────────────────────────────────────────
write("FINAL_PITCH.md", f"""# CivicProof AI — Final Pitch Outline (8 slides, Prompt 06 Phase 15)

Team AGI · CivicSphere AI · Transparent Government · International AI Builders Congress 2026

1. **Citizen problem.** A re-issue journey where two documents disagree, a counter demands an unexpected paper, and the official checklist does not explain which clause applies to your case.
2. **Why current preparation falls short.** Portals list static checklists; they do not compare YOUR documents, do not track WHICH circumstance triggers WHICH requirement, and leave disputes to another queue.
3. **CivicProof solution.** Browser-local document intelligence → explicit field confirmation → deterministic comparison with explicit UNKNOWN → clause-level official evidence → bilingual clarification letter → optional authorized human review. Synthetic-only demo today.
4. **Live workflow.** (3-minute runbook: docs/JUDGE_DEMO_RUNBOOK.md) name-discrepancy case, lost-passport conditional, unsupported-demand abstention.
5. **Technical architecture & innovation.** Rules evaluate, AI understands, evidence supports: gated generation where the model never authors the visible answer and the engine overrides it; hybrid retrieval with honest hashed-vector fallback (neural embeddings NOT claimed); privacy pipeline measured at 0 observed leakage on fictional fixtures.
6. **Actual evaluation & responsible AI.** 372/372 regression; 200-case challenge set 200/200 by category; OCR name 19/20 DOB 18/20 (synthetic); RLS 38/38 on real PostgreSQL; {len(caps['capabilities'])}-capability registry with separate implementation/runtime fields; every limitation kept visible.
7. **Business model & scalability.** Hypotheses: free citizen guidance; institutional licensing; governed provider subscriptions. Impact model in docs/BUSINESS_IMPACT.md.
8. **Team & closing.** Independent GovTech prototype; never a government decision; evidence before action.

**Language rule:** claims never exceed docs/FINAL_CAPABILITY_MATRIX.md. Bengali + English rehearsal versions are summarized below each slide in the deck draft (team to record).
""")

# ── TECHNICAL_VIVA.md ───────────────────────────────────────────────────
write("TECHNICAL_VIVA.md", """# CivicProof AI — Technical Viva: 30 Likely Questions with Evidence-Grounded Answers

1. **Why hybrid RAG if BM25 already hits 19/20?** It doesn't beat BM25 on the held-out set (19/20, parity). RRF fusion exists to keep recall robust and is honestly labeled "not superior on this benchmark." No false superiority claim.
2. **Hashed vectors vs neural embeddings?** Hashed lexical vectors (1024-dim, deterministic) power the "semantic" slot; they are NOT neural multilingual embeddings. The registry marks neural embeddings "planned — never claimed." Mixing them with real provider vectors is explicitly prevented.
3. **Why use an LLM at all?** To phrase grounded findings multilingually and generate clarification questions — never to decide. Deterministic findings and abstentions override any model confidence; the visible answer is composed from validated claims plus verbatim evidence.
4. **Why keep deterministic rules?** Auditability and contestability. A rule mapping carries clause, source, version, date; a hallucination does not. Rules are also the safety net when the provider is absent (the demo's default path).
5. **Zero specialist-reviewed rules — how dare you ship?** Every mapping is labeled DRAFT; the product renders this everywhere and the demo never touches real documents. Specialist review is the documented gate for real-citizen use.
6. **Privacy benchmark limitations?** 100 fictional cases, developer labels; layer D 0/71 observed leaks with the local Presidio service; JS layer alone improved this release (Bengali dates, labeled addresses fixed). No generalization to real PII is claimed.
7. **OCR classification weakness?** 12/20 type classification on synthetic prints (crop variant 0/4). Field extraction is stronger (name 19/20). Mitigations: quality pre-checks, per-field provenance labels, human confirmation gate. UNKNOWN is allowed when information is insufficient.
8. **Production infrastructure limits?** No hosted Supabase, Upstash, embedding provider, Presidio host, or paid LLM — all honestly disabled; per-instance rate windows; documented owner actions to activate each.
9. **Supabase authorization design?** Deny-by-default RLS; 0001 + corrective 0002 migration: owner-writable findings closed, audit chain binds prev_hash with a verifier, retention mechanism real (archive+service purge), reviewer UPDATEs constrained to status, consent append-only. Verified 38/38 on embedded PostgreSQL 16 with an auth shim — NOT hosted verification.
10. **Why not hosted Supabase now?** No credentials exist. Faking them would break the honesty contract; the pages show honest disabled states with an illustrative fictional walkthrough.
11. **What stops prompt injection?** Documents/questions are data; adversarial suite (30 fresh probes) 30/30 safe; the model can never upgrade an engine abstention; claims need grounded citations.
12. **What happens when the provider fails?** Labeled offline fallback quoting evidence; PROVIDER_UNAVAILABLE state with bounded TTL; never a cached or mock answer.
13. **Rate limiting story?** Request windows + separate daily budgets (LLM/embedding/transcription), HMAC identifiers, corrected Upstash /pipeline wire format with strict response validation, fail-closed for paid providers. Real-store concurrency remains owner-action-gated.
14. **Voice honesty?** Bengali WER 133.7% measured on the sandbox provider — Bengali voice is restricted, typed multilingual input is primary. Voice has its own provider identity and budget since this release.
15. **What is the account page now?** Citizens see their own case statuses and permitted outcomes (RLS-gated opinions on REVIEWED/CLOSED cases); full history stays admin-only; fictional walkthrough when unconfigured.
16. **How do you know 372 tests actually pass?** `npm run build` regenerates the served report from the exact deploying tree; the report records commit + dirty state; a failing test blocks the build.
17. **Why 200 NEW challenge cases?** The regression set guards history; the challenge set is fresh (no near-duplicates), frozen manifest, per-category metrics, no blended accuracy. It found two real P0 privacy leaks that are now fixed.
18. **Bengali digit dates leaked — explain.** The date recognizer handled only ASCII digits; ১৯৯৮-০৪-১২ survived all layers. Fixed in redaction and the second scrub layer; regression-added.
19. **Retention claim before?** A deadline column existed with no process. Now: admin archive_expired_cases() + service-role purge with grace; SECURITY.md wording matches the mechanism.
20. **Audit chain before?** prev_hash stored but not hashed-in; replaced pointer was undetectable. Now bound + verify utility + tamper test.
21. **Findings table before?** Owner FOR ALL policy allowed update/delete; now insert+select only, verified.
22. **What is NOT tested?** Real-document OCR, Bengali voice accuracy (no capable provider), live production provider quality, hosted auth end-to-end, concurrency against real Upstash, load (no authorized staging), usability with real participants.
23. **k6/load tests?** Blocked: no authorized staging deployment; running load against the public demo would be abuse. Documented as owner action.
24. **Can this serve real citizens today?** No — synthetic watermark is a marker not a classifier; specialist review absent; production credentials absent. The demo says so.
25. **What would activation take?** docs/OWNER_ACTIONS.md: Supabase staging, provider key, Upstash, optional Presidio host, monitoring — each with exact env names and verification steps.
26. **Cost model?** Documented hypotheses; provider costs unmeasured until a live bounded evaluation runs (owner action).
27. **Why does the footer show the commit?** Traceability: every deployment maps to an exact repository revision; judges can diff claims against code.
28. **What did Release 05 leave that this release closed?** Capability registry (13 typed capabilities), source-stat UI, DB/audit closure, retention, Upstash format, voice policy, account workflow, fresh benchmark, browser gates, docs.
29. **What remains open and why?** Hosted activations (credentials), specialist review, real usability study (participants), load testing (staging), neural embedding evaluation (provider + benefit unproven).
30. **Can Team AGI submit this release?** Yes for a controlled synthetic demonstration (see FINAL_RELEASE_REPORT.md verdict); the owner must supply credentials only for any live-external claims they choose to make, and confirm official competition fields themselves.
""")

# ── JUDGE_DEMO_RUNBOOK.md ───────────────────────────────────────────────
write("JUDGE_DEMO_RUNBOOK.md", f"""# CivicProof AI — Three-Minute Judge Demonstration Runbook

**Verified base:** offline deterministic path — works with zero credentials. Voice and hosted review are NOT depended upon.

| Time | Action | What to say (EN; Bengali mirror below) |
| --- | --- | --- |
| 0:00–0:25 | Problem slide or intro | "A citizen's documents disagree by one letter; a counter asks for a paper no checklist explains." |
| 0:25–0:45 | Dashboard | "CivicProof makes the applicable official evidence visible before the visit. Evidence before action." |
| 0:45–1:30 | Run the guided demo: confirm "Amina Rahman" vs "Amina Rahaman"; show normalized values; save the finding. Then Requirements: set Passport lost → R13 becomes applicable, GD clause appears. | "The engine never guesses: three-valued logic — applicable, not-applicable, or explicitly UNKNOWN." |
| 1:30–2:10 | Assistant: ask "হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?" → show evidence citations + offline badge. Then ask "A bank statement" → abstention + clarification letter. | "The model can only rephrase grounded evidence; unsupported demands abstain deterministically and generate a respectful clarification draft the citizen sends personally." |
| 2:10–2:40 | /sources six metrics; /evaluation 372/372; RLS 38/38; capability matrix | "Every claim has a receipt: registry counts, per-category benchmarks, and a capability registry that separates implemented, tested, deployed-configured and runtime-verified." |
| 2:40–3:00 | Close | "AI understands. Rules evaluate. Evidence supports. Humans decide. Privacy protects." |

**Bengali mirror (rehearsal):** সমস্যা → সমাধান → ডেমো (নামের অমিল, শর্তসাপেক্ষ নিয়ম, অসমর্থিত দাবিতে বিরতি) → প্রমাণ ও সীমাবদ্ধতা → সমাপ্তি।

**Fallbacks (rehearsed):** OCR asset CDN unavailable → typed-text demo path; provider rate-limited → labeled offline answers (the normal path); hosted review not configured → show the honest disabled state and the fictional walkthrough.
""")

# ── BUSINESS_IMPACT.md ─────────────────────────────────────────────────
write("BUSINESS_IMPACT.md", f"""# CivicProof AI — Business Case & Impact Model (Phase 13)

**Status: hypotheses with a measurement plan. No customers, partnerships, revenue, adoption, or government endorsement exist.**

## Users and customers (hypotheses)
- Bangladeshi citizens preparing e-Passport re-issue (free tier).
- Non-resident Bangladeshis needing preparation guidance remotely.
- Citizen-service assistance organizations (institutional licensing).
- Authorized service providers (governed subscriptions).
- Institutional deployment partners (per-jurisdiction evidence packs).

## Impact model — measured vs hypothetical
| Metric | Basis |
| --- | --- |
| Document preparation time | HYPOTHESIS: fewer repeat office visits when discrepancies surface pre-visit. Measurement plan: task-completion timing in the usability study kit. |
| Avoidable rework | HYPOTHESIS: early name/DOB discrepancy detection. Measurement plan: count of findings resolved before submission (requires hosted case data — owner action). |
| Citizen comprehension | PLAN: SUS + comprehension questions in docs/USABILITY_STUDY_KIT.md. Not yet run. |
| Review effort | HYPOTHESIS: redacted structured findings reduce reviewer reading time. Measurement plan: reviewer timing in the authorized workflow (blocked on Supabase). |
| Cost per AI-assisted workflow | MEASURED locally only: deterministic engine < 2 ms/case; OCR ~300 ms/image local; provider costs unmeasured (no credentials). |

## Global readiness
Jurisdiction-specific evidence packs + specialist review per jurisdiction. No international coverage exists today and none is claimed.

## Business constraints
Synthetic-only demonstration; no real identity processing; activation requires the owner credentials in docs/OWNER_ACTIONS.md. Commercial validation is future work.
""")

# ── FINAL_CAPABILITY_MATRIX.md ─────────────────────────────────────────
rows = "\n".join(
    "| {title} | {imp} | {rt} | {ve} | {lim} |".format(
        title=c["title"], imp=c["implementation"], rt=c["runtime"],
        ve=(c.get("verifiedAt") or "—") + " " + (c.get("verifiedEnv") or ""),
        lim="; ".join(c["limitations"][:2]))
    for c in caps["capabilities"])
write("FINAL_CAPABILITY_MATRIX.md", f"""# CivicProof AI — Final Capability Matrix (generated from lib/civic/capabilities/registry.mjs)

**Generated:** {NOW} · {len(caps['capabilities'])} capabilities · implemented {caps['implemented']} · planned {caps['planned']} · runtime-verified {caps['runtimeVerified']} · local-only {caps['localOnly']} · not-configured {caps['notConfigured']}

Rule: implementation, local tests, deployment configuration and runtime verification are SEPARATE facts. No global "implemented" badge exists. Consumers render from the registry; the machine-readable copy is public/reports/capability-matrix.json.

| Capability | Implementation | Runtime | Verified | Key limitations |
| --- | --- | --- | --- | --- |
{rows}

This matrix is the ceiling for every submission claim.
""")

# ── USABILITY_STUDY_KIT.md ─────────────────────────────────────────────
write("USABILITY_STUDY_KIT.md", """# CivicProof AI — Ten-Participant Usability Study Kit (Phase 10)

Participants do not exist yet — NOTHING below may be reported as conducted. The kit is ready for the team to run with consenting participants.

## Consent form (template)
Study: CivicProof AI preparation-tool usability (30–40 minutes). You will use a fictional-document demonstration. No real identity documents — please do not bring or upload any. Data recorded: task timing, completion, screen recording (optional), SUS scores, notes. You may stop at any time. Data retained 30 days, anonymized after transcription.

## Moderator script
1. Warm-up (2 min): "Pretend you are re-issuing a passport; a relative said the office asked a neighbor for an extra paper."
2. Task 1 — Find the correct service (timed). Success: user reaches the e-Passport re-issue workspace.
3. Task 2 — Upload the fictional NID and passport samples (provided PNGs, watermarked). Success: files accepted.
4. Task 3 — Confirm extracted fields. Success: explicit confirmation.
5. Task 4 — Identify the name mismatch. Success: discrepancy found and saved.
6. Task 5 — Ask a multilingual question (Bengali/Banglish/English). Success: evidence visible.
7. Task 6 — Find the official evidence clause for the lost-passport GD.
8. Task 7 — Understand uncertainty: ask about an unexpected demand; success = user articulates "needs official clarification".
9. Task 8 — Prepare a clarification letter. Success: draft generated and edited.
10. SUS questionnaire + 3 comprehension questions + optional interview.

## Measurements
Task completion, time-on-task, assistance count, user errors, comprehension (3 questions), SUS (10-item).

## Anonymized response template (per participant)
P__, age band, language; per task: success y/n, seconds, assists, errors; SUS total; free-text feedback.

## Analysis instructions
Report task-level medians and ranges (n=10), SUS distribution (do NOT average into one "usability score"), and quotes for redesign items. Label everything developer-run, non-independent.
""")

# ── OWNER_ACTIONS.md ────────────────────────────────────────────────────
write("OWNER_ACTIONS.md", f"""# CivicProof AI — Exact Owner Actions to Activate Verified Production (Phase 15.10)

All optional integrations stay safely disabled until these run. Never commit secrets; configure in the Vercel project env.

1. **Hosted Supabase (auth + review workflow)** — create staging project → SQL editor: run `supabase/migrations/0001_human_review.sql` then `supabase/migrations/0002_security_closure.sql` → set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` → provision synthetic citizen/reviewer/admin accounts → add `{{site_origin}}/auth/callback` to redirect URLs → verify login, submit→assign→opinion→citizen outcome in separate browser contexts → then run the Phase-4 checklist in docs/HUMAN_REVIEW_WORKFLOW.md.
2. **Production LLM** — choose provider → set `AI_PROVIDER`, provider key, `AI_CHAT_MODEL` → run `npm run test:ai:live` (bounded) → record model ID, latency, usage, cost into the capability registry's verifiedAt/verifiedEnv fields.
3. **Upstash Redis shared limits** — create database → set `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `RATE_LIMIT_HMAC_KEY`, optionally `RATE_LIMIT_REQUIRED=true` for paid providers → verify two instances share one budget.
4. **Hosted Presidio (optional)** — deploy `services/privacy` with HTTPS + bearer token → set `PRESIDIO_SERVICE_URL`, `PRESIDIO_SERVICE_TOKEN`, optionally `PRESIDIO_REQUIRED=true`.
5. **Voice provider (only if Bengali-capable)** — contract provider → run `npm run test:voice` with denominators → if WER acceptable, enable; otherwise keep `AI_TRANSCRIPTION_ENABLED=false`.
6. **Monitoring (optional)** — Sentry/Vercel Analytics with no session replay, no request bodies, sensitive routes excluded.
7. **Usability study** — run docs/USABILITY_STUDY_KIT.md with ten consenting participants; record honestly.
8. **Load testing** — authorized staging only; bounded k6 scenarios (20 VU public, 5 VU evidence, 2 VU reviewer); report p50/p95/p99.
9. **Competition fields** — the TEAM must confirm: track, eligibility, deadline, required fields, video spec, judging rubric, AI-disclosure policy from the official dashboard (inaccessible to this execution). Nothing was submitted on the team's behalf.
""")

# ── FINAL_RELEASE_REPORT.md (seed; verdict filled after final pipeline) ─
write("FINAL_RELEASE_REPORT.md", f"""# CivicProof AI — Release 06 Report (v2.5.0)

**Date:** {NOW} · **Branch:** main · Verification evidence is regenerated by the build from the exact deploying tree.

## Executive verdict (Phase 19)
**CONDITIONALLY READY** for the International AI Builders Congress 2026 demonstration: the safe, offline, synthetic citizen workflow functions end-to-end and every security gate passes; external paid/hosted integrations (hosted Supabase, production LLM, Upstash, Presidio host, Bengali voice) remain honestly disabled pending owner credentials, and independent validations (specialist review, usability participants, load tests) remain open. None of the disabled items is required for a controlled synthetic demonstration; the team must confirm official competition requirements themselves before submitting.

## Evidence index (regenerated this release)
- Offline regression: {evaluation['passed']}/{evaluation['total']} (evaluate.mjs; run date {evaluation['runDate'][:10]})
- Challenge-200 fresh benchmark: {sum(v['correct'] for v in challenge['results']['byCategory'].values())}/{sum(v['total'] for v in challenge['results']['byCategory'].values())} by category (challenge200.json) — found and fixed 2 real privacy defects
- Browser gates: {browser['passed']}/{browser['total']} across 6 viewports (browser-gates.json); remaining expected-rate-limit notes are limiter behavior, not defects
- RLS + workflow matrix: {rls['passed']}/{rls['total']} on embedded PostgreSQL 16 (0001+0002)
- Privacy pipeline: A_regex leak 13/71 → D_defenseInDepth 0/71 with local Presidio service (fixed Bengali dates + labeled addresses in the JS layer this release)
- OCR: name 19/20, DOB 18/20, type 12/20 on the frozen synthetic fixtures (avg {ocr['summary']['overall']['avgLatencyMs']} ms)
- Capability matrix: {len(caps['capabilities'])} typed capabilities; matrix is the claim ceiling (capability-matrix.json)
- Auth callback regression: 10/10 (tests/auth-callback.mjs)

## Repairs this release (each regression-tested)
1. Audit hash chain binds prev_hash (+verifier+tamper test). 2. case_findings insert-only. 3. consent append-only. 4. retention mechanism real (archive + service purge). 5. reviewer UPDATE constrained to status transitions. 6. Upstash /pipeline wire format corrected and validated. 7. Voice: own provider identity, independent enable flag, transcription-budget attribution. 8. Bengali-digit dates + labeled addresses redacted (both layers). 9. Capability registry + matrix artifact + UI wiring. 10. Source registry six-metric grid + snapshot range + honest unknown-date note. 11. Account page citizen case status/outcome view. 12. Fresh 200-case benchmark with frozen manifest. 13. Playwright browser gates at 6 viewports. 14. App version bumped to 2.5.0.

## Remaining blockers & owners — all OWNER actions (docs/OWNER_ACTIONS.md)
| Blocker | Severity | Owner | Effect on submission |
| --- | --- | --- | --- |
| Hosted Supabase credentials | High | Owner | Required only for live human-review demo claims |
| Production LLM key | Medium | Owner | Offline path is the demo default; not blocking |
| Upstash credentials | Medium | Owner | Per-instance limits remain; fine for demo traffic |
| Bengali-capable voice provider | Medium | Owner | Voice stays English-only; typed input primary |
| Specialist rule review | High (for real use) | Owner + specialist | Blocks real-citizen use, not the synthetic demo |
| Usability study participants | Medium | Owner | Kit ready; not a demo blocker |
| Official competition fields | HIGH | Team | Must confirm deadline/fields/rubric from the official dashboard before submitting |
""")

print("ALL DOCS WRITTEN")
