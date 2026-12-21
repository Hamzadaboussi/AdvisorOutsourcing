import { useCallback, useEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import type { Sess, State } from '../state/types';
import { asParts, convoText } from './coach';
import { fileText } from './clientfile';
import type { ClientFile } from './clientfile';
import { promptOf } from './prefs';
import type { AIProvider } from './provider';
import { turnsOf } from './provider';

export type AutoPhase = 'off' | 'idle' | 'waiting' | 'paused' | 'thinking' | 'typing';

export const SENSITIVE = /(kill myself|end my life|suicid|want to die|wanna die|don'?t want to (live|be here)|hurt myself|self.?harm|no reason to live|can'?t go on|cant go on|hopeless)/i;
const QUIET_MS = 2200;      // the client must have stopped writing this long before the AI answers
const MAX_STEERS = 6;

export function autoPrompt(o: { style: string; studio: string; name: string; file: string; convo: string; steers: string[]; proactive: boolean }): string {
  const dir = o.steers.length ? `LIVE DIRECTION FROM THE ADVISOR (follow it now, it comes first):\n${o.steers.map((x) => '- ' + x).join('\n')}\n\n` : '';
  const task = o.proactive
    ? 'The advisor just gave you a new direction. Send your next message(s) to the client following it, even if the client has not written since.'
    : "Answer the client's latest message(s) directly.";
  return `${o.style}\n\n${o.studio.replace(/\{name\}/g, o.name)}\n\nYou are writing AS the advisor, live in the chat. ${task} Write 2 to 5 short messages separated by one blank line. No labels, no quotes, no explanation, only the messages themselves. Never predict death, illness, legal or money outcomes. If the client seems in danger, acknowledge, check they are safe and point to real help.\n\n${dir}CLIENT FILE: ${o.file}\nCHAT (latest last):\n${o.convo}`;
}

/**
 * Automatic reply: while it is on, the AI answers the client as the advisor, at the advisor's typing speed.
 * The advisor can steer it in real time (a direction that applies from the next message, and restarts a
 * reply that is not yet fully sent), and takes over at any moment by switching it off or typing.
 */
export function useAutopilot(st: State, s: Sess, actions: Actions, ai: AIProvider, file: ClientFile, draft: string) {
  const [on, setOnState] = useState(false);
  const [steers, setSteers] = useState<string[]>([]);
  const [phase, setPhase] = useState<'idle' | 'thinking' | 'typing'>('idle');
  const [left, setLeft] = useState(0);
  const [stopNote, setStopNote] = useState('');
  const [live, setLive] = useState<boolean | null>(null); // answered by Claude (true) or the scripted fallback (false)
  const run = useRef({ token: 0, sig: { stopped: false } });
  const answered = useRef('');   // id of the last client message already answered
  const busy = useRef(false);
  const L = useRef({ st, s, file, draft, steers, on });
  L.current = { st, s, file, draft, steers, on };

  const closed = s.state !== 'ACTIVE';
  const real = s.messages.filter((m) => m.dir !== 'sys');
  const last = real[real.length - 1];
  const youTyping = !!draft.trim();

  const cancel = useCallback(() => { run.current.token++; run.current.sig.stopped = true; busy.current = false; setPhase('idle'); setLeft(0); }, []);

  const reply = useCallback(async (proactive: boolean) => {
    if (busy.current) return;
    busy.current = true;
    const my = ++run.current.token;
    const sig = { stopped: false };
    run.current.sig = sig;
    const alive = () => my === run.current.token && !sig.stopped && L.current.on && L.current.s.state === 'ACTIVE';
    try {
      for (let round = 0; round < 3 && alive(); round++) {
        setPhase('thinking');
        const { st: cst, s: cs, file: cf, steers: sv } = L.current;
        const turns = turnsOf(cs.messages);
        const seen = cs.messages.length;
        const lastIn = [...cs.messages].reverse().find((m) => m.dir === 'in');
        let text = '';
        try {
          text = await actions.backend.aiComplete(autoPrompt({
            style: promptOf('style', cst.instructions.style?.content), studio: promptOf('studio', cst.instructions.studio?.content),
            name: cs.clientName.split(' ')[0], file: fileText(cs.clientName, cf, ''), convo: convoText(turns, 14), steers: sv, proactive,
          }));
          setLive(true);
        } catch { text = ''; }
        if (!alive()) return;
        const lines = asParts(text).split(/\n\n/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
        if (!lines.length) { // a scripted answer would not follow the conversation or the direction, so the advisor takes over instead
          setLive(false); cancel(); setOnState(false);
          setStopNote('Auto reply stopped: Claude did not answer. You have the chat now.');
          return;
        }
        if (!alive()) return;
        if (L.current.draft.trim()) return;                          // the advisor started typing: he has the wheel
        if (L.current.s.messages.length !== seen && round < 2) {     // the client wrote more while the AI was thinking: read again
          proactive = false;
          continue;
        }
        if (lastIn) answered.current = lastIn.id;
        setPhase('typing');
        await actions.sendMany(cs.id, lines, sig, setLeft);
        return;
      }
    } finally {
      if (my === run.current.token) { busy.current = false; setPhase('idle'); setLeft(0); }
    }
  }, [actions, ai]);

  const setOn = (v: boolean) => {
    if (!v) cancel();
    else { setStopNote(''); answered.current = ''; }
    setOnState(v);
  };

  /** Direction from the advisor: kept for every next answer, and applied now to a reply that is not fully sent. */
  const steer = (text: string) => {
    const t = text.trim();
    if (!t || !L.current.on) return;
    L.current = { ...L.current, steers: [...L.current.steers, t].slice(-MAX_STEERS) };
    setSteers(L.current.steers);
    const midReply = busy.current;
    cancel();
    setTimeout(() => void reply(!midReply && (!last || last.dir !== 'in' || answered.current === last.id)), 0);
  };
  const dropSteer = (i: number) => setSteers((p) => p.filter((_, j) => j !== i));

  // the session ends: nothing more is written
  useEffect(() => { if (closed && on) { cancel(); setOnState(false); } }, [closed, on, cancel]);

  // a serious message from the client: the AI stops and the advisor takes over (care comes first)
  useEffect(() => {
    if (!on || !last || last.dir !== 'in' || !SENSITIVE.test(last.text)) return;
    cancel(); setOnState(false);
    setStopNote('Auto reply stopped: the client said something serious. You have the chat now. Do not predict; check they are safe.');
  }, [on, last?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // answer after the client has stopped writing for a moment, and never while the advisor is typing
  useEffect(() => {
    if (!on || closed || !last || last.dir !== 'in' || answered.current === last.id || s.typing || youTyping || busy.current) return;
    if (SENSITIVE.test(last.text)) return;
    const t = setTimeout(() => void reply(false), QUIET_MS);
    return () => clearTimeout(t);
  }, [on, closed, last?.id, s.typing, youTyping, reply]); // eslint-disable-line react-hooks/exhaustive-deps

  // the advisor typing in the box takes the wheel for this moment
  useEffect(() => { if (on && youTyping && busy.current) cancel(); }, [on, youTyping, cancel]);

  const pending = !!last && last.dir === 'in' && answered.current !== last.id;
  const phaseOut: AutoPhase = !on ? 'off' : phase !== 'idle' ? phase : youTyping ? 'paused' : pending ? 'waiting' : 'idle';
  return { on, setOn, steers, steer, dropSteer, phase: phaseOut, left, stopNote, clearStop: () => setStopNote(''), live };
}
