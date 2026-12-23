import { useEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import { emptyFile } from '../ai/clientfile';
import type { ClientFile } from '../ai/clientfile';
import type { HistClient } from '../net/backend';
import type { Sess } from '../state/types';
import { Av, colOf, hhmm, mmss } from './avatar';
import { FileTab } from './Drawer';
import { SessionSummary } from './Summary';

export const histDate = (iso: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso), n = new Date();
  if (d.toDateString() === n.toDateString()) return 'Today';
  const y = new Date(n.getTime() - 864e5);
  return d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export function History({ h, advisorId, actions, onBack }: { h: HistClient; advisorId: string; actions: Actions; onBack: () => void }) {
  const [file, setFileState] = useState<ClientFile>(emptyFile);
  const saveT = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { void actions.backend.clientFile(h.client).then(setFileState).catch(() => {}); }, [actions, h.client]);
  const setFile = (f: ClientFile) => { setFileState(f); if (saveT.current) clearTimeout(saveT.current); saveT.current = setTimeout(() => void actions.backend.saveClientFile(h.client, f).catch(() => {}), 600); };
  const [dock, setDock] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (listRef.current) listRef.current.scrollTop = 0; }, [h.client, h.sessions.length]); // the newest session is first: open on it
  const newestFirst = [...h.sessions].sort((a, b) => Date.parse(b.startedAt ?? '') - Date.parse(a.startedAt ?? ''));
  const stub = { clientName: h.client, messages: [] } as unknown as Sess;
  return (
    <article className={`pane${dock ? ' dock' : ''}`} style={{ ['--cc' as string]: colOf(h.client) }}>
      <header className="ph">
        <button className="back" onClick={onBack} aria-label="Back to chats">‹</button>
        <Av name={h.client} size={40} mk={h.market} />
        <div className="who"><strong>{h.client}</strong><span className="sub">{h.sessions.length} closed session{h.sessions.length > 1 ? 's' : ''}</span></div>
        <span className="grow" />
        <button className={`btn${dock ? ' ai' : ''}`} onClick={() => setDock(!dock)}>{dock ? 'Hide client file' : 'Client file'}</button>
      </header>
      <div className="msgs" ref={listRef}>
        {newestFirst.map((x) => (
          <div key={x.id} className="hsess">
            <div className="hdate">{histDate(x.startedAt)}{x.startedAt ? ` · ${hhmm(x.startedAt)}` : ''}</div>
            {x.messages.length === 0 && <p className="small muted histnote">No messages were recorded for this session.</p>}
            {x.messages.map((m, i) => {
              const nx = x.messages[i + 1];
              return <div key={i} className={`b ${m.dir === 'in' ? 'in' : 'out'}${!nx || nx.dir !== m.dir ? ' tail' : ''}`}><span className="tx">{m.text}</span><span className="mt">{hhmm(m.ts)}</span></div>;
            })}
            <SessionSummary name={h.client.split(' ')[0]} messages={x.messages} durSec={x.durSec} mood={x.mood} note={x.note}
              facts={x.id === newestFirst[0]?.id ? file.facts : []} told={[]} reminder="" />
          </div>
        ))}
      </div>
      {dock && (
        <aside className="drawer" aria-label="Client file">
          <header><Av name={h.client} size={34} /><div><strong>{h.client}</strong><span className="small muted">Client file</span></div><button className="x" onClick={() => setDock(false)} aria-label="Close file">×</button></header>
          <FileTab s={stub} advisorId={advisorId} file={file} setFile={setFile} />
        </aside>
      )}
    </article>
  );
}
