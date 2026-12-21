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
  await until('cousin reply', () => frames.some((f) => f.t === 'msg' && /cousin|same place/i.test(f.text)));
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

test('a directed client says only what the director says, over the HTTP API', async () => {
  frames.length = 0;
  const api = (m, p, b) => fetch('http://localhost:4411' + p, { method: m, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }).then(async (r) => ({ code: r.status, body: await r.json() }));
  const { body: { ext } } = await api('POST', '/api/clients', { name: 'Noor', message: 'hi i need a reading' });
  await until('offer', () => frames.some((f) => f.t === 'offer' && f.ext === ext));
  agent.send(JSON.stringify({ t: 'accept', ext }));
  await until('started', () => frames.some((f) => f.t === 'started' && f.ext === ext));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(frames.filter((f) => f.t === 'msg' && f.ext === ext).length, 0, 'a directed client stays silent on its own');
  const said = await api('POST', `/api/clients/${ext}/say`, { lines: ['are you there', 'i doubt this works'] });
  assert.equal(said.code, 200);
  await until('both lines', () => frames.filter((f) => f.t === 'msg' && f.ext === ext).length === 2);
  const wait = api('GET', `/api/clients/${ext}/wait?after=0&timeoutMs=5000`);
  agent.send(JSON.stringify({ t: 'send', ext, text: 'i am here' }));
  const got = await wait;
  assert.equal(got.body.advisorMessages, 1);
  assert.deepEqual(got.body.transcript.map((m) => m.from), ['you', 'you', 'advisor']);
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(frames.filter((f) => f.t === 'msg' && f.ext === ext).length, 2, 'it never answers by itself');
  await api('POST', `/api/clients/${ext}/hangup`);
  assert.equal((await api('GET', `/api/clients/${ext}`)).body.state, 'ended');
  assert.equal((await api('POST', `/api/clients/${ext}/say`, { lines: ['x'] })).code, 409);
});

test('with a brain set, spawned clients are played by it, nudge-free answers, and a failing brain falls back to the script', async () => {
  frames.length = 0;
  const prompts = [];
  mk.setBrain(async (prompt) => { prompts.push(prompt); return 'sure: {"lines":["ok but why","that sounds expensive"],"leave":false}'; });
  const ext = mk.spawn('layla');
  await until('offer', () => frames.some((f) => f.t === 'offer' && f.ext === ext));
  agent.send(JSON.stringify({ t: 'accept', ext }));
  await until('started', () => frames.some((f) => f.t === 'started' && f.ext === ext));
  await until('the brain opens', () => frames.filter((f) => f.t === 'msg' && f.ext === ext).length === 2);
  assert.deepEqual(frames.filter((f) => f.t === 'msg' && f.ext === ext).map((f) => f.text), ['ok but why', 'that sounds expensive']);
  assert.match(prompts[0], /Layla/);
  agent.send(JSON.stringify({ t: 'send', ext, text: 'i can see a change coming' }));
  await until('the brain answers', () => frames.filter((f) => f.t === 'msg' && f.ext === ext).length === 4);
  assert.match(prompts[1], /i can see a change coming/);
  // a brain that breaks: the script answers instead
  mk.setBrain(async () => { throw new Error('boom'); });
  agent.send(JSON.stringify({ t: 'send', ext, text: 'trust me' }));
  await until('script answers', () => frames.filter((f) => f.t === 'msg' && f.ext === ext).length >= 5);
  assert.equal(mk.stats.brainFailed, 1);
  // a brain that says leave
  mk.setBrain(async () => '{"lines":["bye"],"leave":true}');
  agent.send(JSON.stringify({ t: 'send', ext, text: 'wait' }));
  await until('client leaves', () => frames.some((f) => f.t === 'end' && f.ext === ext), 10000);
  mk.setBrain(null);
});

test('what the advisor writes shows on every open Nebula page, not only on the one that sent it', async () => {
  frames.length = 0;
  const site = [];
  const page = new WebSocket('ws://localhost:4411/site');
  page.on('message', (m) => site.push(JSON.parse(m)));
  await new Promise((r) => page.on('open', r));
  const ext = mk.spawn('mira');
  await until('offer', () => frames.some((f) => f.t === 'offer' && f.ext === ext));
  agent.send(JSON.stringify({ t: 'accept', ext }));
  await until('started', () => frames.some((f) => f.t === 'started' && f.ext === ext));
  agent.send(JSON.stringify({ t: 'send', ext, text: 'hello from the advisor', cid: 'c-echo-1' }));
  await until('echo on the other page', () => site.some((f) => f.t === 'advmsg' && f.ext === ext && f.text === 'hello from the advisor' && f.cid === 'c-echo-1'));
  page.close();
});

test('the same client is never in two sessions at once, and new clients get random moods', async () => {
  for (const x of mk.sessions.values()) if (x.state !== 'ended') mk.end(x, 'client', 'cleanup'); // a random client from an earlier test may hold the name
  const a = mk.spawn('sami');
  assert.ok(a, 'first Sami is created');
  assert.equal(mk.spawn('sami'), null, 'a second Sami while the first is waiting is refused');
  assert.throws(() => mk.spawnManual({ name: 'Sami', hint: 'hi' }), /already waiting or in a chat/);
  mk.kill(a, true);
  const names = new Set(); const moods = new Set();
  mk.setBrain(async () => '{"lines":["ok"],"leave":false}');
  for (let i = 0; i < 16; i++) {
    const ext = mk.spawn();
    assert.ok(ext, 'a free client is drawn');
    const s = mk.sessions.get(ext);
    assert.ok(!names.has(s.name), `${s.name} is not used twice at once`);
    names.add(s.name); moods.add(s.persona.id);
  }
  assert.ok(moods.size >= 3, `moods vary (${[...moods].join(', ')})`);
  mk.setBrain(null);
});

test('a client waits until the advisor has stopped typing and finished writing before it answers', async () => {
  for (const x of mk.sessions.values()) if (x.state !== 'ended') mk.end(x, 'client', 'cleanup'); // a random client from an earlier test may hold the name
  frames.length = 0;
  mk.cutRate = 0; // this client always waits
  mk.setBrain(async () => '{"lines":["ok i hear you"],"leave":false}');
  const ext = mk.spawn('omar');
  await until('offer', () => frames.some((f) => f.t === 'offer' && f.ext === ext));
  agent.send(JSON.stringify({ t: 'accept', ext }));
  await until('started', () => frames.some((f) => f.t === 'started' && f.ext === ext));
  await until('first answer', () => frames.some((f) => f.t === 'msg' && f.ext === ext), 15000);
  const before = frames.filter((f) => f.t === 'msg' && f.ext === ext).length;
  // the advisor keeps typing for a while: the client says nothing meanwhile
  agent.send(JSON.stringify({ t: 'typing', ext, on: true }));
  agent.send(JSON.stringify({ t: 'send', ext, text: 'first part' }));
  await new Promise((r) => setTimeout(r, 1800));
  assert.equal(frames.filter((f) => f.t === 'msg' && f.ext === ext).length, before, 'no reply while the advisor is typing');
  agent.send(JSON.stringify({ t: 'send', ext, text: 'second part' }));
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(frames.filter((f) => f.t === 'msg' && f.ext === ext).length, before, 'still waiting, the advisor is not done');
  agent.send(JSON.stringify({ t: 'typing', ext, on: false }));
  await until('answers after the advisor finished', () => frames.filter((f) => f.t === 'msg' && f.ext === ext).length > before, 20000);
  mk.setBrain(null); mk.cutRate = null;
  mk.end(mk.sessions.get(ext), 'client', 'test over');
});

test('an impatient client sometimes cuts in while the advisor is still typing', async () => {
  for (const x of mk.sessions.values()) if (x.state !== 'ended') mk.end(x, 'client', 'cleanup');
  frames.length = 0;
  mk.cutRate = 1; // this client always cuts in
  let sawCutIn = false;
  mk.setBrain(async (prompt) => { if (/still typing his answer/.test(prompt)) sawCutIn = true; return '{"lines":["wait one more thing","and another"],"leave":false}'; });
  const ext = mk.spawn('omar');
  await until('offer', () => frames.some((f) => f.t === 'offer' && f.ext === ext));
  agent.send(JSON.stringify({ t: 'accept', ext }));
  await until('started', () => frames.some((f) => f.t === 'started' && f.ext === ext));
  await until('first answer', () => frames.some((f) => f.t === 'msg' && f.ext === ext), 15000);
  await until('the first burst is over', () => { const x = mk.sessions.get(ext); return !x.replying && !x.thinking; }, 15000);
  clearTimeout(mk.sessions.get(ext).nudge); mk.sessions.get(ext).nudges = 9; // no silence nudges: only a cut-in can speak now
  const before = frames.filter((f) => f.t === 'msg' && f.ext === ext).length;
  agent.send(JSON.stringify({ t: 'typing', ext, on: true })); // the advisor starts typing and keeps going
  await until('the client cut in while the advisor was still typing', () => frames.filter((f) => f.t === 'msg' && f.ext === ext).length > before, 25000);
  assert.ok(mk.sessions.get(ext).advisorTyping, 'the advisor had not finished');
  assert.ok(sawCutIn, 'the brain was told it was cutting in');
  mk.setBrain(null); mk.cutRate = null;
  mk.end(mk.sessions.get(ext), 'client', 'test over');
});

test('the reader status set by the platform decides whether new requests can arrive, and every page shows it', async () => {
  const pages = [];
  const fake = { readyState: 1, isSite: true, send: (d) => pages.push(JSON.parse(d)) };
  mk.agents.add(fake);
  agent.send(JSON.stringify({ t: 'avail', state: 'PAUSED' }));
  await until('paused', () => mk.avail === 'PAUSED');
  assert.ok(pages.some((f) => f.t === 'avail' && f.state === 'PAUSED'), 'the page is told');
  assert.equal(mk.spawn(), null, 'no automatic request while paused');
  assert.throws(() => mk.spawnManual({ name: 'Nobody Home' }), /paused/);
  assert.equal(mk.snapshot().avail, 'PAUSED');
  agent.send(JSON.stringify({ t: 'avail', state: 'ONLINE' }));
  await until('online', () => mk.avail === 'ONLINE');
  const ext = mk.spawn();
  assert.ok(ext, 'requests flow again once online');
  mk.agents.delete(fake);
  mk.end(mk.sessions.get(ext), 'client', 'test over');
});
