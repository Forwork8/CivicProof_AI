#!/usr/bin/env node
/**
 * Minimal MCP stdio client (JSON-RPC 2.0 over the child's stdin/stdout).
 * Shared by the demonstration (scripts/mcp-demo.mjs) and the acceptance
 * tests (tests/mcp.mjs) so both exercise the REAL server binary — no mocks.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SERVER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs');

export async function connect({ cwd = process.cwd() } = {}) {
  const child = spawn(process.execPath, [SERVER_PATH], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  const pending = new Map();
  const stderrChunks = [];
  let nextId = 1;
  child.stderr.setEncoding('utf8').on('data', (d) => stderrChunks.push(d));
  const rl = createInterface({ input: child.stdout, terminal: false });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve } = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    }
  });

  return {
    child,
    /** JSON-RPC request with id correlation and a timeout bound. */
    request(method, params, timeoutMs = 30000) {
      const id = nextId++;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          resolve({ id, timeout: true, error: { code: -1, message: 'client timeout waiting for ' + method } });
        }, timeoutMs);
        pending.set(id, {
          resolve: (msg) => {
            clearTimeout(timer);
            resolve(msg);
          },
        });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    },
    /** JSON-RPC notification (no id, no response expected). */
    notify(method, params) {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    },
    /** Raw line write (protocol-abuse tests send deliberately malformed input). */
    raw(line) {
      child.stdin.write(line + '\n');
    },
    stderr: () => stderrChunks.join(''),
    close() {
      return new Promise((resolve) => {
        rl.close();
        child.once('exit', () => resolve());
        try {
          child.stdin.end();
        } catch {}
        child.kill('SIGTERM');
        setTimeout(() => {
          try { child.kill('SIGKILL'); } catch {}
          resolve();
        }, 2000).unref?.();
      });
    },
  };
}

/** Full MCP handshake: initialize → notifications/initialized. */
export async function handshake(client, clientInfo = { name: 'civicproof-mcp-client', version: '1.0.0' }) {
  const init = await client.request('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: clientInfo,
  });
  client.notify('notifications/initialized');
  return init;
}
