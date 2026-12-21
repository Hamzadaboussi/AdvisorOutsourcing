import { EventEmitter } from 'node:events';
import { PERSONAS, ORDER, randomPersona } from './personas.js';
import { briefOf, buildPrompt, parseAnswer } from './brain.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The marketplace as an advisor's browser would see it: requests arrive, a chat opens when the
 * request is accepted, clients type and leave. The platform's adapter attaches over /agent.
 * Everything that can go wrong on a real site can be switched on from `chaos`.
 */
export class Marketplace extends EventEmitter {
  constructor({ speed = 1, packMs = 300_000, clientWpm = 28 } = {}) {
    super();
    this.speed = speed;
    this.packMs = packMs;
    this.clientWpm = clientWpm;
    this.avail = 'ONLINE';
    this.cutRate = null; // tests pin it: 0 always waits for the advisor, 1 always cuts in
    this.seq = 0;
    this.sessions = new Map();
    this.agents = new Set();
    this.outbox = [];
    this.seenCids = new Set();
    this.chaos = { latencyMs: 0, muted: false, outageUntil: 0, bufferWhileDown: true, autoSpawn: false, autoEveryMs: 20_000 };
    this.stats = { offers: 0, toAgent: 0, fromAgent: 0, drops: 0, buffered: 0, lost: 0 };
    this.autoTimer = null;
  }

  /** brain: async (prompt) => text. When set, every spawned client is played by it instead of the script. */
  setBrain(fn) { this.brain = fn; }

  t(ms) { return ms / this.speed; }
  now() { return Date.now(); }

  // ------------------------------------------------------------- clients

  /** A client played by someone else (an AI through the API/MCP): no scripted replies, it only says what it is told. */
  spawnManual({ name = 'Guest', hint = 'hi', opening = [] } = {}) {
    const persona = {
      id: 'manual', name, temper: 'directed', hint,
      opening: [[hint], ...opening.map((x) => [x])], replies: [], fallback: [], goodbye: [], maxTurns: 9999, buyChance: 0,
    };
    return this.spawn(null, persona, true);
  }

  /** The directed client types these lines (with typing indicators), one message each. */
  async clientSay(ext, lines) {
    const s = this.sessions.get(ext);
    if (!s) throw new Error('unknown client');
    if (s.state !== 'active') throw new Error(`chat is ${s.state}, the client cannot write`);
    while (s.replying) await sleep(100);
    await this.playLines(s, lines.map((x) => [x]), 0);
  }

  hangupAs(ext) {
    const s = this.sessions.get(ext);
    if (!s) throw new Error('unknown client');
    this.end(s, 'client', 'client left');
  }

  /** What an AI needs to play the client: who they are and the conversation so far. */
  view(ext) {
    const s = this.sessions.get(ext);
    if (!s) return null;
    return {
      ext, name: s.name, state: s.state, endedBy: s.endedBy, manual: !!s.manual,
      secondsLeft: s.endAt ? Math.max(0, Math.round((s.endAt - this.now()) / 1000)) : null,
      transcript: s.transcript.filter((m) => m.from !== 'system').map((m) => ({ from: m.from === 'advisor' ? 'advisor' : 'you', text: m.text })),
      advisorTyping: !!s.advisorTyping,
    };
  }

  /** Names of clients who are waiting or chatting right now: the same client never has two sessions at once. */
  busyNames() {
    return new Set([...this.sessions.values()].filter((x) => x.state === 'requested' || x.state === 'active').map((x) => x.name.trim().toLowerCase()));
  }

  /** A new client who is not in a session yet, with a mood drawn at random (never "first easy, second hard"). null when nobody is free. */
  freshPersona() {
    const busy = this.busyNames();
    if (this.brain) return randomPersona(busy);
    const free = ORDER.filter((id) => !busy.has(PERSONAS[id].name.toLowerCase()) && id !== 'generic');
    return free.length ? PERSONAS[pick(free)] : null;
  }

  /** The reader's availability on the marketplace: only Online receives new requests. The platform sets it; every page shows it. */
  setAvail(state) {
    if (!['ONLINE', 'BUSY', 'PAUSED', 'OFFLINE'].includes(state) || state === this.avail) return;
    this.avail = state;
    this.rawSites({ t: 'avail', state });
    this.changed();
  }

  spawn(personaId, custom = null, manual = false) {
    if (this.avail !== 'ONLINE') {
      if (manual || custom) throw new Error(`the reader is ${this.avail.toLowerCase()} on the marketplace, so no request can arrive; the advisor must go online first`);
      return null;
    }
    const persona = custom ?? (personaId && PERSONAS[personaId]) ?? this.freshPersona();
    if (!persona) return null;
    if (this.busyNames().has(persona.name.trim().toLowerCase())) {
      if (manual || custom) throw new Error(`a client named ${persona.name} is already waiting or in a chat; use another name`);
      return null;
    }
    const ai = !!this.brain && !manual;
    if (ai) manual = true; // the script stays silent; the brain writes
    const ext = `c-${++this.seq}`;
    const s = {
      ext, persona, name: persona.name, state: 'requested', endedBy: null,
      transcript: [], turn: 0, requestedAt: this.now(), startedAt: null, endAt: null,
      bought: false, replying: false, clientTyping: false, advisorTyping: false,
      burst: [], quiet: null, timers: [], manual, ai, nudges: 0,
    };
    this.sessions.set(ext, s);
    this.stats.offers++;
    const hint = persona.opening[0].join(' ');
    this.toAgent({ t: 'offer', ext, name: s.name, hint });
    // a client who is not picked up for a while gives up
    s.timers.push(setTimeout(() => { if (s.state === 'requested') this.end(s, 'client', 'gave up waiting'); }, this.t(60_000)));
    this.changed();
    return ext;
  }

  setAuto(on, everyMs) {
    this.chaos.autoSpawn = !!on;
    if (everyMs) this.chaos.autoEveryMs = everyMs;
    clearInterval(this.autoTimer);
    if (on) {
      this.autoTimer = setInterval(() => {
        const open = [...this.sessions.values()].filter((s) => s.state === 'requested').length;
        if (open < 2) this.spawn();
      }, this.t(this.chaos.autoEveryMs));
    }
    this.changed();
  }

  // ---------------------------------------------------------- from agent

  onAgentFrame(f) {
    this.stats.fromAgent++;
    if (f.t === 'ping') return this.chaos.muted ? null : this.rawAgent({ t: 'pong' });
    if (f.t === 'sync') return this.answerSync(f.ext);
    if (f.t === 'avail') return this.setAvail(f.state);
    const s = this.sessions.get(f.ext);
    if (!s) return;
    if (f.t === 'accept' && s.state === 'requested') return this.begin(s);
    if (f.t === 'send') {
      if (s.state !== 'active') return f.cid && this.rawAgent({ t: 'rejected', cid: f.cid, reason: 'chat is closed' });
      // the same message id twice must not reach the client twice; it is still confirmed
      if (!f.cid || !this.seenCids.has(f.cid)) { if (f.cid) this.seenCids.add(f.cid); this.advisorSaid(s, f.text ?? ''); this.rawSites({ t: 'advmsg', ext: s.ext, text: f.text ?? '', cid: f.cid }); }
      return f.cid && this.rawAgent({ t: 'sent', cid: f.cid });
    }
    if (s.state !== 'active') return;
    if (f.t === 'typing') {
      const starts = !!f.on && !s.advisorTyping;
      s.advisorTyping = !!f.on; s.advAt = this.now();
      if (starts) this.maybeCutIn(s);
      return this.changed();
    }
    if (f.t === 'hangup') return this.end(s, 'advisor', 'advisor ended the chat');
  }

  /** What the marketplace shows right now, for a platform that wants to check its own books. */
  answerSync(ext) {
    if (this.chaos.muted) return;
    if (ext) {
      const s = this.sessions.get(ext);
      if (!s) return;
      return this.rawAgent({ t: 'thread', ext, state: s.state === 'active' ? 'active' : s.state === 'requested' ? 'requested' : 'ended',
        msgs: s.transcript.filter((m) => m.from !== 'system').map((m) => ({ from: m.from, text: m.text })) });
    }
    const all = [...this.sessions.values()];
    this.rawAgent({ t: 'snapshot',
      requests: all.filter((s) => s.state === 'requested').map((s) => ({ ext: s.ext, name: s.name, hint: s.persona.opening[0].join(' ') })),
      chats: all.filter((s) => s.state === 'active' || s.state === 'ended').slice(-20).map((s) => ({ ext: s.ext, state: s.state === 'active' ? 'active' : 'ended' })) });
  }

  begin(s) {
    s.state = 'active';
    s.startedAt = this.now();
    s.endAt = s.startedAt + this.t(this.packMs);
    this.system(s, 'Chat started');
    this.toAgent({ t: 'started', ext: s.ext, endAt: s.endAt });
    this.schedulePackEnd(s);
    // the client already asked the first question with the request: the rest follows
    if (s.ai) setTimeout(() => this.aiRespond(s, false), this.t(900)); // the brain writes the first lines itself
    else if (s.persona.opening.length > 1) this.playLines(s, s.persona.opening.slice(1).flat().map((x) => [x]), 400);
    this.changed();
  }

  schedulePackEnd(s) {
    clearTimeout(s.packTimer);
    s.packTimer = setTimeout(() => this.end(s, 'time', 'time is up'), Math.max(0, s.endAt - this.now()));
  }

  advisorSaid(s, text) {
    s.transcript.push({ from: 'advisor', text, ts: this.now() });
    s.burst.push(text);
    s.advAt = this.now(); s.advisorWrote = true; // the client waits until the advisor has really finished
    clearTimeout(s.quiet);
    if (s.ai) { s.nudges = 0; s.quiet = setTimeout(() => this.aiRespond(s, false), this.t(2500 + Math.min(text.length, 240) * 25)); } // a person reads before answering
    else if (!s.manual) s.quiet = setTimeout(() => this.clientRespond(s), this.t(1500));
    this.changed();
  }

  // ---------------------------------------------------------------- brain

  armNudge(s) {
    clearTimeout(s.nudge);
    if (!s.ai || s.nudges >= 2) return;
    s.nudge = setTimeout(() => this.aiRespond(s, true), this.t(35_000));
  }

  /** The advisor is typing, or wrote a moment ago: a person usually waits to hear the whole answer before replying. */
  advisorBusy(s) { return !!s.advisorTyping || (s.advAt != null && this.now() - s.advAt < this.t(3500)); }

  /**
   * Each time the advisor starts to type, the client decides: wait to hear the whole idea, or cut in.
   * An impatient mood cuts in more often. Cutting in means writing a short extra line a few seconds into the advisor's typing.
   */
  maybeCutIn(s) {
    if (s.state !== 'active' || (s.manual && !s.ai)) { s.cut = false; return; }
    s.cut = Math.random() < (this.cutRate ?? s.persona?.impatience ?? 0.2);
    if (!s.cut) return;
    clearTimeout(s.cutT);
    let tries = 0;
    const fire = () => {
      if (s.state !== 'active' || !this.advisorBusy(s)) return;
      if ((s.replying || s.thinking) && tries++ < 6) { s.cutT = setTimeout(fire, this.t(1000)); return; } // still busy with its own lines: wait a moment
      if (s.replying || s.thinking) return;
      s.cutting = true;
      if (s.ai) void this.aiRespond(s, false, true); else void this.clientRespond(s, true);
    };
    s.cutT = setTimeout(fire, this.t(rnd(3000, 7500)));
  }

  /** The brain decides what the client writes next; if it fails, the scripted persona answers instead. */
  async aiRespond(s, silent, cutIn = false) {
    if (s.state !== 'active') return;
    if (s.replying || s.thinking || (!silent && !cutIn && this.advisorBusy(s) && !s.cut)) { s.quiet = setTimeout(() => this.aiRespond(s, silent), this.t(700)); return; }
    s.thinking = true;
    const askedAt = this.now();
    try {
      if (silent) s.nudges++;
      const v = this.view(s.ext);
      let ans = null;
      try {
        ans = parseAnswer(await this.brain(buildPrompt({ brief: briefOf(s.persona), transcript: v.transcript, secondsLeft: v.secondsLeft, silent, cutIn })));
        if (!ans) throw new Error('unreadable answer');
        this.stats.brainOk = (this.stats.brainOk ?? 0) + 1;
      } catch (e) {
        this.stats.brainFailed = (this.stats.brainFailed ?? 0) + 1;
        console.log('brain failed, using the script:', e.message);
        const p = s.persona;
        const hit = p.replies.find((r) => r.match.test(s.burst.join(' ')));
        const lines = hit ? pick(hit.lines) : (p.fallback?.length ? p.fallback[s.turn++ % p.fallback.length] : ['hmm']);
        ans = { lines, leave: false };
      }
      if (s.state !== 'active') return;
      if (!silent && !cutIn && !s.cut && s.advAt != null && s.advAt > askedAt) { // the advisor wrote or started typing while the client was thinking: read it first
        s.quiet = setTimeout(() => this.aiRespond(s, false), this.t(700));
        return;
      }
      s.burst = [];
      if (ans.lines.length) await this.playLines(s, (cutIn ? ans.lines.slice(0, 1) : ans.lines).map((x) => [x]), cutIn ? 0 : 300);
      if (ans.leave) this.end(s, 'client', 'client left');
      else this.armNudge(s);
    } finally { s.thinking = false; }
  }

  // -------------------------------------------------------------- script

  async clientRespond(s, cutIn = false) {
    if (s.state !== 'active' || s.replying || (this.advisorBusy(s) && !cutIn && !s.cut)) { if (s.state === 'active') s.quiet = setTimeout(() => this.clientRespond(s), this.t(800)); return; }
    const said = s.burst.join(' ');
    s.burst = [];
    s.turn++;
    const p = s.persona;
    const left = s.endAt - this.now();

    if (!s.bought && left < this.t(45_000) && Math.random() < p.buyChance && s.turn >= 3) {
      await this.playLines(s, [['wait', 'i want to continue']], 0);
      s.bought = true;
      s.endAt += this.t(120_000);
      this.schedulePackEnd(s);
      this.toAgent({ t: 'buy', ext: s.ext, ms: 120_000, endAt: s.endAt });
      this.system(s, 'Client bought 2 more minutes');
      this.changed();
    }
    if (p.angryExit && s.turn >= p.maxTurns || s.turn >= p.maxTurns + (s.bought ? 3 : 0) || left < this.t(9_000)) {
      await this.playLines(s, pick(p.goodbye).map((x) => [x]), 300);
      return this.end(s, 'client', 'client left');
    }
    const hit = p.replies.find((r) => r.match.test(said));
    const lines = hit ? pick(hit.lines) : p.fallback[(s.turn - 1) % p.fallback.length];
    await this.playLines(s, lines.map((x) => [x]), 600);
  }

  /** Types and sends tiny messages one by one, with typing indicators between them. */
  async playLines(s, lines, firstDelayMs) {
    if (s.replying) return;
    s.replying = true;
    try {
      await sleep(this.t(firstDelayMs + rnd(1200, 3500))); // reading and thinking
      const began = this.now();
      for (const [text] of lines) {
        if (s.state !== 'active') break;
        if (s.ai || !s.manual) {
          if (!s.cut) for (let i = 0; i < 40 && this.advisorBusy(s) && s.state === 'active'; i++) await sleep(this.t(500)); // waits to hear the advisor
          if (!s.cut && s.advAt != null && s.advAt > began && s.advisorWrote) { s.advisorWrote = false; break; } // they answered: the next turn reads it
        }
        s.clientTyping = true;
        this.toAgent({ t: 'typing', ext: s.ext, on: true });
        this.changed();
        await sleep(this.t(Math.min(9000, Math.max(1500, (text.length / (this.clientWpm * 5 / 60)) * 1000 * rnd(0.85, 1.3)))));
        if (s.state !== 'active') break;
        s.clientTyping = false;
        this.toAgent({ t: 'typing', ext: s.ext, on: false });
        s.transcript.push({ from: 'client', text, ts: this.now() });
        const n = s.transcript.filter((m) => m.from === 'client').length; // place in the site's own thread
        this.toAgent({ t: 'msg', ext: s.ext, text, n, ts: new Date().toISOString() });
        this.changed();
        await sleep(this.t(rnd(900, 2800))); // a pause before the next line
      }
    } finally {
      s.clientTyping = false;
      s.replying = false;
      s.cutting = false;
    }
  }

  end(s, by, why) {
    if (s.state === 'ended') return;
    clearTimeout(s.nudge); clearTimeout(s.cutT);
    s.state = 'ended';
    s.endedBy = by;
    clearTimeout(s.quiet);
    clearTimeout(s.packTimer);
    s.timers.forEach(clearTimeout);
    this.system(s, why);
    if (by !== 'advisor') this.toAgent({ t: 'end', ext: s.ext });
    this.toAgent({ t: 'closed', ext: s.ext, by, why });
    this.changed();
  }

  system(s, text) { s.transcript.push({ from: 'system', text, ts: this.now() }); }

  // ------------------------------------------------------- agent socket

  attach(ws) {
    if (this.now() < this.chaos.outageUntil) { ws.close(1013, 'site unavailable'); return; }
    this.agents.add(ws);
    ws.on('close', () => { this.agents.delete(ws); this.changed(); });
    ws.on('message', (raw) => {
      let f; try { f = JSON.parse(raw); } catch { return; }
      const run = () => this.onAgentFrame(f);
      this.chaos.latencyMs > 0 && f.t !== 'ping' ? setTimeout(run, this.chaos.latencyMs) : run();
    });
    // a scraper that reconnects re-reads the page: open requests are visible again, held messages arrive
    for (const s of this.sessions.values()) if (s.state === 'requested') this.rawAgent({ t: 'offer', ext: s.ext, name: s.name, hint: s.persona.opening[0].join(' ') }, ws);
    const held = this.outbox.splice(0);
    held.forEach((fr, i) => setTimeout(() => this.rawAgent(fr, ws), 30 * i));
    this.changed();
  }

  /** The marketplace's own page connects here. It gets the full picture on every (re)connect, like a page reload. */
  attachSite(ws) {
    if (this.now() < this.chaos.outageUntil) { ws.close(1013, 'site unavailable'); return; }
    ws.isSite = true;
    this.agents.add(ws);
    ws.on('close', () => { this.agents.delete(ws); this.changed(); });
    ws.on('message', (raw) => {
      let f; try { f = JSON.parse(raw); } catch { return; }
      const run = () => this.onAgentFrame(f);
      this.chaos.latencyMs > 0 && f.t !== 'ping' ? setTimeout(run, this.chaos.latencyMs) : run();
    });
    this.outbox.length = 0; // the sync below already contains everything that happened meanwhile
    this.rawAgent({ t: 'sync', now: this.now(), avail: this.avail, sessions: [...this.sessions.values()].slice(-20).map((x) => ({
      ext: x.ext, name: x.name, hint: x.persona.opening[0].join(' '), state: x.state, endedBy: x.endedBy,
      endAt: x.endAt, clientTyping: x.clientTyping, transcript: x.transcript.slice(-120),
    })) }, ws);
    this.changed();
  }

  rawSites(frame) {
    const data = JSON.stringify(frame);
    for (const ws of this.agents) if (ws.isSite && ws.readyState === 1) ws.send(data);
  }

  rawAgent(frame, only) {
    const data = JSON.stringify(frame);
    for (const ws of only ? [only] : this.agents) if (ws.readyState === 1) ws.send(data);
  }

  toAgent(frame) {
    const deliver = () => {
      this.stats.toAgent++;
      if (this.agents.size > 0 && this.now() >= this.chaos.outageUntil) return this.rawAgent(frame);
      if (this.chaos.bufferWhileDown) { this.outbox.push(frame); this.stats.buffered++; } else this.stats.lost++;
    };
    this.chaos.latencyMs > 0 ? setTimeout(deliver, this.chaos.latencyMs) : deliver();
  }

  // --------------------------------------------------------------- chaos

  drop() { this.stats.drops++; for (const ws of [...this.agents]) ws.close(4000, 'chaos drop'); this.changed(); }
  outage(ms) { this.chaos.outageUntil = this.now() + ms; this.drop(); }
  setChaos(patch) { Object.assign(this.chaos, patch); this.changed(); }
  kill(ext, silent) {
    const s = this.sessions.get(ext);
    if (!s) return;
    if (silent) { s.state = 'ended'; s.endedBy = 'vanished'; this.system(s, 'client vanished (no event sent)'); this.changed(); }
    else this.end(s, 'client', 'client left');
  }
  extend(ext, ms) {
    const s = this.sessions.get(ext);
    if (!s || s.state !== 'active') return;
    s.endAt += this.t(ms); this.schedulePackEnd(s);
    this.toAgent({ t: 'buy', ext, ms, endAt: s.endAt }); this.system(s, `Client bought ${Math.round(ms / 60000)} more minutes`); this.changed();
  }

  // ------------------------------------------------------------ snapshot

  changed() {
    if (this._pending) return;
    this._pending = setTimeout(() => { this._pending = null; this.emit('changed'); }, 80);
  }

  snapshot() {
    return {
      now: this.now(), speed: this.speed, packMs: this.packMs, avail: this.avail,
      agentConnected: this.agents.size, outageMs: Math.max(0, this.chaos.outageUntil - this.now()),
      chaos: this.chaos, stats: { ...this.stats, outbox: this.outbox.length },
      personas: ORDER.map((id) => ({ id, name: PERSONAS[id].name, temper: PERSONAS[id].temper })),
      sessions: [...this.sessions.values()].slice(-30).reverse().map((s) => ({
        ext: s.ext, name: s.name, temper: s.persona.temper, state: s.state, endedBy: s.endedBy,
        turn: s.turn, clientTyping: s.clientTyping, advisorTyping: s.advisorTyping,
        endAt: s.endAt, startedAt: s.startedAt, requestedAt: s.requestedAt, bought: s.bought,
        transcript: s.transcript.slice(-80),
      })),
    };
  }
}
