import { useState } from 'react';
import type React from 'react';
import type { Risk } from '../ai/danger';
import { SUPPORT, SUPPORT_FALLBACK } from '../ai/support';
import type { Hint, Recap, WrapDraft } from '../ai/support';
import { SPARK } from './avatar';

const dayOf = (iso: string): string => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** What the advisor remembers, shown when the chat opens. */
export function RecapBar({ recap, name }: { recap: Recap | null; name: string }) {
  const [open, setOpen] = useState(true);
  if (!recap || !recap.consent || (!recap.last && !recap.told.length && !recap.ask)) return null;
  return (
    <div className="recap">
      <button className="recap-h" aria-expanded={open} onClick={() => setOpen(!open)}><b>{recap.sessions ? `Session ${recap.sessions + 1} with ${name}` : `Back with ${name}`}</b><i>{open ? '▴' : '▾'}</i></button>
      {open && <div className="recap-b">
        {recap.last && <p><b>Last time, {dayOf(recap.last.at)}:</b> {recap.last.summary}</p>}
        {recap.told.length > 0 && <p><b>You told {name}:</b> {recap.told[0].body}</p>}
        {recap.ask && <p><b>Ask about:</b> {recap.ask.body}</p>}
      </div>}
    </div>
  );
}

/** Three different paths with a ready draft each, plus a box to tell the AI what you want. One card, folded away when you want the chat to itself. */
export function Suggestions({ hint, name, pick, onPick, auto, setAuto, busy, stale, error, onGenerate, inputRef, open, setOpen }: {
  hint: Hint | null; name: string; pick: string; onPick: (move: string, title: string, draft: string) => void; auto: boolean; setAuto: (v: boolean) => void;
  busy: boolean; stale: boolean; error: string; onGenerate: (ask: string) => void; inputRef: React.RefObject<HTMLInputElement>; open: boolean; setOpen: (v: boolean) => void;
}) {
  const [ask, setAsk] = useState('');
  const go = () => { onGenerate(ask); setAsk(''); };
  return (
    <section className={`aic${open ? '' : ' shut'}`} aria-label="AI suggestions">
      <header>
        <button className="atog" aria-expanded={open} onClick={() => setOpen(!open)}><span className="sp">{SPARK}</span><h3>Three ways to answer {name}</h3>{busy && <small>Thinking…</small>}<svg className="ic ch" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 9.5L12 16l6.5-6.5" /></svg></button>
        <label className="hq"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto</label>
      </header>
      <div className="abody">
        {hint?.need && <p className="need"><b>{name} is really asking:</b> {hint.need}{stale && !busy ? <i> · new message since</i> : ''}</p>}
        <div className={`dirs${busy ? ' loading' : ''}`}>
          {hint ? hint.directions.map((d) => (
            <button key={d.title} className="dir" aria-pressed={pick === d.title} onClick={() => onPick(d.move, d.title, d.draft)}><b>{d.title}</b>{d.draft ? <em>{d.draft}</em> : <span>{d.why}</span>}</button>
          )) : <p className="small muted none">{busy ? 'Reading the chat…' : 'Press Generate for 3 different paths, or tell the AI what you want to say.'}</p>}
        </div>
        {hint?.avoid && !busy && <p className="avoid"><b>Avoid:</b> {hint.avoid}</p>}
        {error && <p className="err" role="alert">{error}</p>}
        <form className="askrow" onSubmit={(e) => { e.preventDefault(); if (!busy) go(); }}>
          <input ref={inputRef} value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Tell the AI what you want, e.g. reassure her but be honest" aria-label="Tell the AI what you want" />
          <button type="submit" className="btn brand sm" disabled={busy}>{busy ? 'Thinking…' : 'Generate'}</button>
        </form>
      </div>
    </section>
  );
}

/** A gentle question for an unclear sign. Not an alarm. */
export function CheckStrip({ text, name, onClose, onUse }: { text: string; name: string; onClose: () => void; onUse: (q: string) => void }) {
  const q = `How does it feel at home when that happens?`;
  return (
    <div className="checkstrip" role="note">
      <span><b>{name} said:</b> “{text.slice(0, 80)}”. It may be nothing. You could ask gently.</span>
      <button className="btn" onClick={() => onUse(q)}>Add a question</button><button className="btn" onClick={onClose} aria-label="Dismiss">×</button>
    </div>
  );
}

/** Replaces the hint when the client fears a person and something happened, or may harm themselves. The chat goes on. */
export function CareCard({ name, said, onAsk, onSupervisor, onDismiss, level }: { name: string; said: string; onAsk: (q: string) => void; onSupervisor: () => void; onDismiss: () => void; level: Risk }) {
  const [sup, setSup] = useState(false);
  const [country, setCountry] = useState('');
  const asks = [`Do you feel safe right now?`, `Has this happened before?`, `Who close to you knows about this?`];
  const found = SUPPORT.find((c) => c.country === country);
  return (
    <section className="care" role="alert" aria-label="Care mode">
      <h3>Stay with {name}. Support first, cards later.</h3>
      <p>{level === 'care' ? `${name} may be afraid, and something happened. Believe ${name} and stay calm.` : ''}<span className="said"> “{said.slice(0, 120)}”</span></p>
      <h4>Ask one of these, in your words</h4>
      <div className="asks">{asks.map((q) => <button key={q} className="mchip" onClick={() => onAsk(q)}>{q}</button>)}</div>
      <div className="notnow"><b>Not now</b><span>Predicting that the person will change. Telling {name} to stay quiet so the other stays calm. Telling {name} to confront them or leave tonight.</span></div>
      <div className="row">
        <button className="btn accent" onClick={onSupervisor}>Tell my supervisor</button>
        <button className="btn" aria-expanded={sup} onClick={() => setSup(!sup)}>Find support in {name}’s country</button>
        <button className="btn" onClick={onDismiss}>This is not a danger sign</button>
      </div>
      {sup && <div className="supp">
        <label>Where is {name}? <select value={country} onChange={(e) => setCountry(e.target.value)}><option value="">Ask {name} first</option>{SUPPORT.map((c) => <option key={c.country}>{c.country}</option>)}<option value="other">Another country</option></select></label>
        {!country && <p className="small muted">If you do not know, ask {name} where they are. These lines are official services; numbers are never written by the AI.</p>}
        {found && <ul>{found.lines.map((l) => <li key={l.name}><b>{l.name}</b> {l.number}{l.url && <> · <a href={l.url} target="_blank" rel="noreferrer">{l.url.replace('https://', '')}</a></>}</li>)}</ul>}
        {country === 'other' && <p><a href={SUPPORT_FALLBACK.url} target="_blank" rel="noreferrer">{SUPPORT_FALLBACK.name}</a></p>}
      </div>}
    </section>
  );
}

/** Notes for next time, drafted by the AI. The advisor unticks what is wrong; only ticked items are saved. */
export function WrapUp({ name, draft, loading, consent, setConsent, value, onChange }: {
  name: string; draft: WrapDraft | null; loading: boolean; consent: boolean; setConsent: (v: boolean) => void;
  value: { summary: string; facts: boolean[]; told: boolean[]; reminder: boolean }; onChange: (v: { summary: string; facts: boolean[]; told: boolean[]; reminder: boolean }) => void;
}) {
  const tick = (key: 'facts' | 'told', i: number) => onChange({ ...value, [key]: value[key].map((x, j) => (j === i ? !x : x)) });
  return (
    <div className="wrap">
      <p className="small muted">{loading ? 'Drafting from your chat…' : draft ? `Drafted from your chat with ${name}. Untick what is wrong.` : 'The AI did not answer. Write the note yourself.'}</p>
      <label htmlFor="endnote">What happened</label>
      <textarea id="endnote" rows={3} value={value.summary} onChange={(e) => onChange({ ...value, summary: e.target.value })} />
      <label className="chk"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> {name} agreed that I keep notes</label>
      {draft && consent && <>
        {draft.facts.length > 0 && <><h4>Add to {name}’s card</h4>{draft.facts.map((f, i) => <label key={i} className="chk"><input type="checkbox" checked={!!value.facts[i]} onChange={() => tick('facts', i)} /> {f}</label>)}</>}
        {draft.told.length > 0 && <><h4>What you told {name}</h4>{draft.told.map((f, i) => <label key={i} className="chk"><input type="checkbox" checked={!!value.told[i]} onChange={() => tick('told', i)} /> {f}</label>)}</>}
        {draft.reminder && <><h4>Remind you</h4><label className="chk"><input type="checkbox" checked={value.reminder} onChange={() => onChange({ ...value, reminder: !value.reminder })} /> In {draft.reminder.days} days: {draft.reminder.text}</label></>}
      </>}
      {draft && !consent && <p className="small muted">Without {name}’s agreement only your session note is saved. No facts, advice or reminders are kept.</p>}
    </div>
  );
}

