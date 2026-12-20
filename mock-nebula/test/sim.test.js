import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import http from 'node:http';

process.env.PORT = '4411';
process.env.SIM_SPEED = '20';
process.env.PACK_MS = '120000';
const { mk, server } = await import('../src/server.js');

const frames = [];
let agent;
const open = () => new Promise((res) => {
  agent = new WebSocket('ws://localhost:4411/agent');
  agent.on('message', (m) => frames.push(JSON.parse(m)));
  agent.on('open', res);
});
const until = async (what, fn, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); }
  assert.fail('timed out: ' + what);
};

test('request, accept, client talks, advisor answers, client leaves', async () => {
  await open();
  const ext = mk.spawn('sami');
  await until('offer', () => frames.some((f) => f.t === 'offer' && f.ext === ext));
  agent.send(JSON.stringify({ t: 'accept', ext }));
  await until('opening lines', () => frames.filter((f) => f.t === 'msg' && f.ext === ext).length >= 2);
  agent.send(JSON.stringify({ t: 'send', ext, text: 'how did you meet your cousin' }));
  await until('cousin reply', () => frames.some((f) => f.t === 'msg' && /cousin/i.test(f.text)));
  await until('client ends', () => frames.some((f) => f.t === 'end' && f.ext === ext), 20000);
});

test('pings are answered unless the site goes silent', async () => {
  frames.length = 0;
  agent.send('{"t":"ping"}');
  await until('pong', () => frames.some((f) => f.t === 'pong'));
  frames.length = 0;
  mk.setChaos({ muted: true });
  agent.send('{"t":"ping"}');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(frames.filter((f) => f.t === 'pong').length, 0);
  mk.setChaos({ muted: false });
});

test('messages produced while the platform is away are delivered when it comes back', async () => {
  mk.setChaos({ bufferWhileDown: true });
  const ext = mk.spawn('layla');
  await until('offer seen', () => frames.some((f) => f.t === 'offer' && f.ext === ext));
  agent.send(JSON.stringify({ t: 'accept', ext }));
  await until('first line', () => frames.some((f) => f.t === 'msg' && f.ext === ext));
  mk.drop();
  await until('socket closed', () => agent.readyState !== 1);
  const before = frames.filter((f) => f.t === 'msg' && f.ext === ext).length;
  await new Promise((r) => setTimeout(r, 1500));
  frames.length = 0;
  await open();
  await until('held lines flushed', () => frames.filter((f) => f.t === 'msg' && f.ext === ext).length >= 1, 5000);
  assert.ok(before >= 1);
});

test('a site outage refuses connections until it is over', async () => {
  mk.outage(600);
  await new Promise((r) => setTimeout(r, 100));
  const closed = await new Promise((res) => {
    const w = new WebSocket('ws://localhost:4411/agent');
    w.on('close', () => res(true));
    w.on('open', () => setTimeout(() => res(w.readyState !== 1), 300));
  });
  assert.equal(closed, true);
  await new Promise((r) => setTimeout(r, 700));
  await open();
  assert.equal(agent.readyState, 1);
});

test.after(() => { agent?.close(); server.close(); setTimeout(() => process.exit(0), 100); });
