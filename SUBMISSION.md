# CivicProof AI — submission evidence

**Team:** AGI · **Project lead:** Adil · **Domain:** CivicSphere AI · **Challenge:** Transparent Government

## Story
Digital government portals do not remove every preparation and communication barrier. Citizens may encounter inconsistent identity fields, conditional documentation rules and unexpected requests. CivicProof makes the evidence visible: compare confirmed fields, inspect applicable official-source passages, preserve a citizen-reported journey and prepare a respectful clarification request. The initial scope is Bangladesh e-Passport re-issue.

## Proof
The source includes a functioning citizen workspace, actual local file extraction, deterministic comparison and conditional evaluation, hybrid evidence retrieval (BM25 + labeled hashed-vector lexical fallback + RRF fusion), session-based timeline, editable Bangla/English letters, exports, deletion and a technical portal. The workspace keeps its state across navigation (in-memory relay, nothing persisted). Three reproducible judge scenarios are documented. Real evaluation results are in evaluation.json. All records shown are synthetic.

## AI-native build
The coding assistant implemented source, synthetic fixtures, tests and documentation from the user's product brief. Runtime AI consists of Tesseract OCR (English/Bangla models downloaded into the browser), a gated evidence-bound LLM assistant path (live-verified once on the HOST-LOCAL SANDBOX provider — the production deployment has no LLM credentials and runs the labeled offline deterministic path; the deterministic engine stays authoritative; paid inference fails closed whenever required distributed rate-limit protection is unconfigured, unreachable or malformed), and voice transcription (implemented behind an EXPLICIT AI_TRANSCRIPTION_ENABLED=true opt-in; English-verified on the sandbox provider only — the production deployment has no transcription credentials, so the microphone is clearly disabled there). Explanations and letters are deterministic, and rules remain draft mappings awaiting specialist review. No independent legal review is claimed.

## Data lifecycle
Watermarked synthetic file → local OCR/PDF parsing → user correction and confirmation → conservative comparison / conditional checklist → optional local event → editable draft → user export or explicit deletion. Raw uploaded files and OCR stay browser-local. The request checker sends fictional request text and context to the same-origin backend without case persistence. Source registry entries retain URL, authority, date uncertainty, version and scope.

## Prompt library
PROMPT_REGISTRY.md contains the actual development brief reference, OCR configuration, current deterministic letter-template contract, and clearly labeled undeployed LLM extraction/explanation prompts. Source-grounded response schemas and uncertainty instructions are documented for future integration; no model execution or token reduction is invented.

## Build provenance
The source of truth is versioned at https://github.com/Shamimhasan8/CivicProof_AI; the canonical deployment is https://civic-ten-nu.vercel.app/ and publishes its application version and deploying commit. The downloadable source ZIP contains application files, locked dependencies, test suite, source registry and documentation. No artificial activity commits were requested or created. No real citizen data or secrets are included.

## Tools and IDE
ChatGPT Work coding environment, Node, Next.js 16 + React 19 + TypeScript, native Vercel deployment (canonical), Lucide icons, Tesseract.js, PDF.js, Git, Node assertions, embedded-PostgreSQL RLS tests and Playwright browser interaction testing. PostgreSQL/Supabase migrations exist and are locally verified (54/54, including the 0004 workflow-authority migration) but hosted credentials are not configured. pgvector, FastAPI, vector embeddings, Figma and fine-tuning were not used in the deployed prototype. (Historical note: the earliest build targeted a Cloudflare Worker via the Vinext framework; that path is preserved in the repository for reference only and is NOT the deployment target.)

## MCP usage
The repository ships a real MCP server (`mcp/server.mjs`, stdio JSON-RPC 2.0) exposing **exactly three read-only tools**: `search_evidence` (the assistant's own hybrid retrieval over the official registry, with the same outbound PII redaction), `get_source` (full source provenance) and `get_report` (summaries of the generated quality reports with generation-commit provenance). There is no write, mutate or delete tool — the permission model is read-only by construction and enforced in code (zod-validated bounded arguments, fixed report allowlist, pre-initialize rejection, unknown method/tool rejection). A real client (`mcp/client.mjs`) drives it: `npm run mcp:demo` initializes, lists the tools and executes all three; `npm run test:mcp` is the 37-check acceptance suite (handshake, exactly-three tools, all three tools executed, permissions and negative security tests) recorded in public/reports/mcp-validation.json. It is a local stdio service — not an HTTP endpoint on the Vercel deployment. Development additionally used connected source-research and hosting tools; this does not make the application itself anything more than what is described here.

## Evaluation
429 deterministic offline cases, 200 challenge cases, a 130-check behavioral browser suite (real wheel/keyboard/click interaction at 7 viewports in both languages, computed WCAG contrast, guided-demo scenario, assistant answer/abstention, letter generate-edit-download verification, microphone lifecycle with deterministic audio fixtures, deliberately delayed-response race gates, the v2.7.0 assistant-single-view gates BR-19, the TXT-import provenance gate BR-20 and the Recharts judge-analytics gate BR-21), the 37-check MCP acceptance suite, the 54-case RLS + workflow-authority matrix on real PostgreSQL, and the measured OCR, privacy and provider-aware voice benchmarks are recorded in the generated JSON reports, with limitations stated. OCR classification is 16/20 on the frozen fixtures, with the four cropped-heading variants reported as honest UNKNOWN (never guessed). Raw-image OCR accuracy and independently reviewed citation correctness are not established beyond the developer-authored benchmarks. Browser QA findings are in docs/QA.md.

## Links and access
- Canonical site: https://civic-ten-nu.vercel.app/ — native Next.js production deployment on Vercel.
- GitHub (source of truth): https://github.com/Shamimhasan8/CivicProof_AI — every deployment is traceable through the release metadata (application version + deploying commit) in the application footer.
- Original ChatGPT Sites deployment (non-canonical alternative): https://civicproof-ai-agi.adilshamim80.chatgpt.site/
- Live documentation: open Technical docs from the live navigation.
- Evaluation / architecture / design evidence: available through the documentation portal and source ZIP.
- Figma: none; the working application and actual screenshots are the design evidence.
- YouTube: not recorded or uploaded. VIDEO_SCRIPT.md supplies the 175-second (three-minute-class) target storyboard and narration; the duration target is consistent everywhere and the actual recording remains a team action.

The Site starts private. Judge access is not implied by a working owner preview. Do not submit a private link as publicly accessible without configuring the intended audience through the owner's authorized sharing workflow.

## Honest remaining work
Qualified specialist review of rules; current circular ingestion; more representative OCR and semantic evaluation; a connected LLM if justified; authenticated production case storage and rate controls; GitHub target publication; recorded YouTube video; confirmed judge access. No claims of users, partnerships, legal authority or competition outcomes are made.
