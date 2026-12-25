# P0/P1 release candidate and activation checklist

## Verified in this pass

- npm run typecheck, npm run build (includes npm test): 429/429 historical core assertions plus new reference, AI hardening, review security and API suites. These are local results, not new browser results.
- Current migrations 0001–0005: 22 focused in-process PostgreSQL/WASM (PGlite 0.6.4) SQL/RLS checks, including the complete synthetic case → request → assignment → review → citizen outcome → closed case and suspended-admin denial. The original native PostgreSQL 16 test runner was blocked here by socket permission; its previously published 54 checks cover migrations 0001–0004 only. No hosted Supabase claim.
- Local Next.js production server: 13 routes returned expected 200 or disabled-workflow 503 and security headers; readiness correctly reports disabled integrations.
- Fixed submission RPC missing review request; eliminated direct table workflow writes; transactional state locks and terminal-state guards; registry-constrained evidence and generated summaries; reviewer and admin profile-active gating; strict same-origin bounded JSON; OTP verification and safe redirect; reviewer case selection; citizen opinion supersession and owner filtering.
- Added passive /api/readiness with explicit unverified/disabled states. New release remains synthetic-only. Optional hosted check script defaults to no external model inference.

## Operator steps before enabling

1. Confirm organizer permission for a post-submission release. Use preview branch first.
2. In the authorized Supabase project, back up and apply 0001–0005 in order (only unapplied migrations if upgrading). Inspect historical orphan cases manually; migration 0005 does not invent a request or erase data. Provision individually authorized synthetic citizen, reviewer and administrator test accounts; assign roles only via authorized database administration. Configure email auth templates/allowed callback URL and verify actual sign-in. Do not expose service-role key.
3. Set server/runtime and build settings: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (only publishable/anon), NEXT_PUBLIC_REVIEW_WORKFLOW_ENABLED=true **only after hosted migration and role checks**. Test cross-user isolation, direct RPC denial, review assignment, correction, terminal status, and audit integrity. Never upload real identity documents.
4. Set AI_ENABLED=true, AI_PROVIDER=openai, AI_CHAT_MODEL to an authorized compatible model, OPENAI_API_KEY, UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN on server only. Optional OPENAI_BASE_URL must use HTTPS; set conservative AI_DAILY_BUDGET and RATE_LIMIT_HMAC_KEY. Do not commit or expose credentials. Voice remains disabled unless independently qualified.
5. Redeploy preview and verify expected commit: `CIVIC_DEPLOYMENT_URL=https://<authorized-preview> CIVIC_EXPECTED_COMMIT=<full-sha> npm run test:hosted:readiness`. With an approved provider-call budget, append `-- --live` to demonstrate a cited actual model response. Run the full browser suite from complete checkout, including binary assets.
6. Replay the hosted workflow with test accounts; collect anonymized evidence. Specialist review and real-world user validation are independent gates and cannot be created by code. Do not claim real citizen production readiness.

## Repeat local database verification

Install the separate test dependency in a temporary directory: `npm install --prefix /tmp/civic-pglite @electric-sql/pglite@0.6.4`. Then run `CIVIC_PGLITE_MODULE=file:///tmp/civic-pglite/node_modules/@electric-sql/pglite/dist/index.js npm run test:review:wasm`. This starts no external server and does not contact Supabase. It must not replace the native or hosted PostgreSQL/RLS test after deployment.

## Release decision

GO for reviewed synthetic preview candidate if the competition allows changes. NO-GO for real-citizen service or a claim of live/hosted integration until verified on that host. No secrets committed; no main merge or production promotion performed by this commit.
