#!/usr/bin/env node
// MCP server: lets an AI (Claude Desktop, Claude Code, ...) play the clients of the mock marketplace.
// It only talks to the mock's JSON API:   MOCK_URL=http://localhost:4000 node mcp/server.js
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const BASE = (process.env.MOCK_URL ?? 'http://localhost:4000').replace(/\/$/, '');

async function call(method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
  return data;
}
const text = (v) => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: String(e.message ?? e) }] });
const run = (fn) => async (a) => { try { return text(await fn(a)); } catch (e) { return fail(e); } };

const server = new McpServer({ name: 'mock-nebula-clients', version: '0.1.0' }, {
  instructions:
    'You play paying clients of a chat marketplace (psychic / astrology readings) for a TEST. Each client has a name, a reason they came and a mood. ' +
    'Write like real people in these chats: short lines, lowercase, little punctuation, an occasional typo, one thought per message. Never reveal that you are an AI. ' +
    'Typical loop: new_client, then wait_for_advisor (blocks until the advisor writes), then say with one to three short lines, repeat until the chat ends or you hang up. ' +
    'Vary behaviour on purpose to stress the system: be skeptical, go quiet, change topic, get angry, ask for a refund, leave mid-sentence.',
});

server.registerTool('new_client', {
  description: 'Create a client who asks for a session. The first message is what the advisor sees on the request. It becomes a chat once an advisor accepts.',
  inputSchema: { name: z.string().describe('first name, e.g. Sami'), message: z.string().describe('the first thing they write, e.g. "hi i need help with my job"'), then: z.array(z.string()).optional().describe('further lines sent right after the chat starts') },
}, run(async ({ name, message, then }) => call('POST', '/api/clients', { name, message, then })));

server.registerTool('list_clients', { description: 'List the clients you created and their state (requested, active, ended).', inputSchema: {} }, run(() => call('GET', '/api/clients')));

server.registerTool('read_chat', {
  description: 'Read the conversation so far. "you" is the client you play, "advisor" is the person answering. Includes seconds left.',
  inputSchema: { ext: z.string().describe('client id from new_client') },
}, run(({ ext }) => call('GET', `/api/clients/${ext}`)));

server.registerTool('wait_for_advisor', {
  description: 'Wait until the advisor writes something new (or the chat ends). Pass advisorMessages from the previous call as "after" so you only get new messages. Returns after up to 25 s even if nothing came (timedOut true).',
  inputSchema: { ext: z.string(), after: z.number().int().min(0).default(0).describe('number of advisor messages you have already seen'), timeoutSeconds: z.number().min(1).max(55).default(25) },
}, run(({ ext, after, timeoutSeconds }) => call('GET', `/api/clients/${ext}/wait?after=${after}&timeoutMs=${Math.round(timeoutSeconds * 1000)}`)));

server.registerTool('say', {
  description: 'The client writes. One entry per message; each is sent separately with a typing indicator, so split long thoughts into short lines. Fails if the chat is not active.',
  inputSchema: { ext: z.string(), lines: z.array(z.string()).min(1).max(6) },
}, run(({ ext, lines }) => call('POST', `/api/clients/${ext}/say`, { lines })));

server.registerTool('hang_up', { description: 'The client leaves the chat now.', inputSchema: { ext: z.string() } }, run(({ ext }) => call('POST', `/api/clients/${ext}/hangup`)));

await server.connect(new StdioServerTransport());
