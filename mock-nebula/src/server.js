import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Marketplace } from './sim.js';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4000);
const mk = new Marketplace({
  speed: Number(process.env.SIM_SPEED ?? 1),
  packMs: Number(process.env.PACK_MS ?? 300_000),
  clientWpm: Number(process.env.CLIENT_WPM ?? 45),
});

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.end('ok'); return; }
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
      case 'spawn': mk.spawn(m.persona); break;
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
