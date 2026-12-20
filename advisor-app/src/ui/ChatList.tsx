import { useMemo } from 'react';
import { ranked } from '../state/reducer';
import type { State } from '../state/types';
import { fmtClock, useNow } from './hooks';

export function ChatList({ st, select }: { st: State; select: (id: string) => void }) {
  const now = useNow(1000) + st.clockOffsetMs;
  const list = useMemo(() => ranked(st), [st]);
  if (!list.length) return <div className="empty">{st.presence === 'ONLINE' ? 'Waiting for a client…' : 'Go online to receive requests.'}</div>;
  return (
    <div className="chatlist">
      {list.map((s) => {
        const last = [...s.messages].reverse().find((m) => m.dir !== 'sys');
        const waiting = last?.dir === 'in';
        const left = Date.parse(s.endAt) - now;
        return (
          <button key={s.id} className={`chatrow ${st.selected === s.id ? 'sel' : ''}`} onClick={() => select(s.id)}>
            <span className={`avatar c${s.clientName.charCodeAt(0) % 6}`}>{s.clientName[0]}</span>
            <span className="cr-main">
              <span className="cr-top"><b>{s.clientName}</b>{s.state === 'ACTIVE' ? <span className={`clock ${left < 30000 ? 'red' : left < 60000 ? 'amber' : ''}`}>{fmtClock(left)}</span> : <span className="tag">closed</span>}</span>
              <span className="cr-last">{s.typing ? 'typing…' : last ? (last.dir === 'out' ? 'You: ' : '') + last.text : 'No messages yet'}</span>
            </span>
            {waiting && s.state === 'ACTIVE' && <span className="wait" title="The client is waiting for you" />}
          </button>
        );
      })}
    </div>
  );
}
