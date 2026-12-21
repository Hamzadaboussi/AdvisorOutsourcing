import { useState } from 'react';
import { loadFile } from '../ai/clientfile';
import type { ClientFile } from '../ai/clientfile';
import type { HistClient } from '../net/backend';
import type { Sess } from '../state/types';
import { Av, colOf, hhmm, mmss } from './avatar';
import { FileTab } from './Drawer';

export const histDate = (iso: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso), n = new Date();
  if (d.toDateString() === n.toDateString()) return 'Today';
  const y = new Date(n.getTime() - 864e5);
  return d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export function History({ h, advisorId, onBack }: { h: HistClient; advisorId: string; onBack: () => void }) {
  const [file, setFile] = useState<ClientFile>(() => loadFile(advisorId, h.client));
  const [dock, setDock] = useState(false);
  const stub = { clientName: h.client, messages: [] } as unknown as Sess;
  return (
    <article className={`pane${dock ? ' dock' : ''}`} style={{ ['--cc' as string]: colOf(h.client) }}>
      <header className="ph">
        <button className="back" onClick={onBack} aria-label="Back to chats">‹</button>
        <Av name={h.client} size={40} />
        <div className="who"><strong>{h.client}</strong><span className="sub">{h.sessions.length} closed session{h.sessions.length > 1 ? 's' : ''}</span></div>
        <span className="grow" />
        <button className={`btn${dock ? ' ai' : ''}`} onClick={() => setDock(!dock)}>{dock ? 'Hide client file' : 'Client file'}</button>
      </header>
      <div className="msgs">
        {[...h.sessions].reverse().map((x) => (
          <div key={x.id}>
            <div className="sep">{histDate(x.startedAt)} · {mmss(x.durSec * 1000)} · {x.note || 'No note'}</div>
            {x.messages.map((m, i) => {
              const nx = x.messages[i + 1];
              return <div key={i} className={`b ${m.dir === 'in' ? 'in' : 'out'}${!nx || nx.dir !== m.dir ? ' tail' : ''}`}><span className="tx">{m.text}</span><span className="mt">{hhmm(m.ts)}</span></div>;
            })}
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
