import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

process.env.PORT = '4210';
process.env.SIM_SPEED = '3';
process.env.PACK_MS = '600000';
const { mk, server } = await import('../../mock-nebula/src/server.js');
const { Driver } = await import('../src/driver.js');

let driver, ws, frames = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 8000, what = 'condition') => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(40); } throw new Error('timed out: ' + what); };
const send = (f) => ws.send(JSON.stringify(f));

before(async () => {
  driver = await new Driver({ siteUrl: 'http://localhost:4210/nebula', port: 4211, headless: true, chromePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', pollMs: 80 }).start();
  await waitFor(() => driver.healthy(), 10000, 'page live');
  await ensureAdapter();
});

/** Like the platform's adapter: if the driver closes the link because the page is not live, try again. */
async function ensureAdapter() {
  for (let i = 0; i < 80; i++) {
    if (ws?.readyState === 1) return;
    const w = new WebSocket('ws://localhost:4211/agent');
    w.on('message', (r) => frames.push(JSON.parse(r)));
    const ok = await new Promise((res) => { w.on('open', () => res(true)); w.on('close', () => res(false)); w.on('error', () => res(false)); });
    if (ok) { await sleep(350); if (w.readyState === 1) { ws = w; return; } }
    await sleep(250);
  }
  throw new Error('adapter could not connect');
}
after(async () => { ws.close(); await driver.stop(); server.close(); mk.sessions.forEach((s) => { clearTimeout(s.quiet); clearTimeout(s.packTimer); s.timers.forEach(clearTimeout); }); setTimeout(() => process.exit(0), 100); });

test('the page is read: a request shows up as an offer, accepting clicks the button', async () => {
  const ext = mk.spawn('sami');
  const offer = await waitFor(() => frames.find((f) => f.t === 'offer' && f.ext === ext), 8000, 'offer');
  assert.equal(offer.name, 'Sami');
  send({ t: 'accept', ext });
  await waitFor(() => mk.sessions.get(ext).state === 'active', 5000, 'chat active after the click');
  const msg = await waitFor(() => frames.find((f) => f.t === 'msg' && f.ext === ext), 8000, 'client message read from the page');
  assert.ok(msg.text.length > 0);
  globalThis.ext = ext;
});

test('typing in the page: confirmed by the thread, never twice for the same id', async () => {
  const ext = globalThis.ext;
  const said = () => mk.sessions.get(ext).transcript.filter((m) => m.from === 'advisor' && m.text === 'hello from the platform').length;
  send({ t: 'send', ext, text: 'hello from the platform', cid: 'm-1' });
  await waitFor(() => frames.find((f) => f.t === 'sent' && f.cid === 'm-1'), 6000, 'sent confirmation');
  assert.equal(said(), 1);
  send({ t: 'send', ext, text: 'hello from the platform', cid: 'm-1' }); // a retry
  await waitFor(() => frames.filter((f) => f.t === 'sent' && f.cid === 'm-1').length >= 2, 4000, 'second confirmation');
  assert.equal(said(), 1, 'the client must see it once');
});

test('health: pong while the page is live, silence while the site is down', async () => {
  frames.length = 0; send({ t: 'ping' });
  await waitFor(() => frames.find((f) => f.t === 'pong'), 3000, 'pong');
  mk.setChaos({ muted: true });
  await sleep(9500); // the page notices the unanswered pings itself
  assert.notEqual(ws.readyState, 1, 'a stalled page must not look healthy: the link to the platform is closed');
  mk.setChaos({ muted: false });
  await sleep(4000); // the page sees pongs again and goes back to live
  await ensureAdapter();
});

test('outage: the page reconnects by itself and the thread is rebuilt', async () => {
  const ext = globalThis.ext;
  mk.outage(2500);
  await waitFor(() => ws.readyState !== 1, 3000, 'the driver tells the platform at once that the page is not live');
  await ensureAdapter();
  await waitFor(() => { frames.length = 0; send({ t: 'ping' }); return new Promise((r) => setTimeout(() => r(frames.some((f) => f.t === 'pong')), 400)); }, 20000, 'pong after the outage');
  send({ t: 'send', ext, text: 'after the outage', cid: 'm-2' });
  await waitFor(() => frames.find((f) => f.t === 'sent' && f.cid === 'm-2'), 8000, 'send works again');
});

test('the platform ends the chat by clicking End; a client leaving is read from the page', async () => {
  const ext = globalThis.ext;
  send({ t: 'hangup', ext });
  await waitFor(() => mk.sessions.get(ext).state === 'ended', 5000, 'ended by the click');
  assert.equal(mk.sessions.get(ext).endedBy, 'advisor');
  assert.equal(frames.some((f) => f.t === 'end' && f.ext === ext), false, 'our own hang-up is not reported back as a client leaving');
  const e2 = mk.spawn('omar');
  await waitFor(() => frames.find((f) => f.t === 'offer' && f.ext === e2), 8000);
  send({ t: 'accept', ext: e2 });
  await waitFor(() => mk.sessions.get(e2).state === 'active', 5000);
  mk.kill(e2, false);
  await waitFor(() => frames.find((f) => f.t === 'end' && f.ext === e2), 5000, 'client end read from the page');
});
