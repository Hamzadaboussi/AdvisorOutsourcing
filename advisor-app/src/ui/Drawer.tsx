import { useEffect, useRef, useState } from 'react';
import { ageOf, signOf } from '../ai/clientfile';
import type { ClientFile } from '../ai/clientfile';
import type { Sess } from '../state/types';
import { Av } from './avatar';

/** The client card, opened beside the chat. (The coach and the studio are gone: the hint and "Help me say it" live above the reply box.) */
export function Drawer({ s, advisorId, file, setFile, onClose, notes }: {
  s: Sess; advisorId: string; file: ClientFile; setFile: (f: ClientFile) => void; onClose: () => void; notes?: { consent: boolean; setConsent: (v: boolean) => void; forget: () => void };
}) {
  return (
    <aside className="drawer" aria-label={`Client card for ${s.clientName}`}>
      <header>
        <Av name={s.clientName} size={34} mk={s.market} />
        <div><strong>{s.clientName}</strong><span className="small muted">Client card · only you see this</span></div>
        <button className="x" onClick={onClose} aria-label="Close panel">×</button>
      </header>
      <FileTab s={s} advisorId={advisorId} file={file} setFile={setFile} />
      {notes && (
        <section className="notesbox">
          <label className="chk"><input type="checkbox" checked={notes.consent} onChange={(e) => notes.setConsent(e.target.checked)} /> {s.clientName.split(' ')[0]} agreed to notes</label>
          <p className="small muted">Notes, what you told them and reminders are only kept after they agree. Their messages are only sent to an AI provider for this chat.</p>
          <button className="btn" onClick={() => { if (confirm('Delete every note, fact, reminder and record of advice kept about this client?')) notes.forget(); }}>Delete everything kept about {s.clientName.split(' ')[0]}</button>
        </section>
      )}
    </aside>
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
