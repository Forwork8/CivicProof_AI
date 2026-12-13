# CivicProof AI — Final Patch Report (v2.6.2)

**Date:** 2026-12-13 · **Release:** v2.6.2 · **Base revision:** `2a7cad3` (v2.6.1) · **Branch:** main
This report is part of the v2.6.2 release commit; the canonical deployment publishes its exact version and deploying commit in the site footer, verified in section 7.

---

## 1. Executive verdict

**CONDITIONALLY READY FOR CONTROLLED SYNTHETIC COMPETITION DEMONSTRATION.**

Every defect identified in the Prompt-09 review was reproduced, root-caused and repaired; all local gates pass with regenerated, fingerprint-bound evidence; the submission archive was genuinely regenerated (the v2.6.0/v2.6.1 stale-archive defect is closed) and extraction-verified in a clean room. The conditions remain environmental, none of them product defects: production LLM/voice/Presidio/Upstash credentials do not exist on the deployment (all honestly disabled or blocked by the mandatory activation gates), the competition video has not been recorded, and the official competition fields sit behind an authenticated dashboard the team must confirm manually.

**Answer to the release question — "Can Team AGI submit this exact release based on the competition requirements that have actually been verified?"** The release itself: yes — the repo, deployment, archive, one-pager (MD + PDF) and evidence are consistent and verified. The competition submission: only after the team completes the manual dashboard confirmations (deadline, format, video spec, rubric) listed in section 8; no submission was made on the team's behalf, and only the publicly visible event window (July 1 – December 26, 2026, cloudcampbd.com) is verified.

---

## 2. Confirmed defects and actual repairs

| # | Defect (reproduced first) | Root cause | Repair (verified by) |
|---|---|---|---|
| 1 | **Stale submission archive** — the v2.6.0 and v2.6.1 committed ZIPs were byte-identical (blob `ec4b41bc…`, 5,523,026 bytes) while the release report claimed regeneration | the packaging script was repaired in v2.6.1 but the new ZIP was never committed | `scripts/package-submission.py` rewritten: reviewed allowlist, required-file assertions (incl. `middleware.ts`, `vercel.json`, `LICENSE`, migrations 0003+0004, one-pager MD+PDF, `scripts/verify-reports.mjs`), `.venv`/venv excluded, and a SHA-256 **release manifest** (`public/reports/release-manifest.json`) generated with the final digest — section 6 |
| 2 | **Missing `docs/FINAL_PATCH_REPORT.md`** — referenced by the v2.6.1 release report but absent from the tree | never written | this document |
| 3 | **Paid-inference protection optional by default** — a paid provider key alone could enable paid external inference whenever `RATE_LIMIT_REQUIRED` was unset | the v2.6.1 fix gated on the flag instead of making protection mandatory | v2.6.2 activation policy in `lib/civic/ai/limits.mjs` + `provider.mjs`: paid providers require the shared store **unconditionally** (missing/malformed URL = unconfigured = blocked; runtime store failure blocks paid calls; both `/multi-exec` results validated); conservative paid budgets by default (`PAID_PROVIDER_LIMITS`: 200/day vs 500 free; owner values still honored); the external call itself refuses (`chatCompletion`); a paid key without the store renders the provider **NOT activated** and answers arrive as clearly labeled offline responses — never 429 (AI-21e–m, AI-22, api.mjs scenarios) |
| 4 | **General API abuse conflated with paid authorization** — a protection-blocked paid path returned 429 and could disable the offline guidance path | request-gate and inference-authorization shared one function | `consumeAIRequest` is now general abuse protection only (per-instance fallback, honestly labeled `per-instance (store failed)`); paid authorization lives in `consumeBudget`; genuine session/IP abuse still 429s even with a paid key present (api.mjs both scenarios) |
| 5 | **Direct audit-event writes** — any case owner could INSERT authoritative audit rows (any `event_type`, forged `actor_role` incl. admin/system); the v2.6.1 test setup itself used direct citizen insertion | the 0001 `audit_insert` RLS policy | migration **0004_workflow_authority.sql**: the direct-INSERT policy is removed for every RLS role (citizens, reviewers, admins) — authoritative history is authored only by the validated SECURITY DEFINER workflow functions or the service role; reviewer paths also require an ACTIVE profile (suspended reviewer = blocked); RLS-40..43 negative tests + RLS-42 positive chain control; matrix 54/54 |
| 6 | **Real workspace async defect (found while re-running the delayed-response gates)** — editing a question while an ask was pending left `busy` stuck at `ask`, permanently disabling the Ask button on the mounted page | the v2.6.1 generation guard skipped the busy-reset for invalidated runs | busy-ownership pattern (`claimAssistantBusy`/`releaseAssistantBusy` + demand/OCR equivalents): an invalidated run releases the flag it holds; a newer run takes ownership first; request-edit now also invalidates a pending demand check (BR-18a..e + BR-18e2 letter identity all pass, 121/121) |
| 7 | **Session clear left the editable letter identity** — `letterName`/`letterRef` survived a session clear in the relay | the clear handler reset every relay key except the letter identity | explicit resets in the clear handler + BR-18e browser gate; the clearing panel now also distinguishes temporary tab data from immutable administrative audit history |
| 8 | **Voice duration was client-declared for non-WAV containers** — WebM/MP4/Ogg relied substantially on client-declared duration | only WAV had a server-side parser | server-side duration parsers for every accepted container (`webmDurationSeconds` EBML Segment/Info; `mp4DurationSeconds` moov/mvhd) + a format policy that **rejects Ogg/MP3 as unverifiable**; unmeasurable audio is rejected, never client-trusted; the published `durationPolicy` states exactly what is measured (VOX-19..27, transcribe route tests) |
| 9 | **`npm run test:ai:live` was broken at import time** — `tests/live.mjs` imported `modelCallCount` which `limits.mjs` never exported | missing export (the v2.6.1 release never ran it) | export added; the bounded live run passes (glm-4-plus sandbox smoke VERIFIED, 2/3 model-call budget; production LLM stays disabled — no authorized credentials) |
| 10 | **Evidence numbers drifted between the registry and generated artifacts** — stale "38/38" RLS and "~294 ms" OCR strings vs 48/48 and 286 ms reports; the evaluation artifact referenced a preceding commit + dirty tree | hand-maintained numbers in `lib/civic/capabilities/registry.mjs` | registry strings updated AND **SYNC-01..03 drift guards** now fail the suite whenever the registry disagrees with the generated artifacts; every report carries a reproducible **SHA-256 source fingerprint** (`tests/fingerprint.mjs`, verified by `scripts/verify-reports.mjs`: engine scope for evaluation.json, app scope for browser-gates.json) — a committed report is provably produced from the committed source even when its `gitCommit` names the pre-release head |
| 11 | **OCR benchmark was font-build dependent** — regenerating fixtures with a different Noto Sans Bengali build changed the measurement itself (name 19/20 → 9/20 measured) | `npm run test:ocr` regenerated fixtures per environment | fixtures are now **frozen benchmark inputs** (like the challenge-200 set): `test:ocr` evaluates the frozen set only; regeneration is an explicit maintenance action (`npm run gen:ocr-fixtures`) that must be committed with its re-measured report; the font source is documented in the generator |
| 12 | **SYNTHETIC watermark over-claimed in the upload UI** — "The engine must find a SYNTHETIC marker" implied a verified technical guarantee | the marker is an instruction, not an enforced check | reworded in both languages: the marker is a demonstration instruction, not verified by the engine, and never proves a file contains no real personal data; SECURITY.md's honest position is unchanged |

No historical execution logs were reconstructed or invented; every result above comes from the runs documented in section 3.

---

## 3. Actual test results (this release, this tree)

| Gate | Result | Notes |
|---|---|---|
| Offline regression (`node tests/evaluate.mjs`) | **414/414 PASS** | includes the new VOX-19..27 duration tests, AI-16b serialized-request privacy test, AI-21e–m paid-gate tests, SYNC-01..03 evidence-sync guards |
| API validation (`node tests/api.mjs`) | **PASS** (11 assistant/evidence + 8 transcribe + 2 new assistant paid-protection scenarios) | paid-protection → labeled offline 200 (not 429); abuse still 429 with a paid key present |
| Browser behavioral gates (`node scripts/browser-gates.mjs`, production build) | **121/121 PASS** | 7 viewports EN+BN; BR-18a–e delayed-response race gates incl. the new session-clear letter-identity gate |
| RLS + workflow matrix (`npm run test:rls`) | **54/54 PASS** | embedded PostgreSQL 16 + auth shim; includes migration-0004 negative authorization tests |
| Privacy service tests | **23/23 PASS** | local Presidio service (pattern-only) |
| Privacy pipeline (`npm run test:privacy`) | **D (defense-in-depth) 0/71 observed leaks** | A_regex 13/71 · C_presidio 4/71 with the local service running; without the service the eval labels it NOT RUN (the degraded D number is never reported as the full pipeline) |
| OCR (`npm run test:ocr`, frozen fixtures) | name **19/20** · DOB **18/20** · classification **12/20** · avg ~294 ms | machine-dependent latency lives in the artifact, never hardcoded in the registry (SYNC-03 enforces) |
| Live provider smoke (`npm run test:ai:live`, bounded) | **VERIFIED** (glm-4-plus, 2/3 model-call budget) | host-local sandbox only — never a production claim |
| Typecheck / Lint / Build | **clean / 0 errors (13 warnings) / success** | |
| Production smoke (`npm run test:production`) | **PASS** | 16 routes, genuine 404s, static artifacts, evidence + assistant APIs |
| Report fingerprints (`node scripts/verify-reports.mjs`) | **PASS** | evaluation.json (engine scope, 60 files) and browser-gates.json (app scope, 151 files) match the current tree |
| Secret scan | **clean** | no token patterns, keys or private env files tracked; only `.env.example` (template) |

**Failed / blocked / skipped checks (reported separately, per policy):** none failed. Blocked-by-environment (honest): hosted Supabase end-to-end, real Upstash store concurrency (transport seams only — never claimed as store verification), hosted Presidio, multilingual production voice (no suitable provider credential), Firefox/WebKit browser passes (owner action if required). Skipped by design: live-model calls in the default build suite.

---

## 4. Clean-room archive validation (Task 02 acceptance)

Extracted the committed ZIP into an empty directory and, from that tree alone: `npm ci` (locked deps) → **414/414** offline tests + API suite **PASS** → production **build PASS** → required authorization/deployment files verified present (`middleware.ts`, `vercel.json`, `LICENSE`, `.env.example`, lockfile, migrations 0001–0004, one-pager MD+PDF, `scripts/verify-reports.mjs`) → report fingerprints re-verified **inside the extract** (proving the committed reports were generated from exactly the packaged source).

---

## 5. Production capability status (deployed configuration, honestly separated)

- **Deterministic engine, retrieval, OCR, letters, guided Amina demo, judge portals:** runtime-verified, deployed.
- **LLM:** implemented, local-verification-only (sandbox glm-4-plus smoke). Production: **disabled/not activated** — no `OPENAI_API_KEY` on the deployment, and paid inference would additionally require the Upstash store (v2.6.2 policy). The public assistant runs the labeled offline evidence-grounded path.
- **Voice:** implemented behind the explicit `AI_TRANSCRIPTION_ENABLED` gate; production **disabled** (no multilingual provider credential; sandbox provider is measured English-only). Typed questions in Bengali/English/Banglish are fully available.
- **Upstash distributed limits:** implemented + transport-validated; **not configured** in production — paid inference is therefore blocked (mandatory), request windows are per-instance and labeled as such.
- **Presidio:** implemented, 23/23 local; **cannot run on the Vercel runtime** — the JS recognizers + outbound guard remain the production privacy boundary (0/71 observed leakage is measured WITH the local service, honestly labeled).
- **Supabase hosted review:** implemented, 54/54 on embedded PostgreSQL; **hosted credentials absent — hosted login/persistence honestly disabled**. No public administrative case history exists.
- **Voice/audio privacy boundary:** audio goes to the external provider before redaction — disclosed and consented; audio never persists.

---

## 6. Submission archive

- **Archive:** `public/reports/CivicProof_Submission_Package.zip` — regenerated from this exact release tree (the byte-identical `ec4b41bc…` blob of v2.6.0/v2.6.1 is superseded; verify any prior copy against the manifest).
- **SHA-256, size and inventory:** published in `public/reports/release-manifest.json` — the `archiveSha256` digest, byte size, file count and the per-entry SHA-256 hash of every archived file. The manifest deliberately sits NEXT TO the archive (an archive cannot contain its own digest), so the manifest is the canonical place to verify both the committed and the deployed download.
- **Contents:** reviewed release files only (allowlist; `.venv`/node_modules/caches/secret patterns excluded); integrity validated with `zipfile.testzip`; public downloadable copies of README/SUBMISSION/VIDEO_SCRIPT match the committed root files (asserted at packaging time).
- **One-page summary:** `docs/PROJECT_SUMMARY_ONE_PAGER.md` (editable source) + `public/reports/PROJECT_SUMMARY_ONE_PAGER.pdf` (formatted single A4 page, generated 2026-12-13, PDF-QA PASS). The official required submission FORMAT remains a manual dashboard confirmation (section 8).

---

## 7. Deployment verification (fresh browser, canonical deployment)

Verified against https://civic-ten-nu.vercel.app/ **after** this release was pushed; machine-readable results in `public/reports/deployment-verification.json` (13/13, run 2026-12-13T14:50Z) with screenshots in `public/reports/screenshots/deployment/`. Checks: exact deployed revision vs GitHub HEAD (site footer), homepage + guided demo, Amina image upload + genuine OCR (distinguished from preloaded text), human confirmation, name discrepancy + consistent DOB, evidence-grounded typed answer, multilingual assistant answers over the deployed API (English/Bengali/Banglish, citations present, fictional PII never echoed), honest voice-disabled state (UI + API gate), letter generate/edit/download, source registry, evaluation + architecture portals, session clearing, and submission-archive byte-equality vs the committed ZIP.

**Correction of the first verification pass (13:29Z, 7/10):** its three failed checks were defects of the verification script itself, not of the application — (a) it read `document.body.innerText`, but the OCR result lands in an `<input value>` and the raw OCR panel sits inside a collapsed `<details>`, neither of which appears in innerText; (b) it looked for a button named "Create letter" while the real control is "Create editable draft", disabled until a request is typed, with an aria-labelled icon download button; (c) it counted RSC prefetch requests aborted by its own scripted navigation as network failures. Each behavior was first reproduced live by hand, then the script was corrected and re-run to a full 13/13 pass; the corrected script (`scripts/verify-deployment.mjs`) is committed so the pass is reproducible.

---

## 8. Remaining owner/team actions (environmental, not product defects)

1. **Competition dashboard (team, manual):** track, eligibility, exact submission deadline, required summary format, video spec/platform, judging rubric, AI-disclosure and code-freeze rules are behind the authenticated cloudcampbd.com dashboard — only the event window (July 1 – December 26, 2026) is publicly visible. Nothing was submitted on the team's behalf.
2. **Record the 3-minute video** from VIDEO_SCRIPT.md (175-second target; changed-circumstance framing included) — no video exists yet.
3. **Optional production AI (owner, ordered):** Upstash first (required for any paid inference), then the provider key + bounded live test; Presidio host optional.
4. **Optional multilingual voice:** Whisper-family credential + explicit `AI_TRANSCRIPTION_ENABLED=true`; run the provider-aware benchmark before claiming any language.
5. **Specialist rule review** (19 draft mappings) and the **ten-participant usability study** (kit ready; comprehension probes + optional manual-comparison arm added this release) — required before any real-citizen use.
6. Hosted Supabase (after migration 0004 + the 54-case matrix passes on the real host) and Firefox/WebKit browser passes if required.

Real-world identity-processing readiness is NOT claimed: this is a synthetic-only preparation prototype.
