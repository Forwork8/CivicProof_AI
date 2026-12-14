# CivicProof AI — Final Patch Report (v2.7.0)

**Date:** 2026-12-14 · **Release:** v2.7.0 · **Base revision:** `8128097` (v2.6.2) · **Branch:** main
This report is part of the v2.7.0 release. The canonical deployment publishes its exact version and deploying commit in the site footer; the machine-readable fresh-browser verification of THIS release is `public/reports/deployment-verification.json` (regenerated after the push by `scripts/verify-deployment.mjs`, labeled with the deployed revision).

---

## 1. Executive verdict

**CONDITIONALLY READY FOR CONTROLLED SYNTHETIC COMPETITION DEMONSTRATION.**

Every mandatory acceptance gate from the independent final-release review (13–14 December 2026, reviewed revision `8128097`) was reproduced, root-caused and repaired, or built where it was missing (the MCP server). All local gates pass with regenerated, fingerprint-bound evidence — 429/429 offline cases, 130/130 browser gates, 37/37 MCP acceptance checks, 54/54 RLS matrix, classification 16/20 with the four cropped variants honestly UNKNOWN — and the submission archive was regenerated from this exact tree with a new SHA-256 release manifest. The conditions remain environmental, not product defects: production LLM/voice/Presidio/Upstash credentials do not exist on the deployment (all honestly disabled or blocked by mandatory activation gates), the competition video has not been recorded, and the official competition fields sit behind an authenticated dashboard the team must confirm manually.

**Do not claim readiness beyond this:** the 12 mandatory gates below are verified locally and (post-push) against the canonical deployment; no hosted activation, no real-citizen use and no legal-review claim is made.

---

## 2. The 12 mandatory acceptance gates — defect, root cause, repair

| # | Gate · finding (independent review of `8128097`) | Root cause | Repair (verified by) |
|---|---|---|---|
| 1 | **Assistant route rendered two views** — `/assistant` opened on the dashboard hero AND rendered the assistant below it | the page-metadata map omitted `/assistant`, which activated the `!pages[route]` dashboard fallback above the real view | `/assistant` entry added to the pages registry (title/tagline in both languages); the route now renders exactly one intended view — direct visit, refresh and sidebar click, desktop and mobile (BR-19a–e + heading check BR-19b) |
| 2 | **The built-in NID image triggered a false "resembles another document type" warning**; benchmark classification was 12/20 | the classifier had no English NID-heading signal (Bengali heading = 3 pts, "National Identity Card" = 2 pts, threshold 3), and structure-only text was guessed as OTHER with a misleading warning | honesty contract in `classify.mjs`: an explicit English identity-card heading scores 3 (parity with the Bengali heading); a self-declared `Document Type:` line scores 3; **conflicting or weak evidence → UNKNOWN with an explicit uncertainty note, never "another document type"**, and no slot-mismatch warning is raised for an honest UNKNOWN; the shipped sample texts are frozen regression cases (DOC-CLS-08..12); benchmark classification **12/20 → 16/20** — the remaining four cropped variants (heading cropped away) report honest UNKNOWN; the uncertainty now renders in the provenance panel |
| 3 | **Imported TXT files were labeled "Manual entry"** | the plain-text branch assigned `MANUAL_ENTRY` | new `IMPORTED_TEXT` provenance method — "Imported text file" (বাংলা: ইমপোর্ট করা টেক্সট ফাইল); "Manual entry" is now reserved for hand-typed values (first keystroke with no extraction records the honest manual-entry source); DOC-LIFE-01..09 unit cases + the real-upload browser gate BR-20/20b |
| 4 | **Dashboard counted 5 retrievable sources under the label "Official source records"** while the registry holds 12 registered | the stat card bound `registry.retrieved` to a registry-wide label | the card is now "Retrievable sources · 5 of 12 registered sources retrievable" (same wording as the source-registry page), computed from the live registry — never a hardcoded number |
| 5 | **Bengali/English localization inconsistencies** — the homepage judge panel stayed English in the Bengali UI and duplicated the hero's launch action; the timeline form rendered English category values | the judge strip had no language prop; the event-type select rendered literal identifier strings | `JudgeStrip` follows the workspace language (heading, description, links in both languages) and keeps a **single prominent launch action** (the hero's), offering the distinct evidence links instead; timeline categories display localized names while **stable identifiers are preserved in saved events and exports** (EVENT_CATEGORIES + EVENT_LABELS) |
| 6 | **The assistant API mapped every failure to HTTP 400** — a crashed dependency told the user to correct a valid question | one catch-all around parsing, quota and generation | input validation (413/400) is separated from the generation phase (500 + `Retry-After`, server-side log of the error message only — never the question); a **simulated dependency exception** (a failing generation module injected through the real route code) asserts 500 ≠ 400 and malformed JSON still 400 (api.mjs); `tests/api.mjs` now also runs inside `npm run build`, so a handler regression blocks deployment |
| 7 | **No MCP server existed** | the checklist reported all MCP capabilities missing | `mcp/server.mjs`: stdio JSON-RPC 2.0, **exactly three read-only tools** — `search_evidence` (the assistant's own hybrid retrieval, same PII redaction), `get_source` (full provenance), `get_report` (generated-artifact summaries with commit provenance); MCP-01..08 |
| 8 | **No MCP client existed** | as above | `mcp/client.mjs` + `npm run mcp:demo` (a real client initializes, lists tools and **executes all three** against the real server — Bengali query retrieves the GD guidance, source record returned, report totals match the artifact on disk) and `npm run test:mcp`; MCP-09..17 |
| 9 | **No MCP permissions or negative security tests** | as above | permission model enforced in code and tested (MCP-20..37): no write tool exists (name-screen + explicit rejections of `delete_source`/`update_evidence`/`admin_set_role`/`write_report` with the read-only message); unknown methods (-32601); pre-initialize requests (-32002); malformed JSON (-32700); batches (-32600); oversized/bound-violating arguments rejected by zod; path-traversal-shaped ids rejected; non-allowlisted report names rejected; **the NID from a question never appears in the response** (retrieval-side redaction); server keeps serving after malformed input |
| 10 | **Judge analytics had no real chart** (Recharts was a dependency but unused) | no chart component existed | the Evaluation Portal renders a **Recharts stacked bar chart** of pass/fail by suite, fed by the generated `evaluation.json` (same `groupStats` as the case table), with the generation date and commit in the caption — BR-21 asserts the chart renders from the report |
| 11 | **Documentation drifted from reality** — README said 48-case RLS (report says 54); the deployment receipt named a different commit than the live footer | hand-maintained counts | README/SUBMISSION updated from the published reports (429 offline, 130 browser, 54 RLS, 16/20 classification, six provenance methods, MCP sections); the capability registry carries an honest MCP entry (local-verification-only, not a hosted endpoint); the deployment verification is regenerated against THIS release's deployed footer and labeled by commit |
| 12 | **Submission archive contained the previous release** | regeneration step | the ZIP is regenerated from this exact v2.7.0 tree including the MCP service (`mcp/`, `tests/mcp.mjs`, `scripts/mcp-demo.mjs`, `docs/MCP_SERVER.md`) and a new SHA-256 release manifest (`public/reports/release-manifest.json`); extraction re-verified in a clean room (section 4) |

---

## 3. Actual test results (this release, this tree)

| Gate | Result | Notes |
|---|---|---|
| Offline regression (`npm test`, first half) | **429/429 PASS** | +15 v2.7.0 cases: classification honesty (DOC-CLS-04b/c, 08–12) and provenance labels (DOC-LIFE-01..09); SYNC-01..03 evidence-sync guards updated and passing |
| API validation (`npm test`, second half) | **PASS** | +2 v2.7.0 scenarios: dependency failure → 500, malformed JSON → 400 (classes distinguished); paid-protection and abuse scenarios unchanged |
| Browser behavioral gates (`node scripts/browser-gates.mjs`, production build) | **130/130 PASS** | 7 viewports EN+BN; new: BR-19a–e assistant single view (desktop+mobile), BR-20/20b TXT-import provenance via a real file upload, BR-21 Recharts judge-analytics chart; BR-06's launch locator made bilingual (matching the suite's own convention — the app's Bengali default is intentional) |
| MCP acceptance (`npm run test:mcp`) | **37/37 PASS** | real stdio server + real client; artifact `public/reports/mcp-validation.json` |
| MCP demonstration (`npm run mcp:demo`) | **3/3 tools executed** | live retrieval, source provenance, report numbers matching the artifact; negative check refused |
| RLS + workflow matrix (`npm run test:rls`) | **54/54 PASS** | unchanged from v2.6.2 (embedded PostgreSQL 16 + auth shim) |
| OCR (`npm run test:ocr`, frozen fixtures) | name **19/20** · DOB **18/20** · classification **16/20** · avg ~286 ms | classification up from 12/20; the four cropped variants are honest UNKNOWN with explicit uncertainty notes (never guessed) |
| Typecheck / Lint | **clean / 0 errors** (14 pre-existing warnings) | |
| Production build (`npm run build`) | **PASS** | now runs evaluate.mjs AND api.mjs before `next build` — a handler regression blocks deployment |
| Production smoke (`npm run test:production`) | **PASS** | 16 routes, genuine 404s, static artifacts, evidence + assistant APIs (incl. 400/500 separation at the HTTP level) |
| Report fingerprints (`npm run verify:reports`) | **PASS** | evaluation.json (engine scope) and browser-gates.json (app scope) match the current tree |

**Failed / blocked / skipped (reported separately, per policy):** none failed. Blocked-by-environment (unchanged, honest): hosted Supabase end-to-end, real Upstash store concurrency, hosted Presidio, multilingual production voice (no provider credential — typed questions remain fully available), Firefox/WebKit browser passes. Skipped by design: live-model calls in the default build suite.

---

## 4. Clean-room archive validation

Extracted the regenerated ZIP into an empty directory and, from that tree alone: `npm ci` (locked deps) → offline tests + API suite **PASS** → production **build PASS** → required files verified present (`middleware.ts`, `vercel.json`, `LICENSE`, `.env.example`, lockfile, migrations 0001–0004, one-pager MD+PDF, `scripts/verify-reports.mjs`, **`mcp/server.mjs`, `mcp/client.mjs`, `tests/mcp.mjs`, `scripts/mcp-demo.mjs`, `docs/MCP_SERVER.md`**) → `npm run test:mcp` **PASS inside the extract** → report fingerprints re-verified inside the extract.

---

## 5. Production capability status (deployed configuration, honestly separated)

Unchanged from v2.6.2 except where noted:

- **Deterministic engine, retrieval, OCR (now with honest uncertainty), letters, guided Amina demo, judge portals (now with a real chart):** runtime-verified, deployed.
- **MCP server (new):** implemented and locally verified (37/37 + 3/3 demo) — a LOCAL stdio service; not an HTTP endpoint on the Vercel deployment, and never claimed to be.
- **LLM:** production **disabled/not activated** — no credentials on the deployment; paid inference would additionally require the Upstash store (mandatory fail-closed policy). The public assistant runs the labeled offline evidence-grounded path.
- **Voice:** production **disabled** (no multilingual provider credential; sandbox provider measured English-only). Typed questions in Bengali/English/Banglish are fully available.
- **Upstash / Presidio / hosted Supabase:** unchanged — not configured; honest disabled states, no fake activation.

---

## 6. Submission archive

- **Archive:** `public/reports/CivicProof_Submission_Package.zip` — regenerated from this exact v2.7.0 tree (allowlist; `.venv`/node_modules/caches/secret patterns excluded; integrity validated with `zipfile.testzip`), now including the MCP service and its documentation.
- **SHA-256, size, inventory:** `public/reports/release-manifest.json` (archive digest + per-entry hashes; the manifest sits next to the archive — an archive cannot contain its own digest).
- **One-page summary:** `docs/PROJECT_SUMMARY_ONE_PAGER.md` + `public/reports/PROJECT_SUMMARY_ONE_PAGER.pdf`.

---

## 7. Deployment verification (fresh browser, canonical deployment)

Verified against https://civic-ten-nu.vercel.app/ **after** the release push: **13/13 passed**, run 2026-12-14T05:35:08Z (terminal pass — deployed label **`Release v2.7.0 · ba7fcec`**, matching the tree head at run time after the documentation-reconciliation commit; machine-readable results in `public/reports/deployment-verification.json`, screenshots in `public/reports/screenshots/deployment/`; an earlier identical 13/13 pass ran against `107f3fb` at 05:01:45Z). Checks: exact deployed revision vs GitHub HEAD (DEP-01, expected version derived from `lib/civic/release.mjs` — never hardcoded), homepage + guided demo with the honest not-live-OCR label (DEP-02, bilingual launcher), **genuine image-OCR upload extracting "Amina Rahman" through the deployed app** (DEP-07, input value + expanded live-OCR panel), name discrepancy after human confirmation (DEP-03) and consistent DOB (DEP-04), evidence-grounded typed answer (DEP-10), multilingual assistant answers over the deployed API — English/Bengali/Banglish with citations and fictional PII never echoed (DEP-11), honest voice-disabled state in UI and API (DEP-15), letter draft with editable text and enabled download (DEP-12), the four evidence portals (DEP-13), session clearing (DEP-14), **deployed submission archive byte-identical to this tree** (sha256 `2a76b080…`, DEP-16), and no app/OCR-asset request failures (DEP-18, aborted RSC prefetches excluded).

---

## 8. Remaining owner/team actions (environmental, not product defects)

1. **Competition dashboard (team, manual):** track, eligibility, exact deadline, required format, video spec, rubric — behind the authenticated cloudcampbd.com dashboard; nothing was submitted on the team's behalf.
2. **Record the 3-minute video** from VIDEO_SCRIPT.md — no video exists yet.
3. **Optional production AI (owner, ordered):** Upstash first (required for any paid inference), then the provider key + bounded live test.
4. **Optional multilingual voice:** Whisper-family credential + explicit `AI_TRANSCRIPTION_ENABLED=true`; run the provider-aware benchmark before claiming any language.
5. **Specialist rule review** (19 draft mappings) and the ten-participant usability study.
6. Hosted Supabase and Firefox/WebKit browser passes if required.

Real-world identity-processing readiness is NOT claimed: this is a synthetic-only preparation prototype.
