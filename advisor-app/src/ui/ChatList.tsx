import { RowsSkeleton } from './Skel';
import { useMemo } from 'react';
import { ranked } from '../state/reducer';
import type { HistClient } from '../net/backend';
import type { State } from '../state/types';
import { Av, hhmm, histDate, mmss } from './avatar';
import { useNow } from './hooks';
import { Ic } from './icons';

export function SearchBox({ q, setQ }: { q: string; setQ: (v: string) => void }) {
  return <input className="search" type="search" placeholder="Search clients" aria-label="Search clients" value={q} onChange={(e) => setQ(e.target.value)} />;
}

/** Live chats first (longest wait on top), then closed chats that still need a note. */
export function LiveList({ st, openId, select, q, setQ }: { st: State; openId: string | null; select: (id: string) => void; q: string; setQ: (v: string) => void }) {
  const now = useNow(1000) + st.clockOffsetMs;
  const all = useMemo(() => ranked(st), [st]);
  const hit = (n: string) => !q || n.toLowerCase().includes(q.toLowerCase());
  const live = all.filter((s) => s.state === 'ACTIVE' && hit(s.clientName));
  const done = all.filter((s) => s.state !== 'ACTIVE' && hit(s.clientName));
  const offers = st.offers.filter((o) => hit(o.clientName));
  const row = (s: (typeof all)[number]) => {
    const last = [...s.messages].reverse().find((m) => m.dir !== 'sys');
    const l = s.messages[s.messages.length - 1];
    const waitingSince = s.state === 'ACTIVE' && l?.dir === 'in' ? Date.parse(l.ts) : 0;
    return (
      <button key={s.id} className={`row${openId === s.id ? ' on' : ''}`} onClick={() => select(s.id)}>
        <Av name={s.clientName} size={48} mk={s.market} />
        <span><b>{s.clientName}</b><span className={`sn${s.typing ? ' ty' : ''}`}>{s.typing ? 'typing…' : last ? (last.dir === 'out' ? 'You: ' : '') + last.text : ''}</span></span>
        <span className="tm"><span>{last ? hhmm(last.ts) : ''}</span>{s.state !== 'ACTIVE' ? <span className="pill">Write your note</span> : waitingSince ? <span className="pill wait">{mmss(now - waitingSince)}</span> : <span className="pill">Replied</span>}</span>
      </button>
    );
  };
  return (
    <>
      <SearchBox q={q} setQ={setQ} />
      {offers.length > 0 && <><div className="lab"><span>Waiting for you</span><span>{offers.length}</span></div>
        <div className="lst">{offers.map((o) => (
          <div className="row offer" key={o.sessionId}><Av name={o.clientName} size={48} mk={o.market} /><span><b>{o.clientName}</b><span className="sn">New paid session · accept in {mmss(Date.parse(o.offerExpiresAt) - now)}</span></span><span className="pill wait">New</span></div>
        ))}</div></>}
      <div className="lab"><span>Live · longest wait first</span><span>{live.length}</span></div>
      <div className="lst">
        {live.map(row)}
        {!live.length && <div className="empty"><Ic n="chat" /><h3>Nobody is waiting</h3><p>{st.presence === 'ONLINE' ? 'You are online. Requests appear as full-screen alerts.' : 'Go online to start receiving requests.'}</p></div>}
      </div>
      {done.length > 0 && <><div className="lab"><span>Closed · write your note</span><span>{done.length}</span></div><div className="lst">{done.map(row)}</div></>}
    </>
  );
}

export function HistList({ history, q, setQ, openHist, cid, loading }: { loading?: boolean; history: HistClient[]; q: string; setQ: (v: string) => void; openHist: (c: string) => void; cid?: string | null }) {
  const hist = history.filter((h) => !q || h.client.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <SearchBox q={q} setQ={setQ} />
      <div className="lab"><span>History</span><span>{hist.length}</span></div>
      <div className="lst">
        {loading && <RowsSkeleton />}
        {!loading && hist.map((h) => {
          const last = h.sessions[0];
          return (
            <button key={h.client} className={`row${cid === h.client ? ' on' : ''}`} onClick={() => openHist(h.client)}>
              <Av name={h.client} size={48} mk={h.market} />
              <span><b>{h.client}</b><span className="sn">{h.sessions.length} session{h.sessions.length > 1 ? 's' : ''} · {last.note || 'No note'}</span></span>
              <span className="tm"><span>{histDate(last.startedAt)}</span></span>
            </button>
          );
        })}
        {!loading && !hist.length && <div className="empty"><Ic n="hist" /><h3>No sessions yet</h3><p>Finished sessions and your notes show up here.</p></div>}
      </div>
    </>
  );
}
