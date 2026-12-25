# Second hardening pass — AI validation and release safeguards

The candidate rejects unsupported model verdicts, private content and numeric values absent from cited original passages. This is conservative lexical/relevance validation, not a proof of entailment or legal correctness. Negation recognition includes short Bengali and English tokens. Provider exceptions are summarized without raw error messages.

Paid inference requires an HTTPS provider endpoint and HTTPS shared store, rejects redirects and malformed Redis transaction results, and reserves a budget slot for explicit verification. Runtime reservation counting now includes global-store reservations; live test runners cap retry attempts against their remaining budget. Model status checks configuration before historical verification, and does not silently fabricate a reported model name. Credential values are not committed.

Privacy regression cases use synthetic strings only. PII recognizers remain heuristics; real documents remain out of scope. A complete hosted deployment and live inference require authorized provider/store configuration and separate runtime verification.

Validation: npm run typecheck; npm test (429 core checks plus API and dedicated reference and hardening suites). Complete hosted checks are not claimed here. Historical reports are not new production evidence.
