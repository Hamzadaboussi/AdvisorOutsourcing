import { useCallback, useEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import type { AIProvider, CoachOutput } from '../ai/provider';
import { turnsOf } from '../ai/provider';
import type { Sess, State } from '../state/types';

const COACH_REFRESH_MS = 30_000;

export function SidePanel({ st, s, actions, ai, onUse, onClose }: {
  st: State; s: Sess; actions: Actions; ai: AIProvider; onUse: (lines: string[]) => void; onClose: () => void;
}) {
  const [tab, setTab] = useState<'coach' | 'studio'>('coach');
  return (
    <aside className="drawer" aria-label="AI studio">
      <header><div><strong>AI studio</strong><span className="small muted">{ai.name}</span></div><button className="x" onClick={onClose} aria-label="Close">×</button></header>
      <div className="dtabs">
        <button className={tab === 'coach' ? 'on' : ''} onClick={() => setTab('coach')}>Coach</button>
        <button className={tab === 'studio' ? 'on' : ''} onClick={() => setTab('studio')}>Studio</button>
      </div>
      <div className="dscroll">
        {tab === 'coach' ? <Coach st={st} s={s} ai={ai} onUse={onUse} /> : <Studio st={st} s={s} actions={actions} ai={ai} onUse={onUse} />}
      </div>
    </aside>
  );
}

function Coach({ st, s, ai, onUse }: { st: State; s: Sess; ai: AIProvider; onUse: (l: string[]) => void }) {
  const [out, setOut] = useState<CoachOutput | null>(null);
  const [busy, setBusy] = useState(false);
  const [readAt, setReadAt] = useState(0);
  const seen = useRef(0);
  const count = s.messages.filter((m) => m.dir !== 'sys').length;

  const read = useCallback(async () => {
    setBusy(true);
    try {
      const left = Math.max(0, Math.round((Date.parse(s.endAt) - Date.now() - st.clockOffsetMs) / 1000));
      setOut(await ai.coach({ clientName: s.clientName, turns: turnsOf(s.messages), instructions: st.instructions.coach?.content ?? '', secondsLeft: left }));
      seen.current = count;
      setReadAt(Date.now());
    } finally { setBusy(false); }
  }, [ai, s, st.instructions, st.clockOffsetMs, count]);

  // read when the chat opens, then 30 seconds after the last new message (never after every line)
  useEffect(() => { void read(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [s.id]);
  useEffect(() => {
    if (count === seen.current) return;
    const t = setTimeout(() => void read(), COACH_REFRESH_MS);
    return () => clearTimeout(t);
  }, [count, read]);

  const stale = count !== seen.current;
  return (
    <div className="panel">
      <div className="panel-bar">
        <span className="muted small">{stale ? 'New messages since the last read' : readAt ? 'Up to date' : 'Reading…'}</span>
        <button className="btn" onClick={() => void read()} disabled={busy}>{busy ? 'Reading…' : 'Refresh'}</button>
      </div>
      {!out ? <div className="empty">Reading the conversation…</div> : (
        <>
          <section className="card">
            <h4>Plan <span className="tag">{out.stage}</span></h4>
            <p>{out.plan}</p>
            <p className="muted small">Client feels: {out.mood}</p>
          </section>
          <section className="card accent">
            <h4>Say now</h4>
            {out.short.map((l, i) => <p key={i} className="say">{l}</p>)}
            <p className="say hook">{out.hook}</p>
            <button className="btn ai" onClick={() => onUse([...out.short, out.hook])}>Use this</button>
          </section>
          <section className="card">
            <h4>Keep it going</h4>
            <ul>{out.ideas.map((x) => <li key={x}>{x}</li>)}</ul>
          </section>
          <section className="card">
            <h4>Cards you can use</h4>
            {out.tarot.map((c) => (
              <div key={c.card} className="tarot">
                <div><b>{c.card}</b><div className="muted small">{c.line}</div></div>
                <button className="btn" onClick={() => onUse([`i pulled ${c.card.toLowerCase()}`, c.line])}>Use</button>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

function Studio({ st, s, actions, ai, onUse }: { st: State; s: Sess; actions: Actions; ai: AIProvider; onUse: (l: string[]) => void }) {
  const [idea, setIdea] = useState('');
  const [lines, setLines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);
  const stop = useRef({ stopped: false });
  const closed = s.state !== 'ACTIVE';

  const make = async () => {
    setBusy(true);
    try { setLines(await ai.studio({ clientName: s.clientName, turns: turnsOf(s.messages), idea, instructions: st.instructions.studio?.content ?? '' })); }
    finally { setBusy(false); }
  };
  const run = async () => {
    stop.current = { stopped: false };
    await actions.sendMany(s.id, lines, stop.current, setLeft);
    setLines([]); setIdea('');
  };

  return (
    <div className="panel">
      <label className="small muted">What do you want to say?
        <textarea value={idea} rows={4} onChange={(e) => setIdea(e.target.value)} placeholder="Rough idea, in your own words. The studio turns it into short messages." />
      </label>
      <button className="btn ai" disabled={!idea.trim() || busy} onClick={() => void make()}>{busy ? 'Writing…' : 'Write it'}</button>
      {lines.length > 0 && (
        <section className="card">
          <h4>{lines.length} messages</h4>
          {lines.map((l, i) => <input key={i} className="lineedit" value={l} onChange={(e) => setLines(lines.map((x, j) => (j === i ? e.target.value : x)))} />)}
          <div className="row">
            <button className="btn brand" disabled={closed || left > 0} onClick={() => void run()}>Send as {lines.length} messages</button>
            <button className="btn" onClick={() => onUse(lines)}>Put in composer</button>
            {left > 0 && <button className="btn accent" onClick={() => { stop.current.stopped = true; }}>Stop ({left} left)</button>}
          </div>
        </section>
      )}
    </div>
  );
}
