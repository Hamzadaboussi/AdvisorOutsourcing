import { useEffect } from 'react';
import type { ReactNode } from 'react';

/** A bottom sheet on a phone, a centred card on a computer. */
export function Sheet({ title, onClose, children, tall, label }: { title: ReactNode; onClose: () => void; children: ReactNode; tall?: boolean; label?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`sheet${tall ? ' tall' : ''}`} role="dialog" aria-modal="true" aria-label={label ?? (typeof title === 'string' ? title : 'Panel')}>
        <header><h2>{title}</h2><button className="x" onClick={onClose} aria-label="Close">×</button></header>
        <div className="sb">{children}</div>
      </div>
    </div>
  );
}
