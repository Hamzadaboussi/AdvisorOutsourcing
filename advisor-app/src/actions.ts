import { advisorWpm } from './ai/prefs';
import type { Backend } from './net/backend';
import type { Store } from './state/store';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let uid = 0;
const newId = () => `cm-${Date.now().toString(36)}-${(uid++).toString(36)}`;

/** How long a fast human takes to type this: about 110 words per minute, with a floor and a ceiling. */
export const typeMs = (text: string, wpm = advisorWpm()): number => Math.min(5000, Math.max(500, (text.length / ((wpm * 5) / 60)) * 1000));

export class Actions {
  private typingOn = new Map<string, boolean>();
  constructor(readonly backend: Backend, readonly store: Store) {}

  now() { return Date.now() + this.store.getState().clockOffsetMs; }

  /** source is AUTO only for the automatic reply; the server refuses it on a real marketplace. */
  async send(sessionId: string, text: string, source: 'HUMAN' | 'AUTO' = 'HUMAN'): Promise<void> {
    const clientMsgId = newId();
    this.store.dispatch({ type: 'optimistic', sessionId, msg: { id: 'local-' + clientMsgId, dir: 'out', text, ts: new Date(this.now()).toISOString(), pending: true, clientMsgId } });
    // the same clientMsgId is reused on every retry, so a repeat can never reach the client twice
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const a = await this.backend.cmd({ cmd: 'send_message', sessionId, text, clientMsgId, source });
        this.store.dispatch({ type: 'acked', sessionId, clientMsgId, ok: a.ok, data: a.data, error: a.error, message: a.message });
        return;
      } catch {
        await sleep(600 * (attempt + 1));
      }
    }
    this.store.dispatch({ type: 'acked', sessionId, clientMsgId, ok: false, error: 'LOST', message: 'Could not reach the platform. Message not sent.' });
  }

  /** Sends a list of short messages one after the other, with a human typing pause before each. */
  async sendMany(sessionId: string, lines: string[], signal?: { stopped: boolean }, onLeft?: (n: number) => void): Promise<void> {
    for (let i = 0; i < lines.length; i++) {
      if (signal?.stopped) break;
      onLeft?.(lines.length - i);
      this.typing(sessionId, true);
      await sleep(typeMs(lines[i]));
      if (signal?.stopped) break;
      await this.send(sessionId, lines[i]);
      await sleep(150 + Math.random() * 300);
    }
    this.typing(sessionId, false);
    onLeft?.(0);
  }

  typing(sessionId: string, on: boolean) {
    if (this.typingOn.get(sessionId) === on) return;
    this.typingOn.set(sessionId, on);
    void this.backend.cmd({ cmd: 'typing', sessionId, typing: on }).catch(() => {});
  }

  async setPresence(state: 'ONLINE' | 'PAUSED' | 'OFFLINE') {
    const a = await this.backend.cmd({ cmd: 'set_presence', state }).catch(() => null);
    if (a && !a.ok) this.store.dispatch({ type: 'toast', kind: 'warn', text: a.message ?? 'Could not change your status' });
  }

  async claim(sessionId: string) {
    const a = await this.backend.cmd({ cmd: 'claim', sessionId }).catch(() => null);
    if (!a) this.store.dispatch({ type: 'toast', kind: 'bad', text: 'Could not reach the platform' });
    else if (!a.ok) this.store.dispatch({ type: 'toast', kind: 'warn', text: a.message ?? 'Could not take this request' });
    return !!a?.ok;
  }

  async hangUp(sessionId: string) { await this.backend.cmd({ cmd: 'hang_up', sessionId }).catch(() => {}); }

  async saveNote(sessionId: string, text: string, mood: string) {
    const a = await this.backend.cmd({ cmd: 'save_note', sessionId, text, mood }).catch(() => null);
    if (a && !a.ok) this.store.dispatch({ type: 'toast', kind: 'bad', text: a.message ?? 'Could not save the note' });
    return !!a?.ok;
  }

  async alertSupervisor(sessionId: string, reason: string) {
    const a = await this.backend.cmd({ cmd: 'alert_supervisor', sessionId, reason }).catch(() => null);
    this.store.dispatch({ type: 'toast', kind: a?.ok ? 'info' : 'bad', text: a?.ok ? 'Your supervisor has been alerted.' : 'Could not alert the supervisor. Call them directly.' });
    return !!a?.ok;
  }
}
