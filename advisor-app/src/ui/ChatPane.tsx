import { useEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import type { AIProvider } from '../ai/provider';
import type { Msg, Sess, State } from '../state/types';
import { Av, HANG, SENDI, SPARK, Ticks, colOf, hhmm, mmss } from './avatar';
import { useNow } from './hooks';
import { Drawer } from './Drawer';
import type { Tab } from './Drawer';
import { loadFile } from '../ai/clientfile';
import type { ClientFile } from '../ai/clientfile';
import { STAGES } from '../ai/coach';
import { useCoach, useStudio } from '../ai/useAssist';

const MOODS = ['calm', 'anxious', 'sad', 'angry', 'hopeful', 'skeptical'];

function Bubble({ m, tail }: { m: Msg; tail: boolean }) {
  const inn = m.dir === 'in';
  const bad = m.status === 'FAILED' || m.status === 'LOST';
  const held = !bad && (m.pending || m.status === 'QUEUED');
  return (
    <div className={`b ${inn ? 'in' : 'out'}${tail ? ' tail' : ''}${bad ? ' bad' : ''}`}>
      <span className="tx">{m.text}</span>
      <span className="mt">{hhmm(m.ts)}
        {!inn && (bad ? <span className="st bad">{m.status === 'LOST' ? 'not on the marketplace' : 'not sent'}</span> : held ? <><span className="st held">held</span><Ticks st="sending" /></> : <Ticks st="sent" />)}
      </span>
      {m.reason && <div className="why">{m.reason}</div>}
    </div>
  );
}

export function ChatPane({ st, s, actions, draft, setDraft, ai, onBack }: {
  st: State; s: Sess; actions: Actions; draft: string; setDraft: (v: string) => void; ai: AIProvider; onBack: () => void;
}) {
  const now = useNow(250) + st.clockOffsetMs;
  const left = Date.parse(s.endAt) - now;
  const closed = s.state !== 'ACTIVE';
  const off = st.link !== 'live' || closed;
  const endRef = useRef<HTMLDivElement>(null);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [note, setNote] = useState('');
  const [mood, setMood] = useState('calm');
  const [ending, setEnding] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [tab, setTab] = useState<Tab>('coach');
  const advisorId = st.me?.id ?? 'me';
  const [file, setFile] = useState<ClientFile>(() => loadFile(advisorId, s.clientName));
  const coach = useCoach(st, s, actions, ai, file, '');
  const studio = useStudio(st, s, actions, ai, file, '', coach.out);
  const open = (t: Tab) => { setTab(t); setDrawer(true); };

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
    if (!parts.length || off) return;
    setDraft('');
    actions.typing(s.id, false);
    for (const p of parts) await actions.send(s.id, p);
  };

  const thread = s.messages.filter((m) => m.dir !== 'sys');
  const items = s.messages;
  const first = s.clientName.split(' ')[0];
  const pres = s.typing ? { k: 'ty', t: 'typing…' } : closed ? { k: 'off', t: 'Session closed' } : { k: 'on', t: 'In session' };

  return (
    <article className={`pane${drawer ? ' dock' : ''}`} style={{ ['--cc' as string]: colOf(s.clientName) }}>
      <header className="ph">
        <button className="back" onClick={onBack} aria-label="Back to chats">‹</button>
        <button className="idbtn" onClick={() => open('file')} aria-label={`Open client file for ${s.clientName}`}>
          <Av name={s.clientName} size={40} />
          <span className="who"><strong>{s.clientName}</strong><span className={`sub${s.typing ? ' ty' : ''}`}>{pres.t}</span></span>
        </button>
        <span className="grow" />
        {!closed && <button className="hang" onClick={() => setEnding(true)} aria-label={`End session with ${s.clientName}`}>{HANG}<span>End</span></button>}
        <div className="clock"><span className={`mono${!closed && left < 30000 ? ' crit' : !closed && left < 60000 ? ' low' : ''}`}>{closed ? 'Closed' : mmss(left)}</span><small>{closed ? 'session over' : 'left in pack'}</small></div>
      </header>

      <div className="msgs">
        <div className="sep new">New paid session · {hhmm(s.startedAt)}</div>
        {items.map((m, i) => {
          if (m.dir === 'sys') return <div key={m.id} className="sep">{m.text}</div>;
          const nx = items.slice(i + 1).find((x) => x.dir !== 'sys');
          return <Bubble key={m.id} m={m} tail={!nx || nx.dir !== m.dir} />;
        })}
        <div className={`typrow${s.typing ? ' on' : ''}`}><div><div className="b in tail"><div className="dots" aria-label="Typing"><span /><span /><span /></div></div></div></div>
        <div ref={endRef} />
      </div>

      {st.channel !== 'LIVE' && !closed && <p className="offnote">The marketplace connection is {st.channel === 'DOWN' ? 'down' : 'unstable'}. What you write is held and sent in order when it is back.</p>}

      {closed ? (
        <div className="cbox">
          <label className="small muted" htmlFor="note">Private session note, saved to history</label>
          <textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What the client needed, what you said, what to follow up…" />
          <div className="moods">{MOODS.map((m) => <button key={m} className={`btn${mood === m ? ' on' : ''}`} onClick={() => setMood(m)}>{m}</button>)}</div>
          <div><button className="btn accent big" disabled={!note.trim()} onClick={() => void actions.saveNote(s.id, note.trim(), mood)}>Save note and finish</button></div>
        </div>
      ) : (
        <>
        {coach.mode !== 'script' || coach.out ? (
          <div className="cbar"><span className="sp">{SPARK}</span>
            <div className="cb-t"><b>Coach · {coach.out ? STAGES[coach.out.stage] : 'Opening'}{coach.busy ? ' · reading…' : ''}</b><span>Next: {coach.out?.short || 'reading the chat'}</span></div>
            <button className="btn ai" disabled={!coach.out?.secs.say?.text} onClick={() => setDraft(coach.out?.secs.say?.text ?? '')}>Draft it</button>
            <button className="btn" onClick={() => open('coach')}>Open coach</button></div>
        ) : null}
        <div className="comp">
          <textarea
            value={draft} rows={1}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
            placeholder={`Reply to ${first}. A blank line starts a new message.`}
          />
          <button className="ic aib" onClick={() => open('studio')} title="AI studio: write and refine with the AI" aria-label="Open the AI studio">{SPARK}</button>
          <button className="sendb" onClick={() => void submit()} disabled={!draft.trim() || off} aria-label="Send">{SENDI}</button>
        </div>
        </>
      )}
      {thread.length === 0 && !closed && <p className="hint">Nothing yet. The client's first message will show here.</p>}

      {drawer && <Drawer s={s} advisorId={advisorId} tab={tab} setTab={setTab} coach={coach} studio={studio} file={file} setFile={setFile} draft={draft} setDraft={setDraft} actions={actions} mode={coach.mode} onClose={() => setDrawer(false)} />}

      {ending && (
        <div className="alertbg" role="dialog" aria-modal="true" aria-labelledby="end-h">
          <div className="acard" style={{ ['--cc' as string]: colOf(s.clientName) }}>
            <h2 id="end-h">End session with {first}?</h2>
            <div className="muted">{thread.length} messages so far. You will write your note next.</div>
            <div className="btns">
              <button className="btn accent big" onClick={() => { setEnding(false); void actions.hangUp(s.id); }}>End session</button>
              <button className="btn" onClick={() => setEnding(false)}>Keep chatting</button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
