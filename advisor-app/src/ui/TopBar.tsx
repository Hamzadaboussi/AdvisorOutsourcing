import { useEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import type { State } from '../state/types';
import { Av } from './avatar';
import { Brand } from './Brand';

const PRES: Record<string, [string, string]> = {
  OFFLINE: ['Offline', 'You are not receiving requests'],
  ONLINE: ['Online', 'Taking requests, each one rings full screen'],
  BUSY: ['Busy', '2 chats running, new requests wait'],
  PAUSED: ['Paused', 'No new requests, your chats continue'],
};

/** The top bar every app has: identity on the left, availability in the middle, account on the right. Its colour is your status. */
export function TopBar({ st, actions, onAi, onSignOut }: { st: State; actions: Actions; onAi: () => void; onSignOut: () => void }) {
  const p = st.presence;
  const [t, h] = PRES[p];
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const name = st.me?.name ?? '';
  const sel = p === 'OFFLINE' ? 'offline' : p === 'PAUSED' ? 'pause' : 'online';
  const seg = (k: string, label: string, fn: () => void) => <button key={k} className={sel === k ? 'on' : ''} onClick={fn}>{label}</button>;
  return (
    <header id="top" data-pres={p.toLowerCase()}>
      <Brand dark />
      <div className="tstat" role="status"><span className="pd" /><span className="tt"><b>{t}</b><small>{h}</small></span></div>
      <div className="pseg" role="group" aria-label="Availability">
        {seg('offline', 'Offline', () => actions.setPresence('OFFLINE'))}
        {seg('online', p === 'PAUSED' ? 'Resume' : 'Online', () => actions.setPresence('ONLINE'))}
        {seg('pause', 'Pause', () => actions.setPresence('PAUSED'))}
      </div>
      <span className="grow" />
      <div className="acct" ref={box}>
        <button className="acbtn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Av name={name || '?'} size={32} /><span className="acname">{name || 'Account'}</span><i aria-hidden>▾</i>
        </button>
        {open && (
          <div className="acmenu" role="menu">
            <div className="achead"><Av name={name || '?'} size={44} /><div><strong>{name}</strong><span>Advisor · Psychotherapy</span></div></div>
            <button role="menuitem" onClick={() => { setOpen(false); onAi(); }}>AI settings</button>
            <button role="menuitem" className="out" onClick={onSignOut}>Sign out</button>
          </div>
        )}
      </div>
    </header>
  );
}
