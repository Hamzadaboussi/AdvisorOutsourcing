import { useEffect } from 'react';
import type { Store } from '../state/store';
import type { State } from '../state/types';

export function Toasts({ st, store }: { st: State; store: Store }) {
  const t = st.toasts[st.toasts.length - 1];
  useEffect(() => {
    const timers = st.toasts.map((x) => setTimeout(() => store.dispatch({ type: 'dismissToast', id: x.id }), 4000));
    return () => timers.forEach(clearTimeout);
  }, [st.toasts, store]);
  return <div id="toast" className={t ? 'on' : ''} role="status" aria-live="polite">{t?.text ?? ''}</div>;
}
