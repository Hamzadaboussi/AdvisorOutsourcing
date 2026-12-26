import { useEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import { emptyFile } from '../ai/clientfile';
import type { ClientFile } from '../ai/clientfile';
import type { HistClient } from '../net/backend';
import type { Sess } from '../state/types';
import { Av, hhmm, histDate } from './avatar';
import { FileTab } from './Drawer';
import { Ic } from './icons';
import { Sheet } from './Sheet';
import { SessionSummary } from './Summary';
import { Thread } from './Thread';

/** Every closed session with one client, newest first, read-only. */
export function History({ h, advisorId, actions, onBack }: { h: HistClient; advisorId: string; actions: Actions; onBack: () => void }) {
  const [file, setFileState] = useState<ClientFile>(emptyFile);
  const saveT = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { void actions.backend.clientFile(h.client).then(setFileState).catch(() => {}); }, [actions, h.client]);
  const setFile = (f: ClientFile) => { setFileState(f); if (saveT.current) clearTimeout(saveT.current); saveT.current = setTimeout(() => void actions.backend.saveClientFile(h.client, f).catch(() => {}), 600); };
  const [dock, setDock] = useState(false);
  const newestFirst = [...h.sessions].sort((a, b) => Date.parse(b.startedAt ?? '') - Date.parse(a.startedAt ?? ''));
  const stub = { clientName: h.client, messages: [] } as unknown as Sess;
  return (
    <div className="page hv">
      <div className="in" style={{ maxWidth: 720 }}>
        <div className="hvh">
          <button className="btn alt sm" onClick={onBack}><Ic n="back" />History</button>
          <Av name={h.client} size={44} mk={h.market} />
          <div><h2>{h.client}</h2><span className="muted small">{h.sessions.length} closed session{h.sessions.length > 1 ? 's' : ''} · read-only</span></div>
          <span className="grow" />
          <button className="btn alt sm" onClick={() => setDock(true)}><Ic n="file" />Client file</button>
        </div>
        {newestFirst.map((x) => (
          <section key={x.id} className="hsess">
            <div className="sec"><h2>{histDate(x.startedAt)}{x.startedAt ? ` · ${hhmm(x.startedAt)}` : ''}</h2></div>
            <div className="log flat">
              {x.messages.length === 0 && <p className="small muted">No messages were recorded for this session.</p>}
              <Thread items={x.messages} name={h.client} />
            </div>
            <SessionSummary name={h.client.split(' ')[0]} messages={x.messages} durSec={x.durSec} mood={x.mood} note={x.note}
              facts={x.id === newestFirst[0]?.id ? file.facts : []} told={[]} reminder="" />
          </section>
        ))}
      </div>
      {dock && <Sheet title={h.client} onClose={() => setDock(false)} tall><FileTab s={stub} advisorId={advisorId} file={file} setFile={setFile} /></Sheet>}
    </div>
  );
}
