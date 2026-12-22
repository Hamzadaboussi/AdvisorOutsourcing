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
import { anglesPrompt, hintPrompt, parseAngles, parseHint, parseIdeas, parseWrap, tarotPrompt, wrapPrompt } from './support';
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
 * One hint above the reply box: what the client is really asking and up to three directions.
 * It is shown only if it arrives in time and is valid, it waits for the client after the advisor writes, and it can be hidden.
 */
export function useHint(st: State, s: Sess, actions: Actions, file: ClientFile, recap: Recap | null, off: boolean) {
  const [hint, setHint] = useState<{ forId: string; h: Hint; ms: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [hiddenFor, setHiddenFor] = useState<string>('');
  const [pick, setPick] = useState<string>('');
  const [careDismissed, setCareDismissed] = useState<ReadonlySet<string>>(new Set());
  const [quiet, setQuietState] = useState(() => { try { return localStorage.getItem(QUIET_KEY) === '1'; } catch { return false; } });
  const running = useRef(false);
  const L = useRef({ s, st, file, recap });
  L.current = { s, st, file, recap };

  const real = s.messages.filter((m) => m.dir !== 'sys');
  const last = real[real.length - 1];
  const lastIn = last && last.dir === 'in' ? last : null;
  const danger = useMemo(() => dangerOf(s.messages, careDismissed), [s.messages, careDismissed]);
  const risk: Risk = worse(danger.level, hint && lastIn && hint.forId === lastIn.id ? hint.h.risk : 'none');

  const setQuiet = (v: boolean) => { setQuietState(v); try { localStorage.setItem(QUIET_KEY, v ? '1' : '0'); } catch { /* private mode */ } };

  useEffect(() => {
    if (!lastIn || off || quiet || s.state !== 'ACTIVE' || running.current) return;
    if (hint?.forId === lastIn.id) return;
    const t = setTimeout(async () => {
      if (L.current.s.typing) return; // the effect runs again when typing stops
      running.current = true; setBusy(true);
      const forId = lastIn.id;
      const t0 = Date.now();
      try {
        const { s: cs, st: cst, file: cf, recap: cr } = L.current;
        const raw = await withTimeout(actions.backend.aiComplete(hintPrompt({
          style: promptOf('style', cst.instructions.style?.content), coach: promptOf('coach', cst.instructions.coach?.content),
          name: cs.clientName.split(' ')[0], file: fileText(cs.clientName, cf, ''), turns: turnsOf(cs.messages), recap: cr,
        })), HINT_TIMEOUT_MS);
        const h = parseHint(raw);
        const now = L.current.s.messages.filter((m) => m.dir !== 'sys');
        const still = now[now.length - 1]?.id === forId; // the chat moved on: an old hint helps nobody
        if (h && still) {
          const ms = Date.now() - t0;
          setHint({ forId, h, ms });
          setPick('');
          actions.backend.aiLog({ sessionId: cs.id, kind: h.risk === 'care' ? 'CARE' : 'HINT', move: h.directions[0]?.move, outcome: 'SHOWN', latencyMs: ms });
        }
      } catch (e) { console.debug('hint:', String(e)); } finally { running.current = false; setBusy(false); }
    }, 700);
    return () => clearTimeout(t);
  }, [lastIn?.id, off, quiet, s.state, s.typing]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = hint && lastIn && hint.forId === lastIn.id ? hint : null;
  const visible = !!current && !quiet && hiddenFor !== current.forId && risk !== 'care';
  return {
    hint: current?.h ?? null, visible, busy, quiet, setQuiet,
    risk, dangerMsg: danger.msg,
    pick, choose: (move: string, title: string) => { setPick(title); if (current) actions.backend.aiLog({ sessionId: s.id, kind: 'HINT', move, outcome: 'PICKED', latencyMs: current.ms }); },
    notUseful: () => { if (current) { setHiddenFor(current.forId); actions.backend.aiLog({ sessionId: s.id, kind: 'HINT', move: current.h.directions[0]?.move, outcome: 'DISMISSED', latencyMs: current.ms }); } },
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
