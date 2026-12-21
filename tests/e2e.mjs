// End-to-end: real backend jar + mock marketplace + an advisor client.
// Measures delays and checks what happens when the channel, the site or the backend itself fails.
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { WebSocket } from 'ws';

const here = dirname(fileURLToPath(import.meta.url));
const JAR = join(here, '..', 'backend', 'target', 'platform-backend-0.1.0-SNAPSHOT.jar');
const DB = '/tmp/e2e-platform-db';
for (const f of ['.mv.db', '.trace.db']) rmSync(DB + f, { force: true });

process.env.PORT = '4000';
process.env.SIM_SPEED = '4';
process.env.PACK_MS = '400000'; // the site's pack is longer than the platform's, so the platform's clock is what ends sessions here
const { mk, server: siteServer } = await import('../mock-nebula/src/server.js');
// VIA_PAGE=1: the backend does not talk to the site's socket but to a browser that reads and clicks the site's page
const VIA_PAGE = process.env.VIA_PAGE === '1';
let driver = null;
if (VIA_PAGE) {
  const { Driver } = await import('../browser-driver/src/driver.js');
  driver = await new Driver({ siteUrl: 'http://localhost:4000/nebula', port: 4100, headless: true, chromePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', pollMs: 60 }).start();
  console.log('mode: backend -> browser driver -> page -> mock site');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN; };
async function until(what, fn, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(10); } throw new Error('timed out: ' + what); }

// ------------------------------------------------------------ backend process
let backend;
function startBackend() {
  backend = spawn('java', ['-jar', JAR], {
    env: { ...process.env, DB_URL: `jdbc:h2:file:${DB};MODE=PostgreSQL;WRITE_DELAY=0`, MOCK_SITE_URL: VIA_PAGE ? 'ws://localhost:4100/agent' : 'ws://localhost:4000/agent',
           ADVISOR_PACK_MS: '25000', ADVISOR_OFFER_MS: '30000', ADVISOR_CHANNEL_LOST_MS: '6000', ADVISOR_PRESENCE_GRACE_MS: '3000', ADVISOR_RECONCILE_MS: '2500', ADVISOR_RECONCILE_SETTLE_MS: '1200', SERVER_PORT: '8080', JAVA_TOOL_OPTIONS: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  backend.stdout.on('data', (d) => { log += d; });
  backend.stderr.on('data', (d) => { log += d; });
  backend.log = () => log;
}
async function waitBackend() {
  await until('backend health', () => fetch('http://localhost:8080/actuator/health').then((r) => r.ok).catch(() => false) || null, 60000).catch(() => null);
  for (let i = 0; i < 120; i++) { try { const r = await fetch('http://localhost:8080/actuator/health'); if (r.ok) return; } catch {} await sleep(500); }
  throw new Error('backend did not start\n' + backend.log().slice(-2000));
}

// ------------------------------------------------------------- advisor client
class Advisor {
  constructor(token) { this.token = token; this.frames = []; this.last = 0; this.acks = new Map(); this.n = 0; }
  async connect(since = -1) {
    this.ws = new WebSocket(`ws://localhost:8080/ws?token=${this.token}&since=${since}`);
    this.ws.on('message', (m) => { const f = JSON.parse(m); if (f.ack) this.acks.set(f.ack, { f, t: performance.now() }); else { f.rt = performance.now(); if (f.seq) { if (f.seq <= this.last) return; this.last = f.seq; } this.frames.push(f); if (f.type === 'request_offered') this.ws.send(JSON.stringify({ id: 'a' + ++this.n, cmd: 'ack', kind: 'offer', ref: f.sessionId })); if (f.type === 'message_in') this.ws.send(JSON.stringify({ id: 'a' + ++this.n, cmd: 'ack', kind: 'message', ref: f.messageId })); } });
    await new Promise((res, rej) => { this.ws.on('open', res); this.ws.on('error', rej); });
    await until('hello', () => this.frames.find((f) => f.type === 'hello') || null);
  }
  async cmd(c) { const id = 'c' + ++this.n; const t0 = performance.now(); this.ws.send(JSON.stringify({ id, ...c })); const a = await until('ack ' + id, () => this.acks.get(id)); return { ...a.f, ms: a.t - t0 }; }
  find(type, pred = () => true, from = 0) { return this.frames.slice(from).find((f) => f.type === type && pred(f)); }
  mark() { return this.frames.length; }
  close() { this.ws?.close(); }
}

// ----------------------------------------------------------------- scenarios
async function run() {
  startBackend();
  await waitBackend();
  await sleep(1500); // let the adapter connect
  const a = new Advisor('tok-amira');
  await a.connect();
  check('advisor can connect and go online', (await a.cmd({ cmd: 'set_presence', state: 'ONLINE' })).ok);
  await until('channel live', async () => (await (await fetch('http://localhost:8080/api/channels', { headers: { authorization: 'Bearer dev-admin-token' } })).json())['acc-1'] === 'LIVE' || null).catch(() => {});
  await until('channel live', () => a.find('channel_state', (f) => f.state === 'LIVE') || true);

  // 1. offer latency + claim latency
  const offerLat = [], claimLat = [], inLat = [], outLat = [];
  const sentAt = new Map(), siteGot = new Map();
  const origFrame = mk.onAgentFrame.bind(mk);
  mk.onAgentFrame = (f) => { if (f.t === 'send') siteGot.set(f.text, performance.now()); return origFrame(f); };
  const origTo = mk.toAgent.bind(mk);
  const clientSent = new Map();
  mk.toAgent = (fr) => { if (fr.t === 'msg') clientSent.set(fr.text + '|' + fr.ext, performance.now()); return origTo(fr); };

  // the same client is never in two sessions at once: close a leftover one of the same persona before the next scenario starts
  const spawnFresh = (id) => { for (const x of mk.sessions.values()) if ((x.state === 'requested' || x.state === 'active') && x.persona.id === id) mk.end(x, 'client', 'next scenario'); return mk.spawn(id); };
  let sid, ext;
  for (let i = 0; i < 4; i++) {
    const m = a.mark();
    const t0 = performance.now();
    ext = spawnFresh('sami');
    const off = await until('offer', () => a.find('request_offered', () => true, m));
    offerLat.push(off.rt - t0);
    sid = off.sessionId;
    const c = await a.cmd({ cmd: 'claim', sessionId: sid });
    claimLat.push(c.ms);
    if (!c.ok) check('claim ' + i, false, JSON.stringify(c));
    // client messages arrive
    await until('client msg', () => a.find('message_in', () => true, m));
    for (const f of a.frames.slice(m).filter((x) => x.type === 'message_in')) {
      const sent = clientSent.get(f.text + '|' + ext); if (sent) inLat.push(f.rt - sent);
    }
    // advisor sends
    for (const text of ['i hear you', 'tell me about it']) {
      const t1 = performance.now();
      const r = await a.cmd({ cmd: 'send_message', sessionId: sid, clientMsgId: `${i}-${text}`, text });
      await until('site got ' + text, () => siteGot.get(text) && siteGot.get(text) > t1 - 1);
      outLat.push(siteGot.get(text) - t1);
      if (!r.ok) check('send ' + text, false, JSON.stringify(r));
      siteGot.delete(text);
    }
    await a.cmd({ cmd: 'hang_up', sessionId: sid });
    await a.cmd({ cmd: 'save_note', sessionId: sid, text: 'done', mood: 'ok' });
  }
  check(`offer shown to advisor  p50 ${pct(offerLat, .5).toFixed(0)} ms  p95 ${pct(offerLat, .95).toFixed(0)} ms`, pct(offerLat, .95) < 500);
  check(`claim acknowledged      p50 ${pct(claimLat, .5).toFixed(0)} ms  p95 ${pct(claimLat, .95).toFixed(0)} ms`, pct(claimLat, .95) < 150);
  check(`client message to advisor p50 ${pct(inLat, .5).toFixed(0)} ms  p95 ${pct(inLat, .95).toFixed(0)} ms`, inLat.length > 0 && pct(inLat, .95) < 500, `${inLat.length} samples`);
  check(`advisor send to site    p50 ${pct(outLat, .5).toFixed(0)} ms  p95 ${pct(outLat, .95).toFixed(0)} ms`, pct(outLat, .95) < 400, `${outLat.length} samples`);

  // 1b. a client message that never reaches us on the wire is found by comparing with the page
  {
    const m = a.mark();
    ext = spawnFresh('sami');
    sid = (await until('offer', () => a.find('request_offered', () => true, m))).sessionId;
    await a.cmd({ cmd: 'claim', sessionId: sid });
    await until('opening lines', () => a.frames.slice(m).filter((f) => f.type === 'message_in').length >= 2, 20000);
    await sleep(1500); // let the scripted lines finish (they are typed at a human pace now)
    for (let i = 0; i < 300 && mk.sessions.get(ext)?.replying; i++) await sleep(100);
    mk.setChaos({ bufferWhileDown: false }); // anything said while we are cut off is simply lost
    mk.outage(1200);
    await sleep(200);
    const s = mk.sessions.get(ext);
    await mk.playLines(s, [['are you still there']], 0);
    const lostBefore = mk.stats.lost;
    const got = await until('recovered message', () => a.frames.slice(m).find((f) => f.type === 'message_in' && f.text === 'are you still there'), 25000).catch(() => null);
    check('a client message lost on the wire still reaches the advisor, once', !!got && a.frames.slice(m).filter((f) => f.type === 'message_in' && f.text === 'are you still there').length === 1,
      got ? `${got.recovered ? 'recovered by comparing with the page' : 'delivered through the driver after reconnect'} (lost on the wire: ${lostBefore > 0 ? 'yes' : 'not by the socket'})` : 'never arrived');
    mk.setChaos({ bufferWhileDown: true });
    await a.cmd({ cmd: 'hang_up', sessionId: sid });
    await a.cmd({ cmd: 'save_note', sessionId: sid, text: 'x', mood: 'ok' });
  }

  // 2. a dropped connection: messages are held and flushed in order
  {
    const m = a.mark();
    ext = spawnFresh('generic');
    const off = await until('offer', () => a.find('request_offered', () => true, m));
    sid = off.sessionId;
    await a.cmd({ cmd: 'claim', sessionId: sid });
    mk.setChaos({ bufferWhileDown: true });
    const t0 = performance.now();
    mk.outage(2500); // site refuses connections for 2.5 s, then comes back
    await until('channel not live', () => a.find('channel_state', (f) => f.state !== 'LIVE', m));
    const down = performance.now() - t0;
    const r1 = await a.cmd({ cmd: 'send_message', sessionId: sid, clientMsgId: 'o1', text: 'one' });
    const r2 = await a.cmd({ cmd: 'send_message', sessionId: sid, clientMsgId: 'o2', text: 'two' });
    check('sends during an outage are accepted and held', r1.ok && r2.ok && r1.data?.status === 'QUEUED' && r2.data?.status === 'QUEUED', `${r1.data?.status}/${r2.data?.status}`);
    const got = [];
    const prev = mk.onAgentFrame;
    mk.onAgentFrame = (f) => { if (f.t === 'send') got.push(f.text); return prev(f); };
    await until('recovered', () => a.find('channel_state', (f) => f.state === 'LIVE', m + 1) && got.length >= 2, 20000);
    const recovery = performance.now() - t0;
    check('held messages arrive in order after recovery', got[0] === 'one' && got[1] === 'two', got.join(','));
    check(`channel noticed the outage in ${down.toFixed(0)} ms and recovered in ${(recovery / 1000).toFixed(1)} s`, down < 3000 && recovery < 15000);
    mk.onAgentFrame = prev;
    await a.cmd({ cmd: 'hang_up', sessionId: sid });
    await a.cmd({ cmd: 'save_note', sessionId: sid, text: 'x', mood: 'ok' });
  }

  // 3. site goes silent (no pongs): the adapter must notice
  {
    const m = a.mark();
    mk.setChaos({ muted: true });
    const t0 = performance.now();
    const st = await until('silence noticed', () => a.find('channel_state', (f) => f.state !== 'LIVE', m), 30000);
    check(`silent site detected in ${((st.rt - t0) / 1000).toFixed(1)} s`, st.rt - t0 < 20000);
    mk.setChaos({ muted: false });
    await until('back live', () => a.find('channel_state', (f) => f.state === 'LIVE', m + 1), 30000);
    check('channel is live again after the site talks', true);
  }

  // 4. the site stays down longer than the grace period: the live session is closed with a clear reason
  {
    const m = a.mark();
    ext = spawnFresh('sami');
    sid = (await until('offer', () => a.find('request_offered', () => true, m))).sessionId;
    await a.cmd({ cmd: 'claim', sessionId: sid });
    mk.outage(9000);
    const over = await until('channel lost', () => a.find('session_over', (f) => f.sessionId === sid, m), 20000);
    check('a session is closed as CHANNEL_LOST when the site stays down', over.reason === 'CHANNEL_LOST', over.reason);
    await until('live again', () => a.find('channel_state', (f) => f.state === 'LIVE', m + 1), 30000);
    await a.cmd({ cmd: 'save_note', sessionId: sid, text: 'lost', mood: 'ok' });
  }

  // 5. backend restart mid-session: clocks come back from the database, the advisor replays what it missed
  {
    const m = a.mark();
    ext = spawnFresh('sami');
    sid = (await until('offer', () => a.find('request_offered', () => true, m))).sessionId;
    const c = await a.cmd({ cmd: 'claim', sessionId: sid });
    const endAt = Date.parse(c.data.endAt);
    const lastSeq = a.last;
    backend.kill('SIGKILL');
    a.close();
    await sleep(500);
    startBackend();
    mk.drop();
    await waitBackend();
    const t0 = performance.now();
    const b = new Advisor('tok-amira');
    await b.connect(lastSeq);
    check('advisor reconnects to a restarted backend', true, `${((performance.now() - t0)).toFixed(0)} ms`);
    await b.cmd({ cmd: 'set_presence', state: 'ONLINE' });
    const r = await b.cmd({ cmd: 'send_message', sessionId: sid, clientMsgId: 'after-restart', text: 'still here' });
    check('the session survived the restart and still accepts messages', r.ok, JSON.stringify(r.ok ? r.data : r));
    const over = await until('timer recovered', () => b.find('session_over', (f) => f.sessionId === sid), 70000);
    check(`the pack timer survived the restart (reason ${over.reason})`, over.reason === 'TIME', `deadline was ${new Date(endAt).toISOString()}`);
    await b.cmd({ cmd: 'save_note', sessionId: sid, text: 'x', mood: 'ok' });
    b.close();
  }
}

try { await run(); } catch (e) { check('scenario run', false, e.message); }

// ------------------------------------------------------------- final audit
async function audit() {
  const H = { authorization: 'Bearer dev-admin-token' };
  const get = (u) => fetch('http://localhost:8080' + u, { headers: H }).then((r) => r.json());
  await fetch('http://localhost:8080/api/reconcile', { method: 'POST', headers: H }).catch(() => {});
  await sleep(9000); // two comparison rounds must pass before a difference counts
  const list = await get('/api/sessions?limit=200');
  const norm = (t) => t.trim().replace(/\s+/g, ' ');
  let compared = 0; const bad = [];
  for (const s of list) {
    const site = [...mk.sessions.values()].find((x) => x.ext === s.externalId);
    if (!site || s.state === 'OFFERED' || s.state === 'EXPIRED') continue;
    const d = await get('/api/sessions/' + s.id);
    const ours = (dir) => d.messages.filter((m) => m.direction === dir && (dir === 'in' || m.status === 'SENT')).map((m) => norm(m.text)).sort();
    const theirs = (from) => site.transcript.filter((m) => m.from === from).map((m) => norm(m.text)).sort();
    compared++;
    if (JSON.stringify(ours('in')) !== JSON.stringify(theirs('client'))) bad.push(`${s.id} client side: ours ${ours('in').length}, page ${theirs('client').length}`);
    const sentOnSite = theirs('advisor');
    for (const t of ours('out')) if (!sentOnSite.includes(t)) bad.push(`${s.id}: we say we sent "${t}" but the page has no such message`);
  }
  check(`stored history equals the page for every chat (${compared} compared)`, bad.length === 0, bad.join('; ') || 'identical');
  const a1 = await get('/api/assertions?limit=500');
  const sum = a1.summary; const failed = a1.items.filter((i) => i.status === 'FAILED');
  const pend = Object.values(sum).reduce((n, k) => n + (k.PENDING ?? 0), 0);
  const line = Object.entries(sum).map(([k, v]) => `${k} ${Object.entries(v).map(([s, n]) => s + ' ' + n).join(', ')}`).join(' | ');
  check('no action left waiting for proof', pend === 0, line);
  const unexpected = failed.filter((i) => ['OFFER_SEEN', 'MSG_SEEN', 'ACCEPT_APPLIED', 'SEND_CONFIRMED'].includes(i.kind));
  check('every notification, accept and send was proven', unexpected.length === 0, (await Promise.all(unexpected.map(async (i) => { const d = i.sessionId ? await get('/api/sessions/' + i.sessionId) : null; const m = d?.messages.find((x) => x.messageId === i.key); return `${i.kind} ${i.key} [${d?.session.externalId} ${d?.session.state}/${d?.session.overReason ?? '-'}] "${m?.text ?? ''}" (${m?.direction}) @${i.createdAt.slice(11, 19)}`; }))).join('; ') || `${failed.length} other failed (${failed.map((i) => i.kind).join(',') || 'none'})`);
  const issues = await get('/api/integrity?limit=200');
  check('integrity issues found and what happened to them', true, issues.map((i) => `${i.kind}${i.repaired ? ' (repaired)' : ''}`).join(', ') || 'none');
}
try { await audit(); } catch (e) { check('final audit', false, e.message); }
backend?.kill('SIGKILL');
await driver?.stop();
siteServer.close();
const failed = results.filter((r) => !r.ok);
writeFileSync(join(here, VIA_PAGE ? 'REPORT-via-page.md' : 'REPORT.md'), `# End-to-end report\n\nGenerated by \`npm run e2e\`.\n\n| Result | Check | Detail |\n|---|---|---|\n${results.map((r) => `| ${r.ok ? 'pass' : 'FAIL'} | ${r.name} | ${r.detail} |`).join('\n')}\n`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
