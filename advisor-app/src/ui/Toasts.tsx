import { useEffect } from 'react';
import type { Store } from '../state/store';
import type { State } from '../state/types';

export function Toasts({ st, store }: { st: State; store: Store }) {
  useEffect(() => {
    const timers = st.toasts.map((t) => setTimeout(() => store.dispatch({ type: 'dismissToast', id: t.id }), 5000));
    return () => timers.forEach(clearTimeout);
  }, [st.toasts, store]);
  return <div className="toasts">{st.toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}</div>;
}
