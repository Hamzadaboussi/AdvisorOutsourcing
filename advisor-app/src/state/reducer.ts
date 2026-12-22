import type { Msg, Offer, Sess, State, Toast } from './types';
import { initialState } from './types';

export type Action =
  | { type: 'snapshot'; snap: any }
  | { type: 'event'; ev: any }
  | { type: 'link'; link: State['link'] }
  | { type: 'clock'; serverTime: string }
  | { type: 'select'; id: string | null }
  | { type: 'pass'; sessionId: string }
  | { type: 'optimistic'; sessionId: string; msg: Msg }
  | { type: 'acked'; sessionId: string; clientMsgId: string; ok: boolean; data?: any; error?: string; message?: string }
  | { type: 'instructions'; items: { kind: string; version: number; content: string }[] }
  | { type: 'toast'; kind: Toast['kind']; text: string }
  | { type: 'dismissToast'; id: number };

let toastId = 1;
const sys = (text: string, ts: string): Msg => ({ id: 'sys-' + ts + text, dir: 'sys', text, ts });

function newSess(p: any): Sess {
  return {
    id: p.sessionId, clientName: p.clientName ?? 'Client', market: p.market, channel: p.channel, state: p.state ?? 'ACTIVE',
    startedAt: p.startedAt, endAt: p.endAt, packMs: p.packMs ?? 300000, overReason: p.overReason ?? null,
    typing: false, warned: 0,
    messages: (p.backlog ?? p.messages ?? []).map((m: any): Msg => ({
      id: m.messageId, dir: m.direction === 'in' ? 'in' : 'out', text: m.text, ts: m.ts, status: m.status,
    })),
  };
}

function withSess(s: State, id: string, fn: (x: Sess) => Sess): State {
  const cur = s.sessions[id];
  return cur ? { ...s, sessions: { ...s.sessions, [id]: fn(cur) } } : s;
}

const addMsg = (x: Sess, m: Msg): Sess => (x.messages.some((y) => y.id === m.id) ? x : { ...x, messages: [...x.messages, m] });

export function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'snapshot': {
      const sessions: Record<string, Sess> = {};
      for (const p of a.snap.sessions) sessions[p.sessionId] = newSess(p);
      const first = Object.keys(sessions)[0] ?? null;
      return {
        ...s, me: { id: a.snap.advisorId, name: a.snap.name }, presence: a.snap.presence, lastSeq: a.snap.lastSeq,
        clockOffsetMs: Date.parse(a.snap.serverTime) - Date.now(), offers: (a.snap.offers as Offer[]).filter((o) => !s.passed.includes(o.sessionId)), sessions,
        selected: s.selected && sessions[s.selected] ? s.selected : first,
      };
    }
    case 'link':
      return { ...s, link: a.link };
    case 'clock':
      return { ...s, clockOffsetMs: Date.parse(a.serverTime) - Date.now() };
    case 'select':
      return { ...s, selected: a.id };
    case 'pass':
      return { ...s, offers: s.offers.filter((o) => o.sessionId !== a.sessionId), passed: [...s.passed, a.sessionId] };
    case 'optimistic':
      return withSess(s, a.sessionId, (x) => ({ ...x, messages: [...x.messages, a.msg] }));
    case 'acked': {
      if (a.ok) {
        return withSess(s, a.sessionId, (x) => ({
          ...x,
          messages: x.messages.map((m) => (m.clientMsgId === a.clientMsgId && m.pending
            ? { ...m, id: a.data.messageId, status: a.data.status, pending: false } : m)),
        }));
      }
      if (a.error === 'DUPLICATE') return withSess(s, a.sessionId, (x) => ({ ...x, messages: x.messages.map((m) => (m.clientMsgId === a.clientMsgId ? { ...m, pending: false } : m)) }));
      const toast: Toast = { id: toastId++, kind: 'bad', text: a.message ?? 'Message not sent' };
      return withSess({ ...s, toasts: [...s.toasts, toast] }, a.sessionId, (x) => ({
        ...x,
        messages: x.messages.map((m) => (m.clientMsgId === a.clientMsgId && m.pending ? { ...m, pending: false, status: 'FAILED', reason: a.message } : m)),
      }));
    }
    case 'instructions': {
      const instructions = { ...s.instructions };
      for (const i of a.items) instructions[i.kind] = { version: i.version, content: i.content };
      return { ...s, instructions };
    }
    case 'toast':
      return { ...s, toasts: [...s.toasts, { id: toastId++, kind: a.kind, text: a.text }].slice(-4) };
    case 'dismissToast':
      return { ...s, toasts: s.toasts.filter((t) => t.id !== a.id) };
    case 'event':
      return applyEvent(s, a.ev);
  }
}

export function applyEvent(s: State, ev: any): State {
  if (typeof ev.seq === 'number') {
    if (ev.seq <= s.lastSeq) return s; // already applied: a replay after a reconnect is harmless
    s = { ...s, lastSeq: ev.seq };
  }
  switch (ev.type) {
    case 'presence':
      return ev.advisorId === s.me?.id ? { ...s, presence: ev.state } : s;
    case 'channel_state':
      return { ...s, channel: ev.state };
    case 'request_offered': {
      if (s.passed.includes(ev.sessionId) || s.offers.some((o) => o.sessionId === ev.sessionId)) return s;
      const o: Offer = { sessionId: ev.sessionId, clientName: ev.clientName, market: ev.market, clientHint: ev.clientHint, offerExpiresAt: ev.offerExpiresAt };
      return { ...s, offers: [...s.offers, o] };
    }
    case 'request_taken':
    case 'request_expired':
      return { ...s, offers: s.offers.filter((o) => o.sessionId !== ev.sessionId) };
    case 'session_started': {
      const sess = newSess({ ...ev, state: 'ACTIVE' });
      return { ...s, offers: s.offers.filter((o) => o.sessionId !== ev.sessionId), sessions: { ...s.sessions, [ev.sessionId]: sess }, selected: ev.sessionId };
    }
    case 'message_in':
      return withSess(s, ev.sessionId, (x) => addMsg({ ...x, typing: false }, { id: ev.messageId, dir: 'in', text: ev.text, ts: ev.clientTs ?? ev.ts }));
    case 'message_out':
      return withSess(s, ev.sessionId, (x) => {
        const byId = x.messages.findIndex((m) => m.id === ev.messageId);
        if (byId >= 0) return { ...x, messages: x.messages.map((m, i) => (i === byId ? { ...m, status: ev.status, pending: false, reason: ev.reason } : m)) };
        // our own optimistic copy, recognised by its text, becomes the real message
        const mine = x.messages.findIndex((m) => m.pending && m.dir === 'out' && m.text === ev.text);
        if (mine >= 0) return { ...x, messages: x.messages.map((m, i) => (i === mine ? { ...m, id: ev.messageId, status: ev.status, pending: false } : m)) };
        return addMsg(x, { id: ev.messageId, dir: 'out', text: ev.text, ts: ev.ts, status: ev.status });
      });
    case 'client_typing':
      return withSess(s, ev.sessionId, (x) => ({ ...x, typing: !!ev.typing }));
    case 'session_warning':
      return withSess(s, ev.sessionId, (x) => addMsg({ ...x, warned: ev.secondsLeft }, sys(`${ev.secondsLeft} seconds left`, ev.ts)));
    case 'session_over': {
      const why = ev.reason === 'CLIENT_HANGUP' ? 'The client ended the chat' : ev.reason === 'TIME' ? 'Time is up' : ev.reason === 'CHANNEL_LOST' ? 'The marketplace connection was lost' : ev.reason === 'ACCEPT_FAILED' ? 'The marketplace did not open the chat. Nothing was started.' : 'You ended the chat';
      return withSess(s, ev.sessionId, (x) => addMsg({ ...x, state: 'OVER', overReason: ev.reason, typing: false }, sys(why, ev.ts)));
    }
    case 'pack_extended':
      return withSess(s, ev.sessionId, (x) => addMsg({ ...x, state: 'ACTIVE', endAt: ev.endAt, overReason: null }, sys('The client bought more time', ev.ts)));
    case 'session_ended':
      return withSess(s, ev.sessionId, (x) => ({ ...x, state: 'ENDED' }));
    case 'gate_result':
      return s; // the ack of the command carries the message; nothing to add here
    case 'config_changed':
      return s;
    default:
      return s;
  }
}

/** Active chats first, the client who has waited longest for an answer on top. */
export function ranked(s: State): Sess[] {
  const live = Object.values(s.sessions).filter((x) => x.state !== 'ENDED');
  const waitingSince = (x: Sess): number => {
    const last = [...x.messages].reverse().find((m) => m.dir !== 'sys');
    return last && last.dir === 'in' ? Date.parse(last.ts) : Number.POSITIVE_INFINITY;
  };
  return live.sort((a, b) => waitingSince(a) - waitingSince(b));
}

export { initialState };
