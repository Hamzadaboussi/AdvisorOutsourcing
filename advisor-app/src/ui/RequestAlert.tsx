import { Roll } from './Roll';
import { useEffect } from 'react';
import type { Actions } from '../actions';
import type { State } from '../state/types';
import type { Action } from '../state/reducer';
import { Av, mmss } from './avatar';
import { useNow } from './hooks';

export function RequestAlert({ st, actions, store }: { st: State; actions: Actions; store: { dispatch: (a: Action) => void } }) {
  const now = useNow(200) + st.clockOffsetMs;
  const offer = st.offers[0];
  useEffect(() => {
    if (!offer) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable)) return; // Enter while writing a message never accepts a request
      if (e.key === 'Enter') void actions.claim(offer.sessionId);
      if (e.key === 'Escape') store.dispatch({ type: 'pass', sessionId: offer.sessionId });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [offer, actions]);
  if (!offer) return null;
  const left = Math.max(0, Date.parse(offer.offerExpiresAt) - now);
  const off = st.link !== 'live';
  return (
    <div className="req" role="alertdialog" aria-modal="true" aria-label="New client request">
      <div className="rq">
        <span className="k">New paid session{st.offers.length > 1 ? ` · +${st.offers.length - 1} more waiting` : ''}</span>
        <div className="ring" style={{ ['--p' as string]: Math.min(100, (left / 45000) * 100) }}><Av name={offer.clientName} size={96} mk={offer.market} /></div>
        <h2>{offer.clientName}</h2>
        {offer.clientHint && <blockquote>“{offer.clientHint}”</blockquote>}
        <small>Accept within <b>{mmss(left)}</b></small>
        <div className="btns"><button className="go gold" autoFocus disabled={off} onClick={() => void actions.claim(offer.sessionId)}><Roll>Accept and start</Roll></button><button className="go alt" onClick={() => store.dispatch({ type: 'pass', sessionId: offer.sessionId })}><Roll>Pass</Roll></button></div>
        <small>{off ? 'Connection is not live, so accepting is paused.' : 'Enter accepts, Esc passes. Passing only hides it for you.'}</small>
      </div>
    </div>
  );
}
