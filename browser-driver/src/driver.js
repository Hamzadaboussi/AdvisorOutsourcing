import { WebSocketServer } from 'ws';
import { chromium } from 'playwright-core';

/**
 * Drives the marketplace page the way an advisor would: it reads what the page shows and clicks and
 * types in it. It speaks the platform's adapter protocol on /agent, so the backend does not know
 * (or care) that the other side is a real page and not a socket.
 *
 * Env: SITE_URL (page), PORT (adapter socket), HEADLESS (default false: a normal visible window),
 *      CHROME_PATH (use an installed Chrome), POLL_MS.
 */
const SITE_URL = process.env.SITE_URL ?? 'http://localhost:4000/nebula';
const PORT = Number(process.env.PORT ?? 4100);
const HEADLESS = process.env.HEADLESS === 'true';
const POLL_MS = Number(process.env.POLL_MS ?? 120);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SNAP = () => ({
  conn: document.querySelector('#conn')?.dataset.state ?? 'none',
  avail: document.querySelector('#avail')?.dataset.state ?? '',
  requests: [...document.querySelectorAll('.request')].map((r) => ({ ext: r.dataset.ext, name: r.querySelector('.name')?.textContent.trim(), hint: r.querySelector('.hint')?.textContent.trim() })),
  chats: [...document.querySelectorAll('.chat')].map((c) => ({
    ext: c.dataset.ext, state: c.dataset.state, endedBy: c.dataset.endedBy, endAt: Number(c.dataset.endAt) || 0,
    typing: c.querySelector('.typing')?.dataset.on === '1',
    msgs: [...c.querySelectorAll('.msg')].map((m) => ({ from: m.dataset.from, text: m.querySelector('.text')?.textContent ?? '', state: m.dataset.state })),
  })),
});

export class Driver {
  constructor({ siteUrl = SITE_URL, port = PORT, headless = HEADLESS, chromePath = process.env.CHROME_PATH, pollMs = POLL_MS } = {}) {
    Object.assign(this, { siteUrl, port, headless, chromePath, pollMs });
    this.adapters = new Set();
    this.outbox = [];          // events seen while the platform was not connected
    this.prev = null;
    this.snapAt = 0;
    this.offered = new Set();
    this.seenActive = new Set();
    this.endedSent = new Set();
    this.startedSent = new Set();
    this.hungUp = new Set();   // chats the platform ended itself
    this.msgSeen = new Map();  // ext -> how many client messages were already forwarded
    this.sendTry = new Map();  // cid -> { ext, text, before }
    this.done = new Set();     // cids confirmed
  }

  async start() {
    this.browser = await chromium.launch({ headless: this.headless, executablePath: this.chromePath || undefined, args: ['--no-sandbox'] });
    this.page = await (await this.browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
    await this.open();
    this.wss = new WebSocketServer({ port: this.port, path: '/agent' });
    this.wss.on('connection', (ws) => this.onAdapter(ws));
    this.loop();
    return this;
  }

  async stop() { this.stopped = true; this.wss?.close(); await this.browser?.close(); }

  async open() { try { await this.page.goto(this.siteUrl, { waitUntil: 'domcontentloaded', timeout: 8000 }); } catch { /* the site may be down: the loop keeps trying */ } }

  // ---------------------------------------------------------- platform side

  onAdapter(ws) {
    // while the page is not live there is nothing to offer the platform: say so right away
    if (!this.healthy()) { ws.close(1013, 'page not live'); return; }
    this.adapters.add(ws);
    ws.on('close', () => this.adapters.delete(ws));
    ws.on('message', (raw) => { let f; try { f = JSON.parse(raw); } catch { return; } void this.onFrame(f, ws); });
    // what the page shows right now, and everything that happened while nobody listened
    for (const r of this.prev?.requests ?? []) this.emitTo(ws, { t: 'offer', ext: r.ext, name: r.name, hint: r.hint });
    const held = this.outbox.splice(0);
    held.forEach((f, i) => setTimeout(() => this.emitTo(ws, f), 20 * i));
  }

  emitTo(ws, f) { if (ws.readyState === 1) ws.send(JSON.stringify(f)); }
  emit(f) {
    if (process.env.DEBUG_DRIVER) console.log('driver ->', JSON.stringify(f));
    const live = [...this.adapters].filter((w) => w.readyState === 1);
    if (!live.length) { this.outbox.push(f); return; }
    live.forEach((w) => this.emitTo(w, f));
  }

  healthy() { return this.prev && this.prev.conn === 'live' && Date.now() - this.snapAt < 2000; }

  async onFrame(f, ws) {
    if (process.env.DEBUG_DRIVER) console.log('driver <-', JSON.stringify(f));
    try {
      switch (f.t) {
        case 'ping': if (this.healthy()) this.emitTo(ws, { t: 'pong' }); break;
        case 'sync': this.answerSync(f.ext, ws); break;
        case 'sync': this.answerSync(f.ext, ws); break;
        case 'accept': if (await this.act('accept', f.ext)) this.seenActive.add(f.ext); break;
        case 'send': await this.sendMessage(f, ws); break;
        case 'typing': await this.typing(f.ext, f.on); break;
        case 'hangup': this.hungUp.add(f.ext); void this.hangUp(f.ext); break;
        case 'avail': this.wantAvail = f.state; await this.applyAvail(); break;
      }
    } catch (e) { console.error('frame failed', f.t, e.message); }
  }

  /** The platform's availability is set on the page the way an advisor would: by clicking the status buttons. */
  async applyAvail() {
    if (!this.wantAvail) return;
    const s = this.wantAvail;
    await this.page.evaluate((st) => { const a = document.querySelector('#avail'); if (!a || a.dataset.state === st) return; a.querySelector(`[data-s="${st}"]`)?.click(); }, s).catch(() => {});
  }

  /** What the page shows right now, so the platform can compare it with its own history. */
  answerSync(ext, ws) {
    if (!this.healthy()) return;
    if (ext) {
      const c = this.prev.chats.find((x) => x.ext === ext);
      if (!c) return;
      this.emitTo(ws, { t: 'thread', ext, state: c.state, msgs: c.msgs.filter((m) => m.from !== 'system').map((m) => ({ from: m.from, text: m.text })) });
    } else {
      this.emitTo(ws, { t: 'snapshot', requests: this.prev.requests, chats: this.prev.chats.map((c) => ({ ext: c.ext, state: c.state })) });
    }
  }

  /** One action = one synchronous step inside the page, so a new chat stealing the focus cannot misdirect it. */
  async act(kind, ext, text = '') {
    return this.page.evaluate(({ kind, ext, text }) => {
      const tab = document.querySelector(`.tab[data-ext="${ext}"]`);
      if (kind === 'accept') { const b = document.querySelector(`.request[data-ext="${ext}"] .accept`); if (!b) return false; b.click(); return true; }
      if (!tab) return false;
      tab.click();
      const ta = document.querySelector('#composer');
      if (kind === 'typing') { ta.value = text; ta.dispatchEvent(new Event('input', { bubbles: true })); return true; }
      if (kind === 'send') {
        const send = document.querySelector('.send');
        if (ta.disabled || send.disabled) return false;
        ta.value = text; ta.dispatchEvent(new Event('input', { bubbles: true })); send.click(); return true;
      }
      if (kind === 'hangup') {
        const end = document.querySelector('.end-chat'); if (end.disabled) return false;
        end.click(); document.querySelector('.confirm-end').click(); return true;
      }
      return false;
    }, { kind, ext, text });
  }

  /** Ending a chat needs the page to be online; keep trying until the page shows the chat as closed. */
  async hangUp(ext) {
    for (let i = 0; i < 60 && !this.stopped; i++) {
      if (this.prev?.chats.find((c) => c.ext === ext)?.state === 'ended') return;
      const did = await this.act('hangup', ext).catch(() => false);
      await sleep(did ? 700 : 400);
    }
  }

  async typing(ext, on) { await this.act('typing', ext, on ? ' ' : ''); }

  /** Delivery is confirmed by what the page shows, never by the click. */
  async sendMessage({ ext, text, cid }, ws) {
    if (this.done.has(cid)) return this.emitTo(ws, { t: 'sent', cid });
    const advisorCount = () => (this.prev?.chats.find((c) => c.ext === ext)?.msgs ?? []).filter((m) => m.from === 'advisor' && m.text === text && m.state === 'sent').length;
    let t = this.sendTry.get(cid);
    if (!t) { t = { before: advisorCount() }; this.sendTry.set(cid, t); }
    const confirmed = () => advisorCount() > t.before;
    // an earlier try may have gone through even though the answer was lost: the thread is the truth
    if (!confirmed()) {
      const chat = this.prev?.chats.find((c) => c.ext === ext);
      if (chat?.state === 'ended') { this.emitTo(ws, { t: 'rejected', cid, reason: 'chat is closed' }); return; }
      const failedBubble = (chat?.msgs ?? []).some((m) => m.from === 'advisor' && m.text === text && m.state === 'sending');
      if (!failedBubble) {
        const until0 = Date.now() + 2500;
        while (!(await this.act('send', ext, text)) && Date.now() < until0) await sleep(100); // waits for the page to be live again
      }
    }
    const until = Date.now() + 2500;
    while (Date.now() < until) { if (confirmed()) { this.done.add(cid); return this.emitTo(ws, { t: 'sent', cid }); } await sleep(60); }
    // no confirmation: stay silent, the platform times out and retries with the same id
  }

  // ------------------------------------------------------------- page side

  async loop() {
    while (!this.stopped) {
      try {
        if (this.page.url() === 'about:blank') await this.open();
        const snap = await this.page.evaluate(SNAP);
        this.snapAt = Date.now();
        this.diff(snap);
        this.prev = snap;
        if (this.wantAvail && snap.conn === 'live' && snap.avail !== this.wantAvail && Date.now() - (this.availAt ?? 0) > 1500) { this.availAt = Date.now(); void this.applyAvail(); }
        if (snap.conn === 'live') this.unhealthySince = 0;
        else if (!this.unhealthySince) this.unhealthySince = Date.now();
        else if (Date.now() - this.unhealthySince > 400) for (const w of this.adapters) w.close(1013, 'page not live');
      } catch { this.prev = null; await sleep(500); await this.open(); }
      await sleep(this.pollMs);
    }
  }

  diff(s) {
    const was = this.prev;
    for (const r of s.requests) if (!this.offered.has(r.ext)) { this.offered.add(r.ext); this.emit({ t: 'offer', ext: r.ext, name: r.name, hint: r.hint }); }
    for (const c of s.chats) {
      if (c.state === 'active') {
        this.seenActive.add(c.ext);
        if (!this.startedSent.has(c.ext)) { this.startedSent.add(c.ext); this.emit({ t: 'started', ext: c.ext }); }
      }
      const old = was?.chats.find((x) => x.ext === c.ext);
      const clientMsgs = c.msgs.filter((m) => m.from === 'client');
      const seen = this.msgSeen.get(c.ext) ?? (this.seenActive.has(c.ext) || c.state === 'active' ? 0 : clientMsgs.length);
      if (clientMsgs.length > seen) {
        clientMsgs.slice(seen).forEach((m, i) => this.emit({ t: 'msg', ext: c.ext, text: m.text, n: seen + i + 1, ts: new Date().toISOString() }));
      }
      this.msgSeen.set(c.ext, Math.max(seen, clientMsgs.length));
      if ((old?.typing ?? false) !== c.typing) this.emit({ t: 'typing', ext: c.ext, on: c.typing });
      // time bought by the client shows up as a note in the thread and a later deadline
      const sys = c.msgs.filter((m) => m.from === 'system' && /added \d+ more minutes/.test(m.text));
      const oldSys = old ? old.msgs.filter((m) => m.from === 'system' && /added \d+ more minutes/.test(m.text)).length : sys.length;
      for (const m of sys.slice(oldSys)) this.emit({ t: 'buy', ext: c.ext, ms: Number(/added (\d+)/.exec(m.text)[1]) * 60000 });
      if (c.state === 'ended' && this.seenActive.has(c.ext) && !this.endedSent.has(c.ext)) {
        this.endedSent.add(c.ext);
        this.emit({ t: 'closed', ext: c.ext, by: c.endedBy });
        if (!this.hungUp.has(c.ext) && c.endedBy !== 'advisor') this.emit({ t: 'end', ext: c.ext });
      }
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const d = await new Driver().start();
  console.log(`browser-driver: page ${d.siteUrl} -> adapter socket ws://localhost:${d.port}/agent (${d.headless ? 'headless' : 'visible window'})`);
  process.on('SIGTERM', () => d.stop().then(() => process.exit(0)));
}
