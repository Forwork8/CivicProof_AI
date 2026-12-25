# Transparent Government hardening candidate

Based on submitted source commit 7de151191006bcb6ed504b5a958f0a9916893b36. This branch does not replace the submitted release or authorize changes after a competition deadline.

- Public /transparency route: official domestic passport fee snapshot and service links, current registry counts, expandable source/evidence/rule relationships. Not a live spending data feed or graph database.
- Fee reference responses are deterministic, source-linked, explicitly offline and non-adjudicative. Source available through official-domain search index; verify the current schedule in the portal before payment. Overseas/special cases not covered.
- Offline retrieval no longer labels excerpts as validated model-generated claims.
- Guided typed samples are distinguished from OCR; image uploads have additional preflight and synthetic-marker checks. A marker cannot establish document provenance. Real personal data remains out of scope.
- Review comparisons share normalized comparison decisions; malformed assistant JSON receives 400.
- Added reference/API regressions and corrected a rate-limit test to clear dummy shared-store variables before local testing.

## Release gates

Run npm ci with Node 22, npm test, npm run typecheck, npm run build, browser smoke tests and production verification from a complete checkout. Published test reports remain historical until regenerated and tied to the candidate commit. The candidate does not supply provider keys, a hosted review database, specialist validation, verified voice recognition, independent impact measurements or security certification. Enable live AI only with the existing server-side credential and rate-limit configuration, verify actual inference and failure behavior. Keep voice disabled unless independently qualified. Confirm organizer rules before merging or deploying changes.
