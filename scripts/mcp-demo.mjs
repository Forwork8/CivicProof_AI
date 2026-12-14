#!/usr/bin/env node
/**
 * MCP demonstration client: initialize a real CivicProof MCP server over
 * stdio, list its tools, and execute ALL THREE read-only tools with live
 * queries. Every output below comes from the real server process — nothing
 * is mocked or fabricated.
 *
 * Run with: npm run mcp:demo
 */
import { connect, handshake } from '../mcp/client.mjs';
import { readFileSync } from 'node:fs';

const say = (title) => console.log('\n' + '─'.repeat(72) + '\n' + title + '\n' + '─'.repeat(72));

const client = await connect();
try {
  say('1) initialize handshake');
  const init = await handshake(client, { name: 'civicproof-demo', version: '1.0.0' });
  console.log(JSON.stringify(init.result, null, 1));

  say('2) tools/list — exactly three read-only tools');
  const list = await client.request('tools/list', {});
  const tools = list.result.tools;
  console.log('tool count:', tools.length);
  for (const t of tools) console.log(' •', t.name, '—', t.description.slice(0, 90) + '…');

  say('3) tools/call → search_evidence (Bengali, live hybrid retrieval)');
  const search = await client.request('tools/call', {
    name: 'search_evidence',
    arguments: { query: 'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', limit: 3 },
  });
  const searchData = JSON.parse(search.result.content[0].text);
  console.log('retrieved:', searchData.retrieved, 'passages · top source:', JSON.stringify(searchData.topSource));
  for (const r of searchData.results.slice(0, 3)) console.log(' •', r.evidenceId, r.sourceId, (r.ruleIds || []).join(','), '—', (r.passage || '').slice(0, 70) + '…');

  say('4) tools/call → get_source (provenance record)');
  const source = await client.request('tools/call', { name: 'get_source', arguments: { sourceId: 'SRC-01' } });
  const srcData = JSON.parse(source.result.content[0].text);
  console.log(JSON.stringify({ id: srcData.id, title: srcData.title, authority: srcData.authority, accessStatus: srcData.accessStatus }, null, 1));

  say('5) tools/call → get_report (generated evaluation artifact)');
  const report = await client.request('tools/call', { name: 'get_report', arguments: { report: 'evaluation' } });
  const rep = JSON.parse(report.result.content[0].text);
  const onDisk = JSON.parse(readFileSync('public/reports/evaluation.json', 'utf8'));
  console.log(JSON.stringify({ total: rep.total, passed: rep.passed, failed: rep.failed, generatedAtCommit: rep.generatedAtCommit }, null, 1));
  console.log('matches the artifact on disk:', rep.total === onDisk.total && rep.passed === onDisk.passed);

  say('6) negative check — no write tool exists');
  const denied = await client.request('tools/call', { name: 'delete_source', arguments: { sourceId: 'SRC-01' } });
  console.log('delete_source →', JSON.stringify(denied.error));

  say('MCP demonstration complete: 3/3 tools executed against the real server.');
} finally {
  await client.close();
}
