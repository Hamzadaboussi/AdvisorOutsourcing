import { useEffect } from 'react';
import type { Actions } from '../actions';
import type { State } from '../state/types';
import { useNow } from './hooks';

export function RequestAlert({ st, actions }: { st: State; actions: Actions }) {
  const now = useNow(200) + st.clockOffsetMs;
  const offer = st.offers[0];
  useEffect(() => {
    if (!offer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter') void actions.claim(offer.sessionId); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [offer, actions]);
  if (!offer) return null;
  const left = Math.max(0, Date.parse(offer.offerExpiresAt) - now);
  const pct = Math.min(100, (left / 45000) * 100);
  return (
    <div className="alert" role="alertdialog" aria-label="New client request">
      <div className="alert-card">
        <div className="ring" style={{ ['--pct' as string]: pct }}><span>{Math.ceil(left / 1000)}</span></div>
        <h2>{offer.clientName} wants to talk</h2>
        {offer.clientHint && <p className="muted">“{offer.clientHint}”</p>}
        <button className="primary big" autoFocus onClick={() => void actions.claim(offer.sessionId)}>Accept <kbd>Enter</kbd></button>
        {st.offers.length > 1 && <p className="muted small">{st.offers.length - 1} more waiting</p>}
      </div>
    </div>
  );
}
