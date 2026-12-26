import type { ReactNode } from 'react';

const P: Record<string, ReactNode> = {
  home: <path d="M4 11.5L12 4l8 7.5V20h-5.5v-5h-5v5H4Z" />,
  chat: <path d="M4 5h16v11H11l-5 4v-4H4Z" />,
  power: <path d="M12 3v8M6.6 6.6a8 8 0 1 0 10.8 0" />,
  hist: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  user: <><circle cx="12" cy="8.5" r="4.2" /><path d="M4 20.5q1-6.5 8-6.5t8 6.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  back: <path d="M14.5 5.5L8 12l6.5 6.5" />,
  chev: <path d="M9.5 5.5L16 12l-6.5 6.5" />,
  down: <path d="M5.5 9.5L12 16l6.5-6.5" />,
  spark: <path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />,
  card: <><rect x="6.5" y="3" width="11" height="18" rx="2" /><path d="M12 8l1.2 3 3 1-3 1-1.2 3-1.2-3-3-1 3-1z" /></>,
  smile: <><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8M9 9.8v.1M15 9.8v.1" /></>,
  file: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 12h5M10 16h5" /></>,
  flag: <path d="M6 21V4M6 5h11l-2 4 2 4H6" />,
  bolt: <path d="M13 2L5 14h6l-1 8 8-12h-6z" />,
  tpl: <path d="M5 6h14M5 12h14M5 18h9" />,
  coach: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5M12 16v.1" /></>,
  sliders: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />,
  out: <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.700l1-1" />,
};

export function Ic({ n, className = '' }: { n: keyof typeof P | string; className?: string }) {
  return <svg className={`ic ${className}`} viewBox="0 0 24 24" aria-hidden="true">{P[n]}</svg>;
}

/** Ten-or-so minute marks around a portrait: one gold mark is one minute left in the pack. */
export function MarkRing({ left, total, children, className }: { left: number; total: number; children: ReactNode; className: string }) {
  const n = Math.max(4, Math.min(12, Math.ceil(total / 60000)));
  const lit = Math.max(0, Math.ceil(left / 60000));
  const marks = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const f = (r: number) => [(50 + r * Math.cos(a)).toFixed(1), (50 + r * Math.sin(a)).toFixed(1)];
    const [x1, y1] = f(39), [x2, y2] = f(47);
    return <line key={i} className={i < lit ? 'on' : ''} x1={x1} y1={y1} x2={x2} y2={y2} />;
  });
  return <span className={className}><svg className="m" viewBox="0 0 100 100" aria-hidden="true">{marks}</svg>{children}</span>;
}

import { useEffect, useState } from 'react';

export function useMedia(q: string): boolean {
  const get = () => (typeof matchMedia === 'undefined' ? false : matchMedia(q).matches);
  const [v, setV] = useState<boolean>(get);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const m = matchMedia(q), fn = () => setV(m.matches);
    m.addEventListener('change', fn);
    return () => m.removeEventListener('change', fn);
  }, [q]);
  return v;
}
