import { useEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import type { Sess, State } from '../state/types';
import { fmtClock, useNow } from './hooks';

const MOODS = ['calm', 'anxious', 'sad', 'angry', 'hopeful', 'skeptical'];

export function ChatPane({ st, s, actions, draft, setDraft }: {
  st: State; s: Sess; actions: Actions; draft: string; setDraft: (v: string) => void;
}) {
  const now = useNow(250) + st.clockOffsetMs;
  const left = Date.parse(s.endAt) - now;
  const closed = s.state !== 'ACTIVE';
  const endRef = useRef<HTMLDivElement>(null);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [note, setNote] = useState('');
  const [mood, setMood] = useState('calm');

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [s.messages.length, s.typing]);
  useEffect(() => () => { if (idle.current) clearTimeout(idle.current); }, []);

  const onType = (v: string) => {
    setDraft(v);
    actions.typing(s.id, v.length > 0);
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => actions.typing(s.id, false), 2500);
  };

  const submit = async () => {
    const parts = draft.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length || closed) return;
    setDraft('');
    actions.typing(s.id, false);
    for (const p of parts) await actions.send(s.id, p);
  };

  return (
    <section className="chat">
      <header className="chat-head">
        <span className={`avatar c${s.clientName.charCodeAt(0) % 6}`}>{s.clientName[0]}</span>
        <div className="grow">
          <b>{s.clientName}</b>
          <div className="muted small">{s.typing ? 'typing…' : closed ? 'Session closed' : 'In session'}</div>
        </div>
        <div className={`bigclock ${closed ? 'done' : left < 30000 ? 'red' : left < 60000 ? 'amber' : ''}`} aria-label="Time left">
          {closed ? 'Closed' : fmtClock(left)}
        </div>
        {!closed && <button className="danger" onClick={() => { if (window.confirm('End this session now?')) void actions.hangUp(s.id); }}>End</button>}
      </header>

      <div className="thread">
        {s.messages.map((m) =>
          m.dir === 'sys' ? <div key={m.id} className="sysline">{m.text}</div> : (
            <div key={m.id} className={`bubble ${m.dir === 'out' ? 'out' : 'in'} ${m.pending ? 'pending' : ''} ${m.status === 'FAILED' || m.status === 'LOST' ? 'failed' : ''}`}>
              {m.text}
              {m.dir === 'out' && <span className="state">{m.status === 'FAILED' ? 'not sent' : m.status === 'LOST' ? 'not on the marketplace' : m.pending || m.status === 'QUEUED' ? 'held' : '✓'}</span>}
              {m.reason && <div className="why">{m.reason}</div>}
            </div>
          ))}
        {s.typing && <div className="bubble in typing"><i /><i /><i /></div>}
        <div ref={endRef} />
      </div>

      {st.channel !== 'LIVE' && !closed && <div className="notice warn">The marketplace connection is {st.channel === 'DOWN' ? 'down' : 'unstable'}. What you write is held and sent in order when it is back.</div>}

      {closed ? (
        <div className="notebox">
          <div className="grow">
            <label>Write your note to finish
              <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What the client needed, what you said, what to follow up…" />
            </label>
            <div className="moods">{MOODS.map((m) => <button key={m} className={mood === m ? 'on' : ''} onClick={() => setMood(m)}>{m}</button>)}</div>
          </div>
          <button className="primary" disabled={!note.trim()} onClick={() => void actions.saveNote(s.id, note.trim(), mood)}>Save note and finish</button>
        </div>
      ) : (
        <div className="composer">
          <textarea
            value={draft} rows={2}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
            placeholder="Write a message. Enter sends, a blank line starts a new message."
          />
          <button className="primary" onClick={() => void submit()} disabled={!draft.trim()}>Send</button>
        </div>
      )}
    </section>
  );
}
