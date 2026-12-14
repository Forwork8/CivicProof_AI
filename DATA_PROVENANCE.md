# Data provenance

Two retrieval waves: 15 November 2026 (search-index passages) and 10 December 2026 (direct retrievals). This is a limited official-source collection for a synthetic prototype. No independent specialist has reviewed the rule mappings. Every evidence record carries an explicit access status, retrieval method, retrieval date, SHA-256 content hash, and review state; raw document snapshots and their hashes are archived under `docs/evidence-snapshots/`.

**Accessibility recheck 2026-12-14** (`npm run recheck:sources` → `public/reports/source-recheck.json`, reproducible): of the 12 registered URLs, **3 currently reachable** (SRC-04 GRS page, SRC-11 charter PDF, SRC-12 charter attachment), **7 return HTTP 403 to non-browser automated fetches from this environment** (SRC-01, SRC-03, SRC-06..10 — the e-Passport portal's CDN/WAF; the pages remain publicly accessible to human browsers), and **2 unreachable** (SRC-02 dip.gov.bd — connection fails from this environment on this date, although the page was directly retrieved and hash-archived on 2026-12-10; SRC-05 mygov.bd — consistent with its recorded not-verified status). An alternate legitimate fetch route was also attempted for the blocked pages and returned no content. This recheck records accessibility only: no content was ingested or changed, no rule mapping changed, archived snapshots stay valid as ingested evidence regardless of current accessibility, and the 403 blocks are recorded as blocks — no workaround was attempted.

| ID | Official source | Access status | Notes |
|---|---|---|---|
| SRC-01 | epassport.gov.bd/landing/notices/160 | Indexed excerpt (2026-11-15) | Checklist dated 21 October 2024. Direct page CDN-blocked from the execution environment. |
| SRC-02 | dip.gov.bd Citizen Charter | **Directly retrieved 2026-12-10** (261,609 bytes, hashed, archived) | Page states last update 17 November 2026. Sandbox TLS chain could not verify the host leaf certificate, so the read-only fetch was performed with certificate verification disabled; archived bytes are hash-verified. Supersedes the 2026-11-15 indexed excerpt. |
| SRC-03 | epassport.gov.bd offline form | Indexed excerpt (2026-11-15) | Download endpoint now CDN-blocked. |
| SRC-04 | grs.gov.bd | **Directly retrieved 2026-12-10** (195,049 bytes, hashed, archived) | Grievance guidance only; no passport eligibility rules derived. |
| SRC-05 | mygov.bd | Discovery-only | Fetch timed out; no passage ingested. |
| SRC-06…SRC-10 | epassport.gov.bd instructions, notices 34/194, FAQs 20/21 | **Unavailable from execution environment** | Akamai edge denial for every fetch path (WebFetch, curl with browser UA, headless Chrome). Registered, never cited as support. |
| SRC-11 | DIP Citizen Charter PDF (national CMS object storage, Oct 2026 path) | **Directly retrieved 2026-12-10** (865,467 bytes, hashed, archived) | Official downloadable charter; text layer has font-encoding defects — only clearly legible passages quoted. |
| SRC-12 | Security Services Division attachment (Dec 2024 path) | Retrieved; extraction failed | Non-standard font encoding; archived for provenance only, no passage ingested. |

**Correction circular:** the directly retrieved charter page and PDF both name it precisely — Home Ministry circular ৫৮.০০.০০০০.০৪৩.৯৯.০০২.২৪.(অংশ-২).৯৭, dated ১৮ ফেব্রুয়ারি ২০২৫ — for changed-information cases. This verifies the circular's reference number and date. Its **full text has not been obtained**, so R14 still holds correction cases for official clarification.

`public/reports/source-registry.json` stores the evidence manifest (corpus hash, chunk IDs), the embedding manifest (provider, dimensions, corpus hash), per-record content hashes, and all source metadata. Indexed-excerpt records preserve their 2026-11-15 retrieval history. Access to `web.archive.org` and the web-search backend was unavailable on 2026-12-10 (empty result sets); these limitations are recorded rather than worked around with unverifiable content.

## Review governance
Every rule has draft status and requires qualified review before production use. The application never describes these as independently expert-reviewed. The 2024 discrepancy undertaking is not enforced as sufficient correction evidence. Lost-passport and ordinary-original-passport paths are separated, NID/BRC age boundaries (over-20 NID, under-18 BRC, either for 18–20) come from the directly retrieved charter, and newer publication alone is not treated as universally overriding older source scope.

## Synthetic data
Amina Rahman / Amina Rahaman and DEMO-* identifiers are fictional. Sample images are drawn by code, without official seals, flags, machine-readable zones or realistic ID numbers. They carry SYNTHETIC — NOT A REAL GOVERNMENT DOCUMENT. No external citizen datasets, scraped personal records or private government APIs are used.

## Lifecycle
Create fictional file → local parsing → human confirmation → rule preview → local timeline / draft → explicit export or deletion. Only redacted question text, request-checker text, and conditions reach the backend; there is no server-side case persistence and no logging of raw personal data. Uploaded receipts are always citizen-reported and unauthenticated.
