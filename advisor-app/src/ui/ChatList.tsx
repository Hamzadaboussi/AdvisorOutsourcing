import { useMemo } from 'react';
import { ranked } from '../state/reducer';
import type { HistClient, Stats } from '../net/backend';
import type { State } from '../state/types';
import { histDate } from './History';
import { Av, colOf, hhmm, mmss } from './avatar';
import { useNow } from './hooks';

export function ChatList({ st, select, q, view, goDash, history, openHist, stats }: { st: State; select: (id: string) => void; q: string; view: { type: string; cid?: string; id?: string }; goDash: () => void; history: HistClient[]; openHist: (c: string) => void; stats: Stats | null }) {
  const now = useNow(1000) + st.clockOffsetMs;
  const all = useMemo(() => ranked(st), [st]);
  const hit = (n: string) => !q || n.toLowerCase().includes(q.toLowerCase());
  const hist = history.filter((h) => hit(h.client));
  const ar = stats?.today.avgReplySec;
  const live = all.filter((s) => s.state === 'ACTIVE' && hit(s.clientName));
  const done = all.filter((s) => s.state !== 'ACTIVE' && hit(s.clientName));
  const offers = st.offers.filter((o) => hit(o.clientName));
  const row = (s: (typeof all)[number], i: number | null) => {
    const last = [...s.messages].reverse().find((m) => m.dir !== 'sys');
    const waitingSince = (() => { const l = s.messages[s.messages.length - 1]; return s.state === 'ACTIVE' && l?.dir === 'in' ? Date.parse(l.ts) : 0; })();
    return (
      <button key={s.id} className={`li cl${st.selected === s.id && view.type === 'session' ? ' on' : ''}`} style={{ ['--cc' as string]: colOf(s.clientName) }} onClick={() => select(s.id)}>
        {i !== null && <span className={`rk${i === 0 && waitingSince ? ' first' : ''}`}>{i + 1}</span>}
        <Av name={s.clientName} size={46} mk={s.market} />
        <div className="body">
          <div className="r1"><strong>{s.clientName}</strong><span className="time">{last ? hhmm(last.ts) : ''}</span></div>
          <div className="r2"><span className={`sn${s.typing ? ' ty' : ''}`}>{s.typing ? <>typing<span className="tdots"><i /><i /><i /></span></> : last ? (last.dir === 'out' ? 'You: ' : '') + last.text : ''}</span></div>
          <div className="r3">{s.state !== 'ACTIVE' ? <span className="okk">Closed · write your note</span> : waitingSince ? <span className="wait">Waiting for you · {mmss(now - waitingSince)}</span> : <span className="okk">Replied</span>}</div>
        </div>
      </button>
    );
  };
  return (
    <div id="list">
      <button className={`li dashrow${view.type === 'dash' ? ' on' : ''}`} onClick={goDash}><span className="ico"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 20V11M12 20V4M19 20v-6" /></svg></span>
        <div className="body"><div className="r1"><strong>Dashboard</strong></div><div className="r2"><span className="sn">Today: {stats?.today.sessions ?? 0} session{stats?.today.sessions === 1 ? '' : 's'} · avg reply {ar === undefined || ar === '' ? 'none yet' : mmss(ar * 1000)}</span></div></div></button>
      {offers.length > 0 && <div className="lab"><span>Waiting for you</span><span>{offers.length}</span></div>}
      {offers.map((o) => (
        <div className="inc" key={o.sessionId}>
          <div className="ring" style={{ ['--p' as string]: Math.max(0, ((Date.parse(o.offerExpiresAt) - now) / 45000) * 100) }}><Av name={o.clientName} size={46} mk={o.market} /></div>
          <div className="body"><div className="r1"><strong>{o.clientName}</strong></div><p className="q">New paid session · accept in <span className="mono">{mmss(Date.parse(o.offerExpiresAt) - now)}</span></p></div>
        </div>
      ))}
      <div className="lab"><span>Live · longest wait first</span><span>{live.length}</span></div>
      {!live.length && <p className="emp">No active chats. {st.presence === 'ONLINE' ? 'You are online. Requests appear as full-screen alerts.' : 'Go online to start receiving requests.'}</p>}
      {live.map((s, i) => row(s, i))}
      {done.length > 0 && <div className="lab"><span>Closed · write your note</span><span>{done.length}</span></div>}
      {done.map((s) => row(s, null))}
      <div className="lab"><span>History</span><span>{hist.length}</span></div>
      {hist.map((h) => {
        const last = h.sessions[0];
        return (
          <button key={h.client} className={`li${view.type === 'history' && view.cid === h.client ? ' on' : ''}`} style={{ paddingLeft: 14 }} onClick={() => openHist(h.client)}>
            <Av name={h.client} size={46} mk={h.market} />
            <div className="body"><div className="r1"><strong>{h.client}</strong><span className="time">{histDate(last.startedAt)}</span></div>
              <div className="r2"><span className="sn">{h.sessions.length} session{h.sessions.length > 1 ? 's' : ''} · {last.note || 'No note'}</span></div></div>
          </button>
        );
      })}
    </div>
  );
}
