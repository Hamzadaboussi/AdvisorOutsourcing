import { useCallback, useEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import type { Sess, State } from '../state/types';
import { coachDelaySec, promptOf } from './prefs';
import { SECS, STAGES, asParts, coachPrompt, isQ, parseCoach, studioPrompt } from './coach';
import type { CoachState } from './coach';
import { fileText } from './clientfile';
import type { ClientFile } from './clientfile';
import type { AIProvider } from './provider';
import { turnsOf } from './provider';

export type Mode = 'unknown' | 'live' | 'script';

function fromScripted(o: Awaited<ReturnType<AIProvider['coach']>>, n: number): CoachState {
  const stage = o.stage === 'opening' ? 0 : o.stage === 'closing' ? 3 : 2;
  return {
    stage, mood: o.mood, short: (o.short[0] ?? o.plan).slice(0, 80), n, live: false,
    secs: {
      plan: { current: stage, items: STAGES.map((t, i) => ({ t, d: i === stage ? o.plan : '', say: '' })) },
      say: { text: asParts([...o.short, o.hook].join('\n')) },
      tarot: { items: o.tarot.map((c) => ({ t: c.card, d: c.line, say: `i pulled ${c.card.toLowerCase()}\n\n${c.line}` })) },
      ideas: { items: o.ideas.map((x) => ({ t: 'Idea', d: x, say: x })) },
    },
  };
}

/** The coach: reads the chat on Claude (through the platform), and falls back to the scripted coach when Claude is not reachable. */
export function useCoach(st: State, s: Sess, actions: Actions, ai: AIProvider, file: ClientFile, hint: string) {
  const [out, setOut] = useState<CoachState | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>('unknown');
  const [error, setError] = useState('');
  const seen = useRef(-1);
  const blockedUntil = useRef(0);
  const running = useRef(false);
  const live = useRef({ s, st, file, hint });
  live.current = { s, st, file, hint };
  const count = s.messages.filter((m) => m.dir !== 'sys').length;

  const read = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    const { s: cs, st: cst, file: cf, hint: ch } = live.current;
    const turns = turnsOf(cs.messages);
    const n = turns.length;
    try {
      if (mode !== 'script' && Date.now() >= blockedUntil.current) {
        try {
          const raw = await actions.backend.aiComplete(coachPrompt(promptOf('style', cst.instructions.style?.content), promptOf('coach', cst.instructions.coach?.content), fileText(cs.clientName, cf, ch), turns));
          const parsed = parseCoach(raw, n);
          if (!parsed) throw Object.assign(new Error('shape'), { status: 502 });
          setOut(parsed); setMode('live'); setError(''); seen.current = n;
          return;
        } catch (e) {
          const status = (e as { status?: number }).status;
          if (status === 503) setMode('script');
          if (status === 429) blockedUntil.current = Date.now() + 60_000;
          setError(status === 429 ? 'AI is busy or rate-limited. Scripted tips for a moment.' : status === 503 ? '' : 'The AI did not answer. Scripted tips for this one.');
        }
      }
      const left = Math.max(0, Math.round((Date.parse(cs.endAt) - Date.now() - cst.clockOffsetMs) / 1000));
      setOut(fromScripted(await ai.coach({ clientName: cs.clientName, turns, instructions: promptOf('coach', cst.instructions.coach?.content), secondsLeft: left }), n));
      seen.current = n;
    } finally { running.current = false; setBusy(false); }
  }, [actions, ai, mode]);

  // 900 ms after the last message, and not while the client is typing
  useEffect(() => {
    if (s.state !== 'ACTIVE' || count === seen.current || coachDelaySec() === 0) return; // 0 = the advisor presses Refresh
    let t: ReturnType<typeof setTimeout>;
    const go = () => { if (live.current.s.typing) { t = setTimeout(go, 900); return; } void read(); };
    t = setTimeout(go, Math.max(300, coachDelaySec() * 1000));
    return () => clearTimeout(t);
  }, [count, s.state, read]);

  return { out, busy, mode, error, stale: out != null && count !== seen.current, refresh: () => void read(), count };
}

export interface StTurn { id: number; role: 'you' | 'ai'; kind?: 'draft' | 'note'; text: string; think?: boolean; v?: number; fresh?: boolean }

export function useStudio(st: State, s: Sess, actions: Actions, ai: AIProvider, file: ClientFile, hint: string, coach: CoachState | null) {
  const [turns, setTurns] = useState<StTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [len, setLen] = useState<'msg' | 'para' | 'long'>('msg');
  const seq = useRef(0);
  const latest = [...turns].reverse().find((t) => t.role === 'ai' && t.kind === 'draft' && !t.think);

  const ask = useCallback(async (raw: string) => {
    const task = raw.trim();
    if (!task || busy) return;
    const q = isQ(task) && !/^polish:/i.test(task);
    const id = ++seq.current;
    const draftNo = turns.filter((t) => t.role === 'ai' && t.kind === 'draft').length + 1;
    const history = turns.slice(-8).filter((t) => !t.think).map((t) => (t.role === 'you' ? 'Advisor asked: ' : t.kind === 'note' ? 'You advised: ' : 'You wrote: ') + t.text).join('\n');
    setTurns((p) => [...p, { id: id * 2 - 1, role: 'you', text: task.replace(/^polish:\s*/i, 'Polish my draft: ') }, { id: id * 2, role: 'ai', kind: q ? 'note' : 'draft', text: '', think: true, v: draftNo }]);
    setBusy(true);
    const tt = turnsOf(s.messages);
    let text = '';
    try {
      try {
        text = (await actions.backend.aiComplete(studioPrompt({ style: promptOf('style', st.instructions.style?.content), studio: promptOf('studio', st.instructions.studio?.content), name: s.clientName.split(' ')[0], file: fileText(s.clientName, file, hint), turns: tt, history, latest: latest?.text ?? '', task, question: q, len }))).trim();
        if (!q) text = asParts(text);
      } catch { text = ''; }
      if (!text) {
        if (q) text = `Here is how I read it. ${coach?.short ?? 'Answer what they asked, then open one question.'} Want me to draft that?`;
        else text = asParts((await ai.studio({ clientName: s.clientName, turns: tt, idea: task.replace(/^polish:\s*/i, ''), instructions: promptOf('studio', st.instructions.studio?.content) })).join('\n'));
      }
    } finally {
      setTurns((p) => p.map((t) => (t.id === id * 2 ? { ...t, text, think: false, fresh: true } : t)));
      setBusy(false);
    }
  }, [actions, ai, busy, coach, file, hint, latest, len, s, st, turns]);

  return { turns, busy, len, setLen, ask, latest, hasSecs: SECS.length };
}
