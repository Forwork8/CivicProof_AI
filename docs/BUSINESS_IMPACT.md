# CivicProof AI — Business Case & Impact Model (Phase 13)

**Status: hypotheses with a measurement plan. No customers, partnerships, revenue, adoption, or government endorsement exist. No participant testing has been conducted; the ten-participant protocol is ready (`docs/USABILITY_STUDY_KIT.md`) and its results register is explicitly pending (`docs/USABILITY_RESULTS.md`) — every user-impact metric below stays a hypothesis until genuine observations are recorded there.**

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
