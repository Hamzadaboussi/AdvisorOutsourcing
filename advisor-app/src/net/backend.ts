import type { Store } from '../state/store';

export interface Ack {
  ack: string;
  ok: boolean;
  data?: any;
  error?: string;
  message?: string;
  extra?: string;
}

interface Pending {
  resolve: (a: Ack) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** The one connection to the platform: snapshot first, then the live socket with replay on every reconnect. */
export class Backend {
  private ws: WebSocket | null = null;
  private n = 0;
  private attempts = 0;
  private pending = new Map<string, Pending>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private lastFrameAt = 0;
  private stopped = false;
  private outbox: { json: string; resolve: (a: Ack) => void; reject: (e: Error) => void }[] = [];

  constructor(private base: string, private token: string, private store: Store) {}

  async start(): Promise<void> {
    await this.loadSnapshot();
    this.connect();
  }

  stop() {
    this.stopped = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.ws?.close();
  }

  /** Tells the platform what the automatic accept or reply did, for the audit. Never throws, never waits. */
  audit(kind: string, sessionId: string | null, detail: string, level: 'INFO' | 'WARN' | 'ERROR' = 'INFO', ms?: number): void {
    void fetch(this.base + '/me/ai/audit', {
      method: 'POST', keepalive: true,
      headers: { authorization: 'Bearer ' + this.token, 'content-type': 'application/json' },
      body: JSON.stringify({ kind, sessionId, detail: detail.slice(0, 1500), level, ms }),
    }).catch(() => {});
  }

  /** Runs a prompt on Claude through the platform. Throws with the HTTP status when the AI is not available. */
  async aiComplete(prompt: string, fast = false, auto?: { sessionId: string }): Promise<string> {
    const r = await fetch(this.base + '/me/ai/complete', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + this.token, 'content-type': 'application/json' },
      body: JSON.stringify({ prompt, model: fast ? 'fast' : undefined, purpose: auto ? 'auto' : undefined, sessionId: auto?.sessionId }),
    });
    if (!r.ok) throw Object.assign(new Error('ai ' + r.status), { status: r.status });
    aiCountToday(1);
    return ((await r.json()) as { text: string }).text;
  }

  /** Like aiComplete, but calls onText with the answer so far while it is being written. Resolves with the whole text. */
  async aiStream(prompt: string, onText: (soFar: string) => void, fast = false, signal?: AbortSignal): Promise<string> {
    const r = await fetch(this.base + '/me/ai/stream', {
      method: 'POST', signal,
      headers: { authorization: 'Bearer ' + this.token, 'content-type': 'application/json' },
      body: JSON.stringify({ prompt, model: fast ? 'fast' : undefined }),
    });
    if (!r.ok || !r.body) throw Object.assign(new Error('ai ' + r.status), { status: r.status });
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '', text = '', failed = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const ev = buf.slice(0, i); buf = buf.slice(i + 2);
        if (ev.startsWith('event: error')) failed = Number(ev.split('data: ')[1]) || 502;
        else if (ev.startsWith('data: ') && !ev.startsWith('event:')) { try { text += JSON.parse(ev.slice(6)) as string; onText(text); } catch { /* ignore a broken piece */ } }
      }
    }
    if (failed && !text) throw Object.assign(new Error('ai ' + failed), { status: failed });
    aiCountToday(1);
    return text;
  }

  stats(): Promise<Stats> { return this.rest('/me/stats'); }
  history(): Promise<HistClient[]> { return this.rest('/me/history'); }

  prefs(): Promise<Prefs> { return this.rest('/me/prefs'); }
  async savePrefs(p: Prefs): Promise<void> {
    const r = await fetch(`${this.base}/me/prefs`, { method: 'PUT', headers: { authorization: 'Bearer ' + this.token, 'content-type': 'application/json' }, body: JSON.stringify(p) });
    if (!r.ok) throw new Error('save ' + r.status);
  }

  clientFile(name: string): Promise<ClientFile> { return this.rest(`/me/clients/${encodeURIComponent(name)}/file`); }
  async saveClientFile(name: string, f: ClientFile): Promise<void> {
    const r = await fetch(`${this.base}/me/clients/${encodeURIComponent(name)}/file`, { method: 'PUT', headers: { authorization: 'Bearer ' + this.token, 'content-type': 'application/json' }, body: JSON.stringify(f) });
    if (!r.ok) throw new Error('save ' + r.status);
  }

  private async http(method: string, path: string, body?: unknown): Promise<Response> {
    return fetch(this.base + path, { method, headers: { authorization: 'Bearer ' + this.token, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  recap(name: string): Promise<Recap> { return this.rest(`/me/clients/${encodeURIComponent(name)}/recap`); }
  async setConsent(name: string, given: boolean): Promise<void> {
    const r = await this.http('POST', `/me/clients/${encodeURIComponent(name)}/consent`, { given });
    if (!r.ok) throw new Error('consent ' + r.status);
  }
  async saveWrapup(name: string, body: { sessionId: string; facts: string[]; told: string[]; reminder: { text: string; dueAt: string } | null }): Promise<void> {
    const r = await this.http('POST', `/me/clients/${encodeURIComponent(name)}/wrapup`, body);
    if (!r.ok) throw Object.assign(new Error('wrapup ' + r.status), { status: r.status });
  }
  async forgetClient(name: string): Promise<void> {
    const r = await this.http('DELETE', `/me/clients/${encodeURIComponent(name)}/memory`);
    if (!r.ok) throw new Error('forget ' + r.status);
  }
  /** What the AI showed and what the advisor did with it. Best effort: a failed log never blocks the chat. */
  aiLog(e: { sessionId: string; kind: 'HINT' | 'ANGLE' | 'CARE'; move?: string; outcome: 'SHOWN' | 'PICKED' | 'EDITED' | 'UNCHANGED' | 'DISMISSED'; latencyMs?: number }): void {
    void this.http('POST', '/me/ai/audit', e).catch(() => {});
  }

  async aiStatus(): Promise<{ available: boolean; model: string }> { return this.rest('/me/ai/status'); }

  private async rest(path: string): Promise<any> {
    const r = await fetch(this.base + path, { headers: { authorization: 'Bearer ' + this.token } });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  }

  async loadSnapshot() {
    const snap = await this.rest('/me/state');
    this.store.dispatch({ type: 'snapshot', snap });
    try {
      this.store.dispatch({ type: 'instructions', items: await this.rest('/me/ai-instructions') });
    } catch {
      /* instructions are optional for the workspace itself */
    }
  }

  private connect() {
    if (this.stopped) return;
    const url = this.base.replace(/^http/, 'ws') + `/ws?token=${encodeURIComponent(this.token)}&since=${this.store.getState().lastSeq}`;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.attempts = 0;
      this.lastFrameAt = Date.now();
      this.store.dispatch({ type: 'link', link: 'live' });
      this.flushOutbox();
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => {
        if (Date.now() - this.lastFrameAt > 40_000) { ws.close(); return; } // silent for too long: treat as dead
        void this.cmd({ cmd: 'ping' }, 10_000).catch(() => ws.close());
      }, 15_000);
    };
    ws.onmessage = (e) => {
      this.lastFrameAt = Date.now();
      const f = JSON.parse(e.data);
      if (f.ack) {
        const p = this.pending.get(f.ack);
        if (p) { clearTimeout(p.timer); this.pending.delete(f.ack); p.resolve(f); }
        return;
      }
      if (f.type === 'hello') {
        // the server clock is the one that counts for the pack timer
        this.store.dispatch({ type: 'clock', serverTime: f.serverTime });
        return;
      }
      this.store.dispatch({ type: 'event', ev: f });
      // tell the platform the screen really has it: this is what makes "the advisor was notified" provable
      if (f.type === 'request_offered') void this.cmd({ cmd: 'ack', kind: 'offer', ref: f.sessionId }, 5000).catch(() => {});
      if (f.type === 'message_in') void this.cmd({ cmd: 'ack', kind: 'message', ref: f.messageId }, 5000).catch(() => {});
    };
    ws.onclose = () => {
      if (this.heartbeat) clearInterval(this.heartbeat);
      for (const [id, p] of this.pending) { clearTimeout(p.timer); p.reject(new Error('connection lost')); this.pending.delete(id); }
      if (this.stopped) return;
      this.store.dispatch({ type: 'link', link: 'recovering' });
      const wait = Math.min(5000, 400 * 2 ** Math.min(this.attempts++, 4));
      setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => ws.close();
  }

  cmd(c: Record<string, unknown>, timeoutMs = 6000): Promise<Ack> {
    const id = 'a' + ++this.n;
    const json = JSON.stringify({ id, ...c });
    return new Promise<Ack>((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        // not connected: hold it and send when the link is back. Sends are idempotent by clientMsgId.
        if (c.cmd === 'send_message' || c.cmd === 'save_note') { this.outbox.push({ json, resolve, reject }); return; }
        reject(new Error('not connected'));
        return;
      }
      this.send(id, json, timeoutMs, resolve, reject);
    });
  }

  private send(id: string, json: string, timeoutMs: number, resolve: (a: Ack) => void, reject: (e: Error) => void) {
    const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('timeout')); }, timeoutMs);
    this.pending.set(id, { resolve, reject, timer });
    this.ws!.send(json);
  }

  private flushOutbox() {
    const held = this.outbox.splice(0);
    for (const h of held) {
      const id = JSON.parse(h.json).id as string;
      this.send(id, h.json, 8000, h.resolve, h.reject);
    }
  }
}

import type { Recap } from '../ai/support';
import type { ClientFile } from '../ai/clientfile';

/** How many AI answers this browser asked for today (shown on the dashboard). */
export function aiCountToday(add: number): number {
  const key = 'ai_count_' + new Date().toDateString();
  try { const n = Number(sessionStorage.getItem(key) ?? 0) + add; if (add) sessionStorage.setItem(key, String(n)); return n; } catch { return 0; }
}

export interface Stats {
  today: { sessions: number; avgReplySec: number | '' };
  days: { d: string; min: number; replySec: number | null }[];
  weekMinutes: number; weekSessions: number; returningPct: number | null;
  requestsToday: number; acceptedToday: number; conversionPct: number | null;
}
export interface HistSession { id: string; startedAt: string | null; durSec: number; note: string; mood: string; messages: { dir: string; text: string; ts: string }[] }
export interface HistClient { client: string; market: string; sessions: HistSession[] }
export interface Prefs { prompts?: Record<string, string>; speed?: { adv?: number; coach?: number }; sections?: { id: string; kind: string; title: string; prompt: string; on: boolean }[] }
