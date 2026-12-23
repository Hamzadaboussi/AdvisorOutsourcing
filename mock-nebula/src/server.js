import { brainFromEnv } from './brain.js';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { randomPersona } from './personas.js';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Marketplace } from './sim.js';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4000);
const mk = new Marketplace({
  speed: Number(process.env.SIM_SPEED ?? 1),
  packMs: Number(process.env.PACK_MS ?? 600_000),
  clientWpm: Number(process.env.CLIENT_WPM ?? 28),
});

const brain = brainFromEnv();
if (brain) { mk.setBrain(brain); console.log(`clients are played by an AI (BRAIN=${process.env.BRAIN})`); }
if (process.env.AUTO_SPAWN === '1') mk.setAuto(true, Number(process.env.AUTO_EVERY_MS ?? 60_000));

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

// ---- JSON API for a director (an AI through MCP, or any script) ----
const json = (res, code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });
async function directorApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // api clients [ext] [action]
  if (parts[1] !== 'clients') return false;
  try {
    if (parts.length === 2 && req.method === 'GET') {
      json(res, 200, [...mk.sessions.values()].filter((s) => s.manual).map((s) => ({ ext: s.ext, name: s.name, state: s.state, endedBy: s.endedBy })));
      return true;
    }
    if (parts.length === 2 && req.method === 'POST') {
      const b = await readBody(req);
      json(res, 200, { ext: mk.spawnManual({ name: b.name, hint: b.message ?? b.hint, opening: b.then ?? [] }) });
      return true;
    }
    if (parts.length === 3 && parts[2] === 'suggest' && req.method === 'GET') {
      const p = randomPersona(mk.busyNames());
      json(res, p ? 200 : 409, p ? { name: p.name, mood: p.temper, reason: p.hint, firstMessage: p.opening[0].join(' ') } : { error: 'every name is in a session right now' });
      return true;
    }
    const ext = parts[2];
    if (parts.length === 3 && req.method === 'GET') {
      const v = mk.view(ext);
      json(res, v ? 200 : 404, v ?? { error: 'unknown client' });
      return true;
    }
    if (parts[3] === 'say' && req.method === 'POST') {
      const b = await readBody(req);
      const lines = (Array.isArray(b.lines) ? b.lines : [b.text]).map((x) => String(x ?? '').trim()).filter(Boolean);
      if (!lines.length) { json(res, 400, { error: 'nothing to say' }); return true; }
      await mk.clientSay(ext, lines);
      json(res, 200, mk.view(ext));
      return true;
    }
    if (parts[3] === 'hangup' && req.method === 'POST') { mk.hangupAs(ext); json(res, 200, mk.view(ext)); return true; }
    if (parts[3] === 'wait' && req.method === 'GET') {
      // blocks until the advisor writes something new (or the chat ends, or the timeout), so the AI does not poll blindly
      const from = Number(url.searchParams.get('after') ?? 0);
      const until = Date.now() + Math.min(60000, Number(url.searchParams.get('timeoutMs') ?? 25000));
      for (;;) {
        const v = mk.view(ext);
        if (!v) { json(res, 404, { error: 'unknown client' }); return true; }
        const adv = v.transcript.filter((m) => m.from === 'advisor').length;
        if (adv > from || v.state === 'ended' || Date.now() > until) { json(res, 200, { ...v, advisorMessages: adv, timedOut: adv <= from && v.state !== 'ended' }); return true; }
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  } catch (e) { json(res, 409, { error: e.message }); return true; }
  return false;
}

// ---- remote MCP over HTTP: a claude.ai custom connector can use it with no PC involved ----
// The path carries a secret, because the mock is reachable from the internet in the hosted setup.
const MCP_SECRET = process.env.MCP_SECRET ?? '';
async function mcpHttp(req, res, url) {
  if (!MCP_SECRET || url.pathname !== `/mcp/${MCP_SECRET}`) return false;
  const [{ StreamableHTTPServerTransport }, { buildServer }] = await Promise.all([
    import('@modelcontextprotocol/sdk/server/streamableHttp.js'), import('../mcp/tools.js'),
  ]);
  const mcp = buildServer(`http://localhost:${PORT}`);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); // stateless: one request, one answer
  res.on('close', () => { transport.close(); mcp.close(); });
  await mcp.connect(transport);
  const body = req.method === 'POST' ? await readBody(req) : undefined;
  await transport.handleRequest(req, res, body);
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/mcp/') && await mcpHttp(req, res, url)) return;
  if (url.pathname === '/health') { res.end('ok'); return; }
  if (url.pathname.startsWith('/api/clients') && await directorApi(req, res, url)) return;
  if (url.pathname === '/api/state') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(mk.snapshot())); return; }
  const file = url.pathname === '/' ? '/index.html' : url.pathname === '/nebula' ? '/nebula.html' : url.pathname;
  try {
    const body = await readFile(join(here, '..', 'public', file.replace(/\.\./g, '')));
    res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
    res.end(body);
  } catch { res.statusCode = 404; res.end('not found'); }
});

const agent = new WebSocketServer({ noServer: true });
const site = new WebSocketServer({ noServer: true });
const ui = new WebSocketServer({ noServer: true });
agent.on('connection', (ws) => mk.attach(ws));
site.on('connection', (ws) => mk.attachSite(ws));
ui.on('connection', (ws) => {
  const push = () => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'state', state: mk.snapshot() }));
  mk.on('changed', push);
  ws.on('close', () => mk.off('changed', push));
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    switch (m.cmd) {
      case 'spawn': try { mk.spawn(m.persona); } catch { /* reader not online */ } break;
      case 'auto': mk.setAuto(m.on, m.everyMs); break;
      case 'drop': mk.drop(); break;
      case 'outage': mk.outage(m.ms ?? 15000); break;
      case 'chaos': mk.setChaos(m.patch ?? {}); break;
      case 'kill': mk.kill(m.ext, !!m.silent); break;
      case 'extend': mk.extend(m.ext, m.ms ?? 120000); break;
    }
  });
  push();
});

server.on('upgrade', (req, socket, head) => {
  const path = new URL(req.url, 'http://x').pathname;
  const target = path === '/agent' ? agent : path === '/site' ? site : path === '/ui' ? ui : null;
  if (!target) { socket.destroy(); return; }
  target.handleUpgrade(req, socket, head, (ws) => target.emit('connection', ws, req));
});

server.listen(PORT, () => console.log(`mock-nebula on http://localhost:${PORT}  (speed x${mk.speed}, pack ${mk.packMs} ms)`));
export { mk, server };
