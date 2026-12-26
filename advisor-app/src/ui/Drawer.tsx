import { useState } from 'react';
import { SECS, STAGES } from '../ai/coach';
import type { useCoach } from '../ai/useCoach';
import { ageOf, signOf } from '../ai/clientfile';
import type { ClientFile } from '../ai/clientfile';
import type { Sess } from '../state/types';
import type { ReactNode } from 'react';
import type { HistClient } from '../net/backend';
import { Av, histDate, mmss } from './avatar';
import { MarkRing } from './icons';

type Coach = ReturnType<typeof useCoach>;

export type PanelTab = 'coach' | 'file' | 'last';

/** The client panel: portrait in a ring of minute marks, the timer, then Coach, Client file and Last session. A dark column on a computer, a sheet on a phone. */
export function ClientPanel({ s, left, advisorId, file, setFile, notes, coach, setDraft, tab, setTab, past, recap }: {
  coach: Coach; setDraft: (v: string) => void; tab: PanelTab; setTab: (t: PanelTab) => void; left: number; recap?: ReactNode;
  s: Sess; advisorId: string; file: ClientFile; setFile: (f: ClientFile) => void; past?: HistClient; notes?: { consent: boolean; setConsent: (v: boolean) => void; forget: () => void };
}) {
  const closed = s.state !== 'ACTIVE';
  const mm = Math.max(0, Math.ceil(left / 1000));
  return (
    <div className="panel" aria-label={`Client panel for ${s.clientName}`}>
      <div className="pnh">
        <MarkRing className="big" left={left} total={s.packMs}><Av name={s.clientName} size={120} mk={s.market} /></MarkRing>
        <h2>{s.clientName}</h2>
        <div className="tbig">{closed ? 'Closed' : `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`}</div>
        <span className="pmk">{closed ? 'session over' : 'One gold mark is one minute left'}</span>
      </div>
      <div className="pbody">
        <div className="ptabs" role="group" aria-label="Client panel">{([['coach', 'Coach'], ['file', 'Client file'], ['last', 'Last session']] as const).map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
        {tab === 'coach' && <CoachTab s={s} coach={coach} setDraft={setDraft} />}
        {tab === 'file' && <FileTab s={s} advisorId={advisorId} file={file} setFile={setFile} />}
        {tab === 'file' && notes && (
          <section className="notesbox">
            <label className="chk"><input type="checkbox" checked={notes.consent} onChange={(e) => notes.setConsent(e.target.checked)} /> {s.clientName.split(' ')[0]} agreed to notes</label>
            <p className="small muted">Notes, what you told them and reminders are only kept after they agree. Their messages are only sent to an AI provider for this chat.</p>
            <button className="btn" onClick={() => { if (confirm('Delete every note, fact, reminder and record of advice kept about this client?')) notes.forget(); }}>Delete everything kept about {s.clientName.split(' ')[0]}</button>
          </section>
        )}
        {tab === 'last' && (
          <div className="dscroll tabpane">
            {recap}
            {past?.sessions.length ? past.sessions.map((y) => <div className="pastrow" key={y.id}><b>{histDate(y.startedAt)} · {mmss(y.durSec * 1000)}</b><span>{y.note || 'No note'}</span></div>) : <p className="muted">This is the first session with {s.clientName.split(' ')[0]}.</p>}
          </div>
        )}
      </div>
    </div>
  );
}

const parts = (t: string) => t.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);

function CoachTab({ s, coach, setDraft }: { s: Sess; coach: Coach; setDraft: (v: string) => void }) {
  const o = coach.out;
  const closed = s.state !== 'ACTIVE';
  return (
    <div className="dscroll tabpane coachv">
      <div className="chead">
        <div><b>{o ? STAGES[o.stage] : 'Reading…'}</b><span>{o?.mood ?? ''}{coach.busy ? ' · reading the chat…' : coach.stale ? ' · new messages since the last read' : ''}</span></div>
        <div className="chb"><button className={`btn${coach.stale && !coach.busy ? ' ai' : ''}`} disabled={coach.busy} onClick={coach.refresh}>Refresh</button></div>
      </div>
      {coach.error && <p className="small muted">{coach.error}</p>}
      {SECS.map((x) => {
        const d = o?.secs[x.id];
        return (
          <section className="cs" key={x.id}>
            <h4>{x.title}</h4>
            {x.kind === 'say' ? (
              <>
                <div className="draftprev">{parts(d?.text ?? '').map((t, i) => <p key={i}>{t}</p>)}{!d?.text && <p className="small muted">{coach.busy ? 'Reading the chat…' : 'Nothing yet.'}</p>}</div>
                <div className="tn">
                  <button className="btn ai" disabled={!d?.text || closed} onClick={() => setDraft(d?.text ?? '')}>Put it in my reply</button>
                </div>
              </>
            ) : !d?.items?.length ? (
              <p className="small muted">{coach.busy ? 'Reading the chat…' : 'Fills in once Claude has read the chat.'}</p>
            ) : x.kind === 'plan' ? (
              <ol className="plan">{d.items.map((it, i) => {
                const cur = d.current ?? 0;
                return <li key={i} className={i < cur ? 'done' : i === cur ? 'cur' : ''}><i>{i < cur ? '✓' : i + 1}</i><div><b>{it.t}</b>{i === cur && it.d && <span>{it.d}</span>}</div></li>;
              })}</ol>
            ) : (
              <div className="cc">{d.items.map((it, i) => (
                <div className="cci" key={i}><div><b>{it.t}</b>{it.d && <span>{it.d}</span>}</div>{it.say && <button className="btn" disabled={closed} onClick={() => setDraft(it.say)}>Use</button>}</div>
              ))}</div>
            )}
          </section>
        );
      })}
    </div>
  );
}


const RELS = ['Cousin', 'Sister', 'Brother', 'Mother', 'Father', 'Partner', 'Ex-partner', 'Friend', 'Child', 'Colleague'];

export function FileTab({ s, advisorId, file, setFile }: { s: Sess; advisorId: string; file: ClientFile; setFile: (f: ClientFile) => void }) {
  const [fact, setFact] = useState('');
  const [rn, setRn] = useState('');
  const [rr, setRr] = useState('Cousin');
  const [ra, setRa] = useState('');
  const upd = (f: ClientFile) => setFile(f);
  const real = s.messages.filter((m) => m.dir !== 'sys').length;
  const age = ageOf(file.birth?.date ?? ''), sign = signOf(file.birth?.date ?? '');
  return (
    <div className="dscroll tabpane">
      <div className="fhead"><Av name={s.clientName} size={64} mk={s.market} /><div><strong className="fn">{s.clientName}</strong>
        <div>{age != null ? `${age} years · ` : ''}{sign || 'Birth date not added yet'}</div>
        <div className="small muted">{s.market ? `${s.market} · ` : ''}{real} messages in this session</div></div></div>
      <section className="fs"><h4>Birth data</h4>
        <div className="birth">
          <label>Date<input type="date" value={file.birth?.date ?? ''} onChange={(e) => upd({ ...file, birth: { ...file.birth, date: e.target.value } })} /></label>
          <label>Time<input type="time" value={file.birth?.time ?? ''} onChange={(e) => upd({ ...file, birth: { ...file.birth, time: e.target.value } })} /></label>
          <label>Place<input placeholder="City" value={file.birth?.place ?? ''} onChange={(e) => upd({ ...file, birth: { ...file.birth, place: e.target.value } })} /></label>
        </div>
        {(file.birth?.date) && <button className="btn" onClick={() => { try { void navigator.clipboard.writeText(`${s.clientName} · ${file.birth.date}${file.birth.time ? ' · ' + file.birth.time : ''}${file.birth.place ? ' · ' + file.birth.place : ''}`); } catch { /* clipboard not allowed */ } }}>Copy birth data</button>}
      </section>
      <section className="fs"><h4>People in their life</h4>
        {file.rel.length ? file.rel.map((r, i) => (
          <div className="pcard" key={i}><div><strong>{r.name}</strong><div className="muted small">{r.rel}{r.age ? ` · ${r.age} years` : ''}</div></div>
            <button className="x2" aria-label={`Remove ${r.name}`} onClick={() => upd({ ...file, rel: file.rel.filter((_, j) => j !== i) })}>×</button></div>
        )) : <p className="muted small">Nobody yet. When the client shares a name, age or photo, add it here.</p>}
        <div className="addp">
          <input placeholder="Name" aria-label="Name" value={rn} onChange={(e) => setRn(e.target.value)} />
          <select aria-label="Relation" value={rr} onChange={(e) => setRr(e.target.value)}>{RELS.map((x) => <option key={x}>{x}</option>)}</select>
          <input type="number" min={1} max={120} placeholder="Age" aria-label="Age" value={ra} onChange={(e) => setRa(e.target.value)} />
          <button className="btn ai" disabled={!rn.trim()} onClick={() => { upd({ ...file, rel: [...file.rel, { name: rn.trim(), rel: rr, age: ra ? Number(ra) : undefined }] }); setRn(''); setRa(''); }}>Add</button>
        </div>
      </section>
      <section className="fs"><h4>What they told you</h4>
        <ul className="facts">{file.facts.map((x, i) => <li key={i}><span>{x}</span><button className="x2" aria-label="Remove" onClick={() => upd({ ...file, facts: file.facts.filter((_, j) => j !== i) })}>×</button></li>)}</ul>
        <div className="addrow"><input placeholder="Add something they said" aria-label="Add a fact" value={fact} onChange={(e) => setFact(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && fact.trim()) { upd({ ...file, facts: [...file.facts, fact.trim()] }); setFact(''); } }} />
          <button className="btn ai" disabled={!fact.trim()} onClick={() => { upd({ ...file, facts: [...file.facts, fact.trim()] }); setFact(''); }}>Add</button></div>
      </section>
      <section className="fs"><h4>Private note</h4>
        <textarea rows={3} placeholder="Only you see this" value={file.note} onChange={(e) => upd({ ...file, note: e.target.value })} /></section>
    </div>
  );
}
