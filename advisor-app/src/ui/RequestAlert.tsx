import { useEffect } from 'react';
import type { Actions } from '../actions';
import type { State } from '../state/types';
import { Av, colOf, mmss } from './avatar';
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
  const off = st.link !== 'live';
  return (
    <div className="alertbg" role="alertdialog" aria-modal="true" aria-label="New client request">
      <div className="acard" style={{ ['--cc' as string]: colOf(offer.clientName) }}>
        <div className="top"><span>New paid session</span>{st.offers.length > 1 && <span className="more">+{st.offers.length - 1} more waiting</span>}</div>
        <div className="bigring" style={{ ['--p' as string]: Math.min(100, (left / 45000) * 100) }}><Av name={offer.clientName} size={96} /></div>
        <h2>{offer.clientName}</h2>
        {offer.clientHint && <blockquote>“{offer.clientHint}”</blockquote>}
        <div className="cd">Accept within <span className="mono">{mmss(left)}</span></div>
        <div className="btns"><button className="btn accent big" autoFocus disabled={off} onClick={() => void actions.claim(offer.sessionId)}>Accept and start</button></div>
        <p className="small muted" style={{ margin: 0 }}>{off ? 'Connection is not live, so accepting is paused.' : 'Press Enter to accept.'}</p>
      </div>
    </div>
  );
}
