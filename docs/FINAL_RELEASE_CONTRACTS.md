# CivicProof AI — release contracts (25 December 2026)

AI-assisted internal engineering review, not independent judging, legal certification, or government approval. Scope: synthetic e-passport re-issue preparation only. Candidate branch: hardening/transparent-government-final, PR #2. Historical judging artifacts are retained unchanged; do not use their scores as fresh production results.

## Requirements and acceptance gates

| Contract | Evidence / current state | Required before calling it complete |
|---|---|---|
| Original submission and deadline | Organizer policy requires truthful submission, tools and contributor disclosure; update window permission unverified | Written organizer confirmation before replacing submitted artifact or link |
| Localized citizen access | Bangla/English UI, Banglish text retrieval; historical guided demo | New production browser smoke, mobile viewport and one uninterrupted synthetic demonstration |
| Public service transparency | Official fee table, service paths and source→passage→rule explorer in candidate | Verify public candidate route, direct official link and date; no claim of public spending analytics or graph database |
| Source accuracy | 12 source records, 5 retrievable, 28 chunks, 19 draft mappings, 0 specialists | Qualified independent review, versioned source checks and adjudication before real-citizen service |
| AI authority | Deterministic core, abstention, cited generation gate, offline fallback | One real authorized inference with returned citations, correct negation/conditions and a measured fallback; no invented live performance |
| Body parsing / availability | Bounded UTF-8 JSON byte reader, timeout, role-isolated auth middleware; API regressions pass | Repeat deployed body boundary/timeout smoke and no-store checks |
| Compound citation integrity | Each referenced ID returned with evidence; bounded by 2 results per fixed intent | Regression remains green; do not equate citation linkage with independent correctness |
| OCR | Browser worker lifecycle mock regressions pass; historical synthetic name 19/20, DOB 18/20, classification 16/20 | Real browser image OCR on current deployment; disclose CDN dependency and benchmark version difference |
| Human workflow | 6 hosted migrations, 8 RLS-enabled tables; rollback-only role/ACL smoke succeeded on hosted Postgres 17 | Provision approved demo accounts, real OTP + JWT browser citizen/reviewer/admin flow, cross-user negative tests, verify data cleanup |
| Security | Anonymous helper access removed and direct authenticated table writes revoked; remaining authenticated definer advisories (intended guarded RPCs) and performance warnings | Review each definer privilege and query plan; penetration/privacy assessment before real personal data; no secret in public env |
| Privacy | Fictional fixtures only; free text cannot be guaranteed synthetic; Presidio optional and not hosted verified | No real identity uploads; external inference privacy review, representative leakage testing and explicit consent; delete/retention operational runbook |
| Evidence reporting | Current 429 core suite pass, extra API and lifecycle tests; local typecheck/lint/build pass | Fresh browser-gates report with matching fingerprint (historical 130 checks do not match new tree); correct revision labels |
| Deployment identity | Candidate preview build success on d8b133b; submitted URL still observed on 7de1511 in previous live audit | Actual Vercel auth/config, compare repository + full commit + URL, verify unauthenticated judge access; no unauthorized promotion |
| Impact / commercial value | TIB sector context, no actual customer pilot, no revenue | Pilot with informed participants (appropriate privacy/approval); measure preparation time, avoidable visits, citation comprehension, false guidance and abstentions; report uncertainty |

## Test evidence and limitations

- `npm test`: 429 core cases plus independently scoped contract/API tests (developer-authored).
- `npm run typecheck`, `npm run lint`: pass (0 ESLint errors; 19 warnings remain in audit checkout).
- `npm run build`: native Next.js production build passed locally.
- Local production-like smoke used an intentionally unavailable fictional auth endpoint with workflow enabled: homepage, transparency, evaluation, readiness and evidence returned 200; account/review/admin redirected; cases/review/admin APIs denied unauthenticated requests and used no-store. Not a real hosted login test.
- Hosted SQL test file: `supabase/tests/hosted_workflow_rollback.sql`. Synthetic fixtures rolled back; zero test cases/profiles remained. Not evidence of actual user account enrollment or browser authentication.
- Voice disabled; historical Bengali WER 159.8%, Banglish 100%. Do not show as working.
- Historical browser fingerprint does not match the changed candidate. Do not silently reuse it as current release certification.
- Live provider credentials, distributed budget store, and Vercel dashboard authentication not available in audit. No paid requests executed; no fake provider added.
- Release gate: **NO-GO for unrestricted real citizen production. Conditional demo candidate only** after verified deployment and event permission.

## Primary references

- Organizer submission rules: https://cloudcampbd.com/events/ai-builders-congress/policies/submission
- AI usage and provenance: https://cloudcampbd.com/events/ai-builders-congress/policies/ai-usage
- Competition public page: https://cloudcampbd.com/ai-builders-congress
- Official passport fees and procedures: https://www.epassport.gov.bd/instructions/passport-fees
- TIB National Household Survey 2023 (published 2024): https://www.ti-bangladesh.org/en/articles/press-release/7136
- Supabase RLS: https://supabase.com/docs/guides/database/postgres/row-level-security

## Disclose contribution

Team authors must review and understand the code and decisions, and disclose AI-assisted coding, research, testing, external source data and any human mentor contributions. The audit itself is assistant-generated. No independent expert approval or competition score is asserted.
