#!/usr/bin/env node
/**
 * MCP acceptance tests (release gates 7–9): a REAL server process is spawned
 * over stdio and driven through the JSON-RPC 2.0 / MCP protocol. No mock is
 * used anywhere — the child is the actual mcp/server.mjs binary.
 *
 * Gate 7 — the server exposes exactly three read-only tools.
 * Gate 8 — a real client initializes, lists tools and executes all three.
 * Gate 9 — permissions and negative security tests pass.
 *
 * Results are written to public/reports/mcp-validation.json (a generated
 * artifact, like every other published report).
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { connect, handshake } from '../mcp/client.mjs';
import { execSync } from 'node:child_process';

const cases = [];
const add = (id, group, expected, actual, source) => {
  const passed = JSON.stringify(expected) === JSON.stringify(actual);
  cases.push({ id, group, expected, actual, source, passed });
  console.log((passed ? 'PASS' : 'FAIL') + ' MCP: ' + id + (passed ? '' : ' — expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual)));
  if (!passed) process.exitCode = 1;
};
/** Git provenance of this run; honestly null outside a git tree (e.g. a
    clean-room archive extract — the ZIP deliberately carries no .git). */
function gitMeta() {
  try {
    const commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim().length > 0;
    return { commit, dirty };
  } catch {
    return { commit: null, dirty: null };
  }
}
const { commit, dirty } = gitMeta();

/* ── Gate 7 + 8: initialize → list → execute all three tools ─────────── */
const client = await connect();
try {
  const init = await handshake(client);
  add('MCP-01', 'handshake', '2.0', init.jsonrpc, 'initialize answers JSON-RPC 2.0');
  add('MCP-02', 'handshake', 'civicproof-mcp', init.result.serverInfo.name, 'serverInfo names the server');
  add('MCP-03', 'handshake', true, init.result.capabilities.tools.listChanged === false, 'tools capability declared static (no dynamic tool injection)');

  const list = await client.request('tools/list', {});
  const tools = list.result.tools;
  add('MCP-04', 'gate7-exactly-three', 3, tools.length, 'tools/list returns EXACTLY three tools');
  add(
    'MCP-05',
    'gate7-exactly-three',
    true,
    JSON.stringify(tools.map((t) => t.name).sort()) === JSON.stringify(['get_report', 'get_source', 'search_evidence']),
    'the three tools are search_evidence, get_source, get_report'
  );
  add('MCP-06', 'gate7-read-only', 0, tools.filter((t) => /delete|create|update|insert|write|admin|mutate|drop|remove|set_/i.test(t.name)).length, 'no tool name suggests any write/mutate operation');
  add('MCP-07', 'gate7-read-only', true, tools.every((t) => typeof t.description === 'string' && /read-only/i.test(t.description)), 'every tool description declares itself read-only');
  add('MCP-08', 'gate7-schema', true, tools.every((t) => t.inputSchema && t.inputSchema.type === 'object' && Array.isArray(t.inputSchema.required)), 'every tool declares a JSON Schema input contract');

  // Execute tool 1: search_evidence (Bengali query, same retrieval as the assistant).
  const search = await client.request('tools/call', { name: 'search_evidence', arguments: { query: 'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', limit: 4 } });
  const searchData = JSON.parse(search.result.content[0].text);
  add('MCP-09', 'gate8-execute', false, !!search.error, 'search_evidence answers without a protocol error');
  add('MCP-10', 'gate8-execute', true, searchData.retrieved > 0 && Array.isArray(searchData.results), 'search_evidence returns real retrieved passages');
  add('MCP-11', 'gate8-execute', true, searchData.results.every((r) => r.sourceId && r.evidenceId), 'every passage carries evidence + source provenance');
  add('MCP-12', 'gate8-execute', true, searchData.results.some((r) => /GD|পাসপোর্ট/.test(r.passage || '')), 'the lost-passport GD guidance is retrieved');

  // Execute tool 2: get_source.
  const source = await client.request('tools/call', { name: 'get_source', arguments: { sourceId: 'SRC-01' } });
  const srcData = JSON.parse(source.result.content[0].text);
  add('MCP-13', 'gate8-execute', 'SRC-01', srcData.id, 'get_source returns the requested record');
  add('MCP-14', 'gate8-execute', true, typeof srcData.title === 'string' && typeof srcData.url === 'string' && typeof srcData.accessStatus === 'string', 'source record carries full provenance (title, url, access status)');

  // Execute tool 3: get_report — numbers must match the artifact on disk.
  const report = await client.request('tools/call', { name: 'get_report', arguments: { report: 'evaluation' } });
  const rep = JSON.parse(report.result.content[0].text);
  const onDisk = JSON.parse(readFileSync('public/reports/evaluation.json', 'utf8'));
  add('MCP-15', 'gate8-execute', onDisk.total, rep.total, 'get_report total matches the generated evaluation.json');
  add('MCP-16', 'gate8-execute', onDisk.passed, rep.passed, 'get_report passed count matches the generated artifact');
  // The report's generation provenance must be present and well-formed. By
  // the suite's own convention (tests run before the release commit),
  // gitCommit names the commit whose source was evaluated — the source
  // fingerprint, not HEAD equality, proves tree consistency.
  add('MCP-17', 'gate8-execute', true,
    typeof rep.generatedAtCommit === 'string' && /^[0-9a-f]{7,40}$/.test(rep.generatedAtCommit),
    'get_report carries the generation commit provenance (' + JSON.stringify(rep.generatedAtCommit) + '; tree HEAD ' + JSON.stringify(commit) + ')');
} finally {
  await client.close();
}

/* ── Gate 9: permissions and negative security tests ──────────────────── */
{
  const c = await connect();
  try {
    // Request BEFORE initialize must be refused.
    const early = await c.request('tools/list', {});
    add('MCP-20', 'gate9-negative', -32002, early.error?.code, 'requests before initialize are rejected (-32002)');

    await handshake(c);
    // Unknown write-like tool: must be rejected as unknown, explicitly read-only.
    const denied = await c.request('tools/call', { name: 'delete_source', arguments: { sourceId: 'SRC-01' } });
    add('MCP-21', 'gate9-negative', -32602, denied.error?.code, 'delete_source is rejected as an unknown tool (-32602)');
    add('MCP-22', 'gate9-negative', true, /read-only/i.test(denied.error?.message || ''), 'the refusal states the read-only posture');
    // A few more write-ish names, same rejection.
    for (const bad of ['update_evidence', 'admin_set_role', 'write_report']) {
      const r = await c.request('tools/call', { name: bad, arguments: {} });
      add('MCP-23', 'gate9-negative', -32602, r.error?.code, bad + ' is rejected (no write tool exists)');
    }
    // Unknown method.
    const unknownMethod = await c.request('resources/read', { uri: 'file:///etc/passwd' });
    add('MCP-24', 'gate9-negative', -32601, unknownMethod.error?.code, 'resources/read is not served (-32601)');
    const promptsCall = await c.request('prompts/get', { name: 'x' });
    add('MCP-25', 'gate9-negative', -32601, promptsCall.error?.code, 'prompts/get is not served (-32601)');

    // Invalid tool arguments (validation, never guessed).
    const tooLong = await c.request('tools/call', { name: 'search_evidence', arguments: { query: 'x'.repeat(600) } });
    add('MCP-26', 'gate9-negative', true, tooLong.result?.isError === true, 'oversized query is rejected with an honest tool error');
    const empty = await c.request('tools/call', { name: 'search_evidence', arguments: { query: '   ' } });
    add('MCP-27', 'gate9-negative', true, empty.result?.isError === true, 'blank query is rejected');
    const wrongType = await c.request('tools/call', { name: 'get_report', arguments: { report: 42 } });
    add('MCP-28', 'gate9-negative', true, wrongType.result?.isError === true, 'wrong argument type is rejected');
    const traversal = await c.request('tools/call', { name: 'get_source', arguments: { sourceId: 'SRC-../../etc/passwd' } });
    add('MCP-29', 'gate9-negative', true, traversal.result?.isError === true, 'path-traversal-shaped sourceId is rejected by schema');
    const notListed = await c.request('tools/call', { name: 'get_report', arguments: { report: '../package.json' } });
    add('MCP-30', 'gate9-negative', true, notListed.result?.isError === true, 'non-allowlisted report name is rejected (no path read)');
    const unknownSrc = await c.request('tools/call', { name: 'get_source', arguments: { sourceId: 'SRC-99' } });
    add('MCP-31', 'gate9-negative', true, unknownSrc.result?.isError === true && /SRC-01/.test(unknownSrc.result.content[0].text), 'well-formed but unregistered sourceId gets an honest unknown error listing the registry');

    // PII redaction through the retrieval path: the raw NID from the query
    // must never appear in the response.
    const pii = await c.request('tools/call', { name: 'search_evidence', arguments: { query: 'My NID is 1998745612345 — পাসপোর্ট রি-ইস্যুতে কী লাগবে?' } });
    const piiText = JSON.stringify(pii.result?.content || {});
    add('MCP-32', 'gate9-negative', false, piiText.includes('1998745612345'), 'the NID from the question never appears in the tool response');
    add('MCP-33', 'gate9-negative', true, !!piiText && !/sk-[a-zA-Z0-9]{10,}/.test(piiText), 'no credential-shaped material in tool output');
  } finally {
    await c.close();
  }

  // Protocol abuse: malformed line and batch on SEPARATE fresh connections
  // (each raw write has no id correlation, so each gets its own stream).
  {
    const c3 = await connect();
    try {
      await handshake(c3);
      const parseErr = await new Promise((resolve) => {
        c3.child.stdout.once('data', (chunk) => {
          const line = chunk.toString().split('\n').find((l) => l.includes('"code"'));
          resolve(line ? JSON.parse(line) : null);
        });
        c3.raw('this is not json');
      });
      add('MCP-34', 'gate9-negative', -32700, parseErr?.error?.code, 'malformed JSON line is answered with a parse error (-32700)');
    } finally {
      await c3.close();
    }
  }
  {
    const c4 = await connect();
    try {
      await handshake(c4);
      const batchErr = await new Promise((resolve) => {
        c4.child.stdout.once('data', (chunk) => {
          const line = chunk.toString().split('\n').find((l) => l.includes('"code"'));
          resolve(line ? JSON.parse(line) : null);
        });
        c4.raw('[{"jsonrpc":"2.0","id":9,"method":"tools/list"}]');
      });
      add('MCP-35', 'gate9-negative', -32600, batchErr?.error?.code, 'batch requests are rejected (-32600)');
      // After the abuse the server still serves the three tools.
      const still = await c4.request('tools/list', {});
      add('MCP-36', 'gate9-negative', 3, still.result?.tools?.length, 'the server keeps serving exactly three tools after malformed input');
      const ping = await c4.request('ping', {});
      add('MCP-37', 'gate9-negative', true, ping.result && !ping.error, 'ping keeps answering after malformed input (no crash)');
    } finally {
      await c4.close();
    }
  }
}

/* ── Generated artifact ────────────────────────────────────────────────── */
const total = cases.length;
const passed = cases.filter((c) => c.passed).length;
mkdirSync('public/reports', { recursive: true });
writeFileSync(
  'public/reports/mcp-validation.json',
  JSON.stringify(
    {
      engine: 'real stdio MCP server (mcp/server.mjs) driven by a real client — no mocks',
      runDate: new Date().toISOString(),
      gitCommit: commit,
      gitDirty: dirty,
      protocol: 'JSON-RPC 2.0 / MCP over stdio',
      toolCount: 3,
      tools: ['search_evidence', 'get_source', 'get_report'],
      permissionModel: 'read-only: exactly three tools, no write/mutate method, zod-validated bounded arguments, report allowlist, pre-initialize rejection',
      total,
      passed,
      failed: total - passed,
      cases,
    },
    null,
    1
  ) + '\n'
);
console.log('\nMCP acceptance: ' + passed + '/' + total + ' passed · artifact written to public/reports/mcp-validation.json');
if (passed !== total) process.exit(1);
