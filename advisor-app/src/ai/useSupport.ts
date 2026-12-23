import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Actions } from '../actions';
import type { Sess, State } from '../state/types';
import { fileText } from './clientfile';
import type { ClientFile } from './clientfile';
import { convoText } from './coach';
import { dangerOf, worse } from './danger';
import type { Risk } from './danger';
import { promptOf } from './prefs';
import { turnsOf } from './provider';
import { anglesPrompt, hintPrompt, parseAngles, parseHint, parsePartialHint, parseIdeas, parseWrap, tarotPrompt, wrapPrompt } from './support';
import type { Angle, Hint, Recap, WrapDraft } from './support';

const HINT_TIMEOUT_MS = 25000; // the better model needs more time; the hint is dropped if the chat moved on
const QUIET_KEY = 'advisor_hints_quiet';
const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('late')), ms))]);

/** What the advisor remembers about this client, loaded when the chat opens. */
export function useRecap(actions: Actions, name: string) {
  const [recap, setRecap] = useState<Recap | null>(null);
  const reload = useCallback(() => { void actions.backend.recap(name).then(setRecap).catch(() => setRecap(null)); }, [actions, name]);
  useEffect(reload, [reload]);
  return { recap, reload, setConsent: async (given: boolean) => { await actions.backend.setConsent(name, given); reload(); }, forget: async () => { await actions.backend.forgetClient(name); reload(); } };
}

/**
 * Three suggestions (different paths, each with a ready draft) above the reply box.
 * They are made when the client writes (unless Auto is off) and whenever the advisor presses Generate, with or without an instruction.
 */
export function useHint(st: State, s: Sess, actions: Actions, file: ClientFile, recap: Recap | null, off: boolean, typedNow: () => string) {
  const [hint, setHint] = useState<{ forId: string; h: Hint; ms: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pick, setPick] = useState<string>('');
  const [careDismissed, setCareDismissed] = useState<ReadonlySet<string>>(new Set());
  const [auto, setAutoState] = useState(() => { try { return localStorage.getItem(QUIET_KEY) !== '1'; } catch { return true; } });
  const running = useRef(false);
  const L = useRef({ s, st, file, recap });
  L.current = { s, st, file, recap };

  const real = s.messages.filter((m) => m.dir !== 'sys');
  const last = real[real.length - 1];
  const lastIn = last && last.dir === 'in' ? last : null;
  const danger = useMemo(() => dangerOf(s.messages, careDismissed), [s.messages, careDismissed]);
  const risk: Risk = worse(danger.level, hint && lastIn && hint.forId === lastIn.id ? hint.h.risk : 'none');
  const setAuto = (v: boolean) => { setAutoState(v); try { localStorage.setItem(QUIET_KEY, v ? '0' : '1'); } catch { /* private mode */ } };

  const run = useCallback(async (ask: string, auto: boolean) => {
    if (running.current) return;
    running.current = true; setBusy(true); setError('');
    const { s: cs, st: cst, file: cf, recap: cr } = L.current;
    const now0 = cs.messages.filter((m) => m.dir !== 'sys');
    const forId = now0[now0.length - 1]?.id ?? '';
    const t0 = Date.now();
    let first = 0;
    try {
      const stale = () => { const n = L.current.s.messages.filter((m) => m.dir !== 'sys'); return auto && n[n.length - 1]?.id !== forId; }; // the chat moved on while an automatic hint was being made
      const raw = await withTimeout(actions.backend.aiStream(hintPrompt({
        style: promptOf('style', cst.instructions.style?.content), coach: promptOf('coach', cst.instructions.coach?.content),
        name: cs.clientName.split(' ')[0], file: fileText(cs.clientName, cf, ''), turns: turnsOf(cs.messages), recap: cr, ask: ask || undefined, typed: typedNow().trim() || undefined,
      }), (soFar) => {
        const part = parsePartialHint(soFar);
        if (!part || stale()) return;
        if (!first) { first = Date.now() - t0; setPick(''); }
        setHint({ forId, h: part, ms: Date.now() - t0 }); // cards appear one by one as they are written
      }), HINT_TIMEOUT_MS);
      const h = parseHint(raw);
      if (!h) { if (first) return; throw new Error('shape'); } // cards that already arrived stay
      if (stale()) return;
      const ms = Date.now() - t0;
      setHint({ forId, h, ms });
      actions.backend.aiLog({ sessionId: cs.id, kind: h.risk === 'care' ? 'CARE' : 'HINT', move: h.directions[0]?.move, outcome: 'SHOWN', latencyMs: ms });
    } catch (e) {
      console.debug('hint:', String(e));
      if (!auto && !first) setError('The AI did not answer in time. Press Generate to try again.');
    } finally { running.current = false; setBusy(false); }
  }, [actions, typedNow]);

  // a new client message: make suggestions by itself (Auto), once the advisor is not typing
  useEffect(() => {
    if (!lastIn || off || !auto || s.state !== 'ACTIVE' || hint?.forId === lastIn.id) return;
    const t = setTimeout(() => { if (!L.current.s.typing) void run('', true); }, 700);
    return () => clearTimeout(t);
  }, [lastIn?.id, off, auto, s.state, s.typing]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    hint: hint?.h ?? null, stale: !!hint && !!lastIn && hint.forId !== lastIn.id, busy, error, auto, setAuto,
    generate: (ask: string) => run(ask.trim(), false),
    risk, dangerMsg: danger.msg,
    pick, choose: (move: string, title: string) => { setPick(title); if (hint) actions.backend.aiLog({ sessionId: s.id, kind: 'HINT', move, outcome: 'PICKED', latencyMs: hint.ms }); },
    dismissDanger: () => { if (danger.msg) { setCareDismissed((p) => new Set([...p, danger.msg!.id])); actions.backend.aiLog({ sessionId: s.id, kind: 'CARE', outcome: 'DISMISSED' }); } },
    clearPick: () => setPick(''),
  };
}

/** "Help me say it": the advisor's idea first, then 3 different angles on it, which they edit and send themselves. */
export function useSayIt(st: State, s: Sess, actions: Actions, file: ClientFile, recap: Recap | null) {
  const [idea, setIdea] = useState('');
  const [angles, setAngles] = useState<Angle[]>([]);
  const [warning, setWarning] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (tweak?: string) => {
    const text = idea.trim();
    if (!text) { setError('Write your idea first. The AI works from what you want to say.'); return; }
    setError(''); setBusy(true);
    try {
      const raw = await actions.backend.aiComplete(anglesPrompt({
        style: promptOf('style', st.instructions.style?.content), studio: promptOf('studio', st.instructions.studio?.content),
        name: s.clientName.split(' ')[0], file: fileText(s.clientName, file, ''), turns: turnsOf(s.messages), idea: text, tweak, recap,
      }));
      const out = parseAngles(raw);
      if (!out) throw new Error('shape');
      setAngles(out.angles); setWarning(out.warning);
      actions.backend.aiLog({ sessionId: s.id, kind: 'ANGLE', outcome: 'SHOWN' });
    } catch { setError('The AI did not answer. You can still write it yourself.'); } finally { setBusy(false); }
  }, [actions, file, idea, recap, s, st]);
  const reset = () => { setIdea(''); setAngles([]); setWarning(''); setError(''); };
  return { idea, setIdea, angles, warning, error, busy, show: () => run(), tweak: (t: string) => run(t), reset };
}

/** Ideas for a card the advisor really pulled, asked for on demand. */
export async function tarotIdeas(st: State, s: Sess, actions: Actions, card: string): Promise<string[]> {
  const raw = await actions.backend.aiComplete(tarotPrompt({ style: promptOf('style', st.instructions.style?.content), name: s.clientName.split(' ')[0], card, turns: turnsOf(s.messages) }), true);
  return parseIdeas(raw);
}

/** After the chat: the AI drafts the notes, the advisor unticks what is wrong and saves. Nothing is stored unconfirmed. */
export async function draftWrap(st: State, s: Sess, actions: Actions, file: ClientFile): Promise<WrapDraft | null> {
  const raw = await actions.backend.aiComplete(wrapPrompt({ style: promptOf('style', st.instructions.style?.content), name: s.clientName.split(' ')[0], file: fileText(s.clientName, file, ''), turns: turnsOf(s.messages) }), true);
  return parseWrap(raw);
}
export { convoText };
