import { useEffect, useRef, useState } from 'react';
import { QUICKS, SECS, STAGES } from '../ai/coach';
import { ageOf, signOf } from '../ai/clientfile';
import type { ClientFile } from '../ai/clientfile';
import type { useCoach, useStudio } from '../ai/useAssist';
import type { Sess } from '../state/types';
import { Av, SENDI } from './avatar';

export type Tab = 'file' | 'coach' | 'studio';
type Coach = ReturnType<typeof useCoach>;
type Studio = ReturnType<typeof useStudio>;

export function Drawer({ s, advisorId, tab, setTab, coach, studio, file, setFile, draft, setDraft, runLines, mode, onClose }: {
  s: Sess; advisorId: string; tab: Tab; setTab: (t: Tab) => void; coach: Coach; studio: Studio; file: ClientFile; setFile: (f: ClientFile) => void;
  draft: string; setDraft: (v: string) => void; runLines: (l: string[]) => Promise<void>; mode: string; onClose: () => void;
}) {
  const tabs: [Tab, string][] = [['file', 'Client file'], ['coach', 'Coach'], ['studio', 'AI studio']];
  return (
    <aside className="drawer" aria-label={`Panel for ${s.clientName}`}>
      <header>
        <Av name={s.clientName} size={34} mk={s.market} />
        <div><strong>{s.clientName}</strong><span className="small muted">Only you see this panel · {mode === 'live' ? 'AI live with Claude' : mode === 'script' ? 'AI: scripted fallback' : 'AI connecting…'}</span></div>
        <button className="x" onClick={onClose} aria-label="Close panel">×</button>
      </header>
      <nav className="dtabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
      {tab === 'file' && <FileTab s={s} advisorId={advisorId} file={file} setFile={setFile} />}
      {tab === 'coach' && <CoachTab s={s} coach={coach} setDraft={setDraft} runLines={runLines} setTab={setTab} />}
      {tab === 'studio' && <StudioTab s={s} studio={studio} draft={draft} setDraft={setDraft} runLines={runLines} />}
    </aside>
  );
}

const parts = (t: string) => t.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);

function CoachTab({ s, coach, setDraft, runLines, setTab }: { s: Sess; coach: Coach; setDraft: (v: string) => void; runLines: (l: string[]) => Promise<void>; setTab: (t: Tab) => void }) {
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
                  {parts(d?.text ?? '').length > 1 && <button className="btn" disabled={closed} onClick={() => void runLines(parts(d?.text ?? ''))}>Send as {parts(d?.text ?? '').length} messages</button>}
                  <button className="btn" onClick={() => setTab('studio')}>Refine</button>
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

function Reveal({ text, animate, onTick }: { text: string; animate: boolean; onTick: () => void }) {
  const tok = text.split(/(\s+)/);
  const [shown, setShown] = useState(animate ? 0 : tok.length);
  useEffect(() => {
    if (!animate) return;
    const iv = setInterval(() => setShown((n) => { if (n + 4 >= tok.length) { clearInterval(iv); return tok.length; } return n + 4; }), 32);
    return () => clearInterval(iv);
  }, [animate, tok.length]);
  useEffect(onTick, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const ps = tok.slice(0, shown).join('').split('\n\n');
  return <>{ps.map((p, i) => <p key={i}>{p}{shown < tok.length && i === ps.length - 1 && <span className="caret" />}</p>)}</>;
}

function StudioTab({ s, studio, draft, setDraft, runLines }: { s: Sess; studio: Studio; draft: string; setDraft: (v: string) => void; runLines: (l: string[]) => Promise<void> }) {
  const [q, setQ] = useState('');
  const th = useRef<HTMLDivElement>(null);
  const closed = s.state !== 'ACTIVE';
  const down = () => { if (th.current) th.current.scrollTop = th.current.scrollHeight; };
  const send = () => { const v = q.trim(); if (v) { setQ(''); void studio.ask(v); } };
  const seg: ['msg' | 'para' | 'long', string][] = [['msg', 'Message'], ['para', 'Paragraph'], ['long', 'Reading']];
  const real = s.messages.filter((m) => m.dir !== 'sys').length;
  return (
    <div className="stud tabpane">
      <div className="sctx"><span>Reads: last {Math.min(6, real)} messages</span><span>Client file</span></div>
      <div className="dscroll sthread" ref={th}>
        {!studio.turns.length ? <div className="sempty"><b>Ask as many times as you like.</b><span>Describe what you want to say, or ask what to do. Each answer builds on the last. You choose what goes into your reply.</span></div> :
          studio.turns.map((t) => t.role === 'you' ? <div className="sq" key={t.id}>{t.text}</div> : t.think ? (
            <div className="sa think" key={t.id} aria-live="polite"><div className="dots" aria-hidden="true"><span /><span /><span /></div><span className="small muted">Reading the chat and the client file…</span></div>
          ) : (
            <div className="sa" key={t.id}>
              <div className="lab2"><b>{t.kind === 'note' ? 'Advice' : `Draft ${t.v}`}</b></div>
              <div className="sbody"><Reveal text={t.text} animate={!!t.fresh} onTick={down} /></div>
              <div className="tn">
                {t.kind === 'note' ? <button className="btn ai" disabled={studio.busy} onClick={() => void studio.ask('Draft the next move')}>Draft that</button> : (
                  <>
                    <button className="btn ai" disabled={closed} onClick={() => setDraft(t.text)}>Use in reply</button>
                    <button className="btn" disabled={closed} onClick={() => setDraft(draft.trim() ? draft.trim() + '\n\n' + t.text : t.text)}>Add to reply</button>
                    {parts(t.text).length > 1 && <button className="btn" disabled={closed} onClick={() => void runLines(parts(t.text))}>Send as {parts(t.text).length} messages</button>}
                  </>
                )}
              </div>
            </div>
          ))}
      </div>
      <div className="sbar">
        <div className="seg" role="group" aria-label="Length">{seg.map(([k, l]) => <button key={k} className={studio.len === k ? 'on' : ''} onClick={() => studio.setLen(k)}>{l}</button>)}</div>
        <div className="sbr">{draft.trim() && <button className="btn ai" disabled={studio.busy} onClick={() => void studio.ask('Polish: ' + draft.trim().slice(0, 600))}>Polish what I typed</button>}</div>
        <div className="qr">{QUICKS.map((x) => <button key={x} className="btn" disabled={studio.busy || (!studio.latest && x !== 'Give me more messages')} onClick={() => void studio.ask(x)}>{x}</button>)}</div>
        <div className="sin">
          <textarea rows={1} value={q} placeholder={studio.turns.length ? 'Change it, or ask for more' : 'e.g. tell him to ask for more days'} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <button className="sendb ai" aria-label="Send to the AI" disabled={studio.busy || !q.trim()} onClick={send}>{SENDI}</button>
        </div>
      </div>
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
