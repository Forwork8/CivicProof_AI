#!/usr/bin/env node
/**
 * CivicProof AI — MCP server (Model Context Protocol over stdio, read-only).
 *
 * EXPOSES EXACTLY THREE READ-ONLY TOOLS over the same libraries the public
 * application uses (single source of truth — no parallel data path):
 *
 *   1. search_evidence  — the assistant's own hybrid retrieval (BM25 +
 *      hashed vectors + RRF), with the same outbound PII redaction, over the
 *      same official-evidence registry.
 *   2. get_source        — the full provenance record for one registered
 *      source (access status, retrieval method, honest limits).
 *   3. get_report        — the summary of a machine-generated quality report
 *      (evaluation, OCR, privacy, browser gates, RLS, voice, capability
 *      matrix, source registry, challenge200), with generation provenance.
 *
 * PERMISSION MODEL (all enforced in code, and tested by tests/mcp.mjs):
 *   - There is NO write, mutate or delete tool. A caller cannot create,
 *     modify or delete anything through this server.
 *   - Only the JSON-RPC methods `initialize`, `notifications/initialized`,
 *     `ping`, `tools/list` and `tools/call` are served; anything else is
 *     rejected with -32601.
 *   - Requests before a completed `initialize` handshake are rejected with
 *     -32002.
 *   - Every tool argument is validated with zod and bounded; oversized or
 *     malformed input is rejected, never guessed.
 *   - Report names come from a fixed allowlist (enum), so no path outside
 *     public/reports/ can be read.
 *   - The server never logs tool arguments (they may contain citizen text)
 *     and never returns credentials.
 *
 * Transport: newline-delimited JSON-RPC 2.0 over stdin/stdout (the MCP stdio
 * transport). Start with: node mcp/server.mjs
 */
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';
import { buildHybridIndex, hybridRetrieve } from '../lib/civic/retrieval/hybrid.mjs';
import { evidenceIndex, rules, sources } from '../lib/civic/engine.mjs';
import { APP_VERSION } from '../lib/civic/release.mjs';

export const SERVER_INFO = { name: 'civicproof-mcp', version: APP_VERSION };
export const PROTOCOL_VERSION = '2024-11-05';
export const MCP_TOOL_COUNT = 3;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_LINE_BYTES = 256 * 1024;

/* ── Tool argument schemas (zod) ──────────────────────────────────────── */
const SearchArgs = z.object({
  query: z.string().trim().min(1, 'query must be 1–500 characters').max(500, 'query must be 1–500 characters'),
  limit: z.number().int().min(1).max(10).optional(),
});
const SourceArgs = z.object({
  sourceId: z.string().regex(/^SRC-\d{2}$/, 'sourceId must look like SRC-01 … SRC-12'),
});
const REPORTS = [
  'evaluation',
  'ocr-evaluation',
  'privacy-evaluation',
  'browser-gates',
  'supabase-rls',
  'voice-evaluation',
  'capability-matrix',
  'source-registry',
  'challenge200',
];
const ReportArgs = z.object({
  report: z.enum(REPORTS),
});

/* ── Tool definitions (JSON Schema for the MCP client) ────────────────── */
export const TOOL_DEFINITIONS = [
  {
    name: 'search_evidence',
    description:
      'Search the official evidence registry with the same hybrid retrieval the CivicProof AI assistant uses ' +
      '(BM25 + hashed lexical vectors + reciprocal rank fusion, PII redacted first). Returns clause-level ' +
      'passages with source, rule and review provenance. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 500, description: 'Question in Bengali, English or Banglish' },
        limit: { type: 'integer', minimum: 1, maximum: 10, description: 'Maximum passages to return (default 4)' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_source',
    description:
      'Return the full provenance record for one registered source (title, authority, URL, access status, ' +
      'retrieval method, honest availability limits). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceId: { type: 'string', pattern: '^SRC-\\d{2}$', description: 'Registry id, e.g. SRC-01' },
      },
      required: ['sourceId'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_report',
    description:
      'Return the summary of a machine-generated quality report with its generation date, totals and provenance. ' +
      'Numbers always come from the generated artifact — never hardcoded. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        report: { type: 'string', enum: REPORTS, description: 'Report key from the fixed allowlist' },
      },
      required: ['report'],
      additionalProperties: false,
    },
  },
];

/* ── Shared retrieval index (same construction as the assistant) ─────── */
let sharedIndex = null;
async function getIndex() {
  if (!sharedIndex) sharedIndex = await buildHybridIndex(evidenceIndex(), rules, sources);
  return sharedIndex;
}

const bounded = (value) => JSON.stringify(value, null, 1).slice(0, 20000);

/* ── Tool implementations ────────────────────────────────────────────── */
export async function executeTool(name, args) {
  if (name === 'search_evidence') {
    const parsed = SearchArgs.safeParse(args ?? {});
    if (!parsed.success) return { isError: true, content: [{ type: 'text', text: 'Invalid arguments: ' + parsed.error.issues.map((i) => i.message).join('; ') }] };
    const index = await getIndex();
    const retrieval = await hybridRetrieve(index, parsed.data.query, { topK: parsed.data.limit ?? 4 });
    const results = (retrieval.results || []).map((r) => ({
      evidenceId: r.evidenceId,
      passage: r.chunk?.originalPassage ?? null,
      sourceId: r.chunk?.sourceId ?? null,
      ruleIds: r.chunk?.ruleIds ?? [],
      service: r.chunk?.service ?? null,
      language: r.chunk?.language ?? null,
      reviewStatus: r.chunk?.reviewStatus ?? null,
      rerankScore: r.rerankScore ?? null,
    }));
    const source = sources.find((s) => s.id === results[0]?.sourceId) || null;
    return {
      content: [
        {
          type: 'text',
          text:
            bounded({
              note: 'Clause-level passages from a small, dated, PENDING-review official-source collection. Missing support never proves a request is invalid.',
              retrieved: results.length,
              topSource: source ? { id: source.id, title: source.title, accessStatus: source.accessStatus } : null,
              results,
            }) || '{ "results": [] }',
        },
      ],
    };
  }

  if (name === 'get_source') {
    const parsed = SourceArgs.safeParse(args ?? {});
    if (!parsed.success) return { isError: true, content: [{ type: 'text', text: 'Invalid arguments: ' + parsed.error.issues.map((i) => i.message).join('; ') }] };
    const record = sources.find((s) => s.id === parsed.data.sourceId);
    if (!record) {
      return { isError: true, content: [{ type: 'text', text: 'Unknown source id ' + parsed.data.sourceId + '. Registered sources: ' + sources.map((s) => s.id).join(', ') }] };
    }
    return { content: [{ type: 'text', text: bounded(record) }] };
  }

  if (name === 'get_report') {
    const parsed = ReportArgs.safeParse(args ?? {});
    if (!parsed.success) return { isError: true, content: [{ type: 'text', text: 'Invalid arguments: ' + parsed.error.issues.map((i) => i.message).join('; ') }] };
    let data;
    try {
      data = JSON.parse(readFileSync(path.join(ROOT, 'public', 'reports', parsed.data.report + '.json'), 'utf8'));
    } catch {
      return { isError: true, content: [{ type: 'text', text: 'Report ' + parsed.data.report + ' is not present in this build. Run the generating command first (see docs/MCP_SERVER.md).' }] };
    }
    return { content: [{ type: 'text', text: bounded(summarizeReport(parsed.data.report, data)) }] };
  }

  throw new Error('UNKNOWN_TOOL:' + name);
}

/** Honest, bounded summary of a generated report (per-artifact reducers). */
function summarizeReport(name, data) {
  const provenance = {
    report: name,
    runDate: data.runDate ?? null,
    generatedAtCommit: data.gitCommit ?? null,
    workingTreeClean: typeof data.gitDirty === 'boolean' ? !data.gitDirty : null,
  };
  if (name === 'evaluation') {
    return { ...provenance, total: data.total, passed: data.passed, failed: data.failed, metrics: data.metrics, unmeasured: data.unmeasured };
  }
  if (name === 'ocr-evaluation') {
    return { ...provenance, overall: data.summary?.overall ?? null, honestNote: data.summary?.honestNote ?? null };
  }
  if (name === 'privacy-evaluation') {
    return { ...provenance, systems: data.systems, expectedSensitive: data.expectedSensitive ?? null, expectedClean: data.expectedClean ?? null };
  }
  if (name === 'browser-gates') {
    return { ...provenance, total: data.total ?? null, passed: data.passed ?? null, failed: data.failed ?? null };
  }
  if (name === 'supabase-rls') {
    return { ...provenance, total: data.total ?? null, passed: data.passed ?? null, failed: data.failed ?? null, engine: data.engine ?? null };
  }
  if (name === 'voice-evaluation') {
    return { ...provenance, provider: data.provider ?? null, speechType: data.speechType ?? null, summary: data.summary ?? null };
  }
  if (name === 'capability-matrix') {
    const caps = data.capabilities ?? [];
    return { ...provenance, capabilities: caps.length, areas: [...new Set(caps.map((c) => c.area))] };
  }
  if (name === 'source-registry') {
    return { ...provenance, registered: data.registered ?? null, retrieved: data.retrieved ?? null, rules: data.rules ?? null };
  }
  if (name === 'challenge200') {
    return { ...provenance, total: data.total ?? null, passed: data.passed ?? null, failed: data.failed ?? null };
  }
  return provenance;
}

/* ── JSON-RPC 2.0 / MCP protocol handling ─────────────────────────────── */
class UnknownToolError extends Error {}

export function createServer({ now = () => new Date().toISOString() } = {}) {
  let initialized = false;
  const SERVED_METHODS = new Set(['initialize', 'notifications/initialized', 'ping', 'tools/list', 'tools/call']);

  async function handle(message) {
    const { id, method, params } = message;

    if (method === 'initialize') {
      initialized = true;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: typeof params?.protocolVersion === 'string' && params.protocolVersion ? params.protocolVersion : PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions:
            'CivicProof AI read-only evidence server: three tools (search_evidence, get_source, get_report). ' +
            'There is no write, mutate or delete tool. Evidence passages stay attached to their source, rule and ' +
            'review status; report numbers always come from generated artifacts.',
        },
      };
    }
    if (method === 'notifications/initialized' || method === 'notifications/cancelled') return null; // notification: no response
    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }
    if (method === 'tools/list') {
      if (!initialized) return rpcError(id, -32002, 'Server not initialized. Send an initialize request first.');
      return { jsonrpc: '2.0', id, result: { tools: TOOL_DEFINITIONS } };
    }
    if (method === 'tools/call') {
      if (!initialized) return rpcError(id, -32002, 'Server not initialized. Send an initialize request first.');
      const toolName = params?.name;
      if (typeof toolName !== 'string' || !TOOL_DEFINITIONS.some((t) => t.name === toolName)) {
        return rpcError(
          id,
          -32602,
          'Unknown tool ' + JSON.stringify(toolName) + '. This server exposes exactly three read-only tools: ' +
            TOOL_DEFINITIONS.map((t) => t.name).join(', ') + '. No write tool exists.'
        );
      }
      try {
        const result = await executeTool(toolName, params?.arguments ?? {});
        return { jsonrpc: '2.0', id, result };
      } catch (err) {
        if (err instanceof UnknownToolError || String(err?.message).startsWith('UNKNOWN_TOOL:')) {
          return rpcError(id, -32602, 'Unknown tool. This server exposes exactly three read-only tools.');
        }
        // Tool/dependency failure: honest server error, never a fabricated result.
        return rpcError(id, -32603, 'Tool execution failed: ' + (err?.message || 'unknown error'));
      }
    }
    if (!SERVED_METHODS.has(method)) {
      if (id === undefined || id === null) return null; // unknown notification: ignored
      return rpcError(id, -32601, 'Method not found: ' + String(method) + '. Served: initialize, notifications/initialized, ping, tools/list, tools/call.');
    }
    return rpcError(id, -32600, 'Invalid request.');
  }

  return { handle, get initialized() { return initialized; }, startedAt: now() };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

/* ── stdio transport ─────────────────────────────────────────────────── */
async function main() {
  const server = createServer();
  const rl = createInterface({ input: process.stdin, terminal: false });
  const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (Buffer.byteLength(trimmed, 'utf8') > MAX_LINE_BYTES) {
      send(rpcError(null, -32600, 'Message too large.'));
      return;
    }
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      send(rpcError(null, -32700, 'Parse error: not valid JSON.'));
      return;
    }
    if (Array.isArray(message)) {
      send(rpcError(null, -32600, 'Batch requests are not supported.'));
      return;
    }
    if (typeof message !== 'object' || message === null || typeof message.method !== 'string') {
      send(rpcError(message?.id ?? null, -32600, 'Invalid request: a method is required.'));
      return;
    }
    const response = await server.handle(message);
    if (response) send(response);
  });
  rl.on('close', () => process.exit(0));
}

// Run as a script; importable for programmatic use otherwise.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('mcp server fatal:', err?.message || String(err));
    process.exit(1);
  });
}
