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
