import type { ReactNode } from 'react';
import type { Msg } from '../state/types';
import { Av, Ticks, hhmm } from './avatar';

type Item = { dir: string; text: string; ts: string } & Partial<Pick<Msg, 'id' | 'status' | 'pending' | 'reason'>>;

/** Messages in groups: same sender, same minute-ish block, one avatar, one time. Notices stand alone. */
export function Thread({ items, name }: { items: Item[]; name: string }) {
  const out: ReactNode[] = [];
  let i = 0;
  while (i < items.length) {
    const m = items[i];
    if (m.dir === 'sys') { out.push(<div key={m.id ?? `s${i}`} className="sys">{m.text}</div>); i++; continue; }
    let j = i;
    const rows: Item[] = [];
    while (j < items.length && items[j].dir === m.dir) { rows.push(items[j]); j++; }
    const last = rows[rows.length - 1];
    const bad = rows.some((r) => r.status === 'FAILED' || r.status === 'LOST');
    const held = !bad && rows.some((r) => r.pending || r.status === 'QUEUED');
    const lost = rows.some((r) => r.status === 'LOST');
    out.push(
      <div key={m.id ?? `g${i}`} className={`gr ${m.dir === 'in' ? 'in' : 'out'}`}>
        {m.dir === 'in' && <Av name={name} size={30} />}
        <div className="gs">
          {rows.map((r, k) => <div key={r.id ?? k} className={`m${r.status === 'FAILED' || r.status === 'LOST' ? ' bad' : ''}`}>{r.text}</div>)}
        </div>
        <time>{hhmm(last.ts)}
          {m.dir === 'out' && (bad ? <span className="st bad"> · {lost ? 'not on the marketplace' : 'not sent'}</span> : held ? <span className="st held"> · held <Ticks st="sending" /></span> : last.id ? <Ticks st="sent" /> : null)}
        </time>
        {rows.map((r) => r.reason ? <div key={'w' + (r.id ?? r.ts)} className="why">{r.reason}</div> : null)}
      </div>,
    );
    i = j;
  }
  return <>{out}</>;
}
