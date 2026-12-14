# CivicProof AI — MCP Server (read-only, exactly three tools)

The repository ships a real **Model Context Protocol (MCP) server** that exposes
CivicProof AI's evidence, source provenance and generated quality reports to
any MCP client over the standard stdio transport (newline-delimited
JSON-RPC 2.0). It is a local service — `node mcp/server.mjs` — and is **not**
deployed as an HTTP endpoint on the Vercel site.

## The three tools

| # | Tool | What it returns |
|---|------|-----------------|
| 1 | `search_evidence` | Clause-level passages from the official evidence registry, retrieved with the **same hybrid retrieval the assistant uses** (BM25 + hashed lexical vectors + reciprocal rank fusion), including the same outbound PII redaction. Every result carries `evidenceId`, `sourceId`, `ruleIds`, `service`, `language` and `reviewStatus`. |
| 2 | `get_source` | The full provenance record of one registered source (title, authority, URL, access status, retrieval method, honest availability limits). |
| 3 | `get_report` | The summary of a machine-generated quality report — `evaluation`, `ocr-evaluation`, `privacy-evaluation`, `browser-gates`, `supabase-rls`, `voice-evaluation`, `capability-matrix`, `source-registry`, `challenge200` — always with `runDate`, totals and the generation commit. Numbers are read from the generated artifact; nothing is hardcoded. |

## Permission model (enforced in code, tested in `tests/mcp.mjs`)

- **Read-only by construction**: there is no write, mutate or delete tool. A
  caller cannot create, modify or delete anything through this server.
- Only five JSON-RPC methods are served: `initialize`,
  `notifications/initialized`, `ping`, `tools/list`, `tools/call`. Everything
  else — including `resources/read` and `prompts/get` — is rejected with
  `-32601`.
- Any request **before the `initialize` handshake** is rejected with `-32002`.
- Every tool argument is validated with **zod** and bounded (query ≤ 500
  chars, limit ≤ 10, `sourceId` must match `SRC-\d{2}`, report names come from
  a fixed enum allowlist) so no path outside `public/reports/` can be read.
- Oversized messages (> 256 KiB), invalid JSON (`-32700`), batch requests
  (`-32600`) and unknown tools (`-32602`) are all rejected; the server keeps
  serving after malformed input.
- The server never logs tool arguments (they may contain citizen text) and
  never returns credential-shaped material.

## Run it

```bash
# Interactive demonstration: initialize → list → execute all three tools → negative check
npm run mcp:demo

# Acceptance suite (37 checks: gates 7–9) — writes public/reports/mcp-validation.json
npm run test:mcp
```

To connect your own MCP client, run `node mcp/server.mjs` and speak the MCP
stdio protocol to it. `mcp/client.mjs` is a minimal reusable client
(spawn + JSON-RPC framing) used by both the demo and the tests.

## Honest limitations

- The MCP server is a **local stdio service**; it is not part of the Vercel
  deployment and has no HTTP surface.
- `search_evidence` inherits the registry's honest scope: a small, dated,
  PENDING-review source collection. Missing support never proves a request is
  invalid.
- Verification status is *local-verification-only*: the acceptance suite runs
  the real server and client processes, but no hosted MCP deployment exists.
