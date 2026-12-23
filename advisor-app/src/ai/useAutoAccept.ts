import { useEffect, useRef } from 'react';
import type { Actions } from '../actions';
import type { State } from '../state/types';
import { robotDefault } from './useAutopilot';

/**
 * Accepts every new request by itself a few seconds after it shows up, so the robot advisor can run unattended.
 * Each decision goes to the audit log. `?manual=1` in the address turns it off.
 */
export function useAutoAccept(st: State, actions: Actions) {
  const tried = useRef(new Map<string, number>());
  const offer = st.offers[0];
  const live = st.link === 'live';
  useEffect(() => {
    if (!offer || !live || !robotDefault()) return;
    const n = tried.current.get(offer.sessionId) ?? 0;
    if (n >= 3) return;
    const wait = 1200 + Math.random() * 2300;
    const t = setTimeout(async () => {
      tried.current.set(offer.sessionId, n + 1);
      const t0 = Date.now();
      const ok = await actions.claim(offer.sessionId).catch(() => false);
      actions.backend.audit('auto_accept', offer.sessionId, `${offer.clientName}: ${ok ? 'accepted' : 'not accepted'} (try ${n + 1}, waited ${Math.round(wait)} ms, ${Math.max(0, Math.round((Date.parse(offer.offerExpiresAt) - Date.now()) / 1000))}s left on the offer)`, ok ? 'INFO' : 'WARN', Date.now() - t0);
    }, wait);
    return () => clearTimeout(t);
  }, [offer?.sessionId, live, st.offers.length]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * A finished chat stays "open" on the platform until its note is written, and an open chat blocks a new request that
 * arrives with the same marketplace id. Nobody writes notes in a robot run, so the robot writes a short one itself,
 * for chats it just finished and for any left waiting from before.
 */
export function useAutoNotes(st: State, actions: Actions) {
  const done = useRef(new Set<string>());
  const waiting = Object.values(st.sessions).filter((x) => x.state === 'OVER' && !done.current.has(x.id)).map((x) => x.id).join(',');
  useEffect(() => {
    if (!robotDefault() || !waiting || st.link !== 'live') return;
    const t = setTimeout(async () => {
      for (const id of waiting.split(',')) {
        const x = L.current[id];
        if (!x || x.state !== 'OVER' || done.current.has(id)) continue;
        done.current.add(id);
        const early = x.overReason === 'CLIENT_HANGUP';
        const text = `Robot note: ${x.clientName}, chat ended ${early ? 'by the client before the time was up' : 'when the time was up'}.`;
        await actions.saveNote(id, text, early ? 'Unsure' : 'Hopeful').catch(() => {});
        actions.backend.audit('auto_note', id, `note written for ${x.clientName} (${x.overReason ?? 'over'})`, 'INFO');
      }
    }, 3000 + Math.random() * 2000);
    return () => clearTimeout(t);
  }, [waiting, st.link]); // eslint-disable-line react-hooks/exhaustive-deps
  const L = useRef(st.sessions as Record<string, State['sessions'][string]>);
  L.current = st.sessions;
}
