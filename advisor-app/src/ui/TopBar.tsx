import { useEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import type { State } from '../state/types';
import { Av } from './avatar';
import { Brand } from './Brand';
import { applyTheme, getTheme } from './theme';
import type { Theme } from './theme';

const NAME: Record<string, string> = { OFFLINE: 'Offline', ONLINE: 'Online', BUSY: 'Busy', PAUSED: 'Paused' };
const HINT: Record<string, string> = {
  OFFLINE: 'You are not receiving requests',
  ONLINE: 'Taking requests, each one rings full screen',
  BUSY: '2 chats running, new requests wait',
  PAUSED: 'No new requests, your chats continue',
};

/** Connection, said plainly: whether the app reaches the platform, and whether the platform reaches the marketplace. */
export function connectionOf(link: State['link'], channel: State['channel']): { tone: 'ok' | 'warn' | 'bad'; chip: string; bar: string | null } {
  if (link === 'connecting') return { tone: 'warn', chip: 'Connecting', bar: 'Connecting to the platform…' };
  if (link !== 'live') return { tone: 'bad', chip: 'Offline', bar: 'Connection to the platform lost. Reconnecting… what you write is kept.' };
  if (channel === 'RECOVERING') return { tone: 'warn', chip: 'Reconnecting', bar: 'Reconnecting to the marketplace… your chats are kept.' };
  if (channel !== 'LIVE') return { tone: 'bad', chip: 'Marketplace down', bar: 'The marketplace is not connected. New requests cannot arrive until it is back.' };
  return { tone: 'ok', chip: 'Connected', bar: null };
}

/** The top bar: brand on the left, availability in the middle, connection and account on the right. */
export function TopBar({ st, actions, onAi, onSkills, onSignOut }: { st: State; actions: Actions; onAi: () => void; onSkills: () => void; onSignOut: () => void }) {
  const p = st.presence;
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(getTheme);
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
  const seg = (k: string, label: string, fn: () => void) => <button key={k} className={sel === k ? 'on' : ''} aria-pressed={sel === k} onClick={fn}><i className={`d ${k}`} />{label}</button>;
  const c = connectionOf(st.link, st.channel);
  const held = Object.values(st.sessions).reduce((n, s) => n + s.messages.filter((m) => m.dir === 'out' && (m.pending || m.status === 'QUEUED')).length, 0);
  const flip = () => { const t: Theme = theme === 'dark' ? 'light' : 'dark'; setTheme(t); applyTheme(t); };
  return (
    <div id="topwrap">
      <header id="top" data-pres={p.toLowerCase()}>
        <div className="tbl"><Brand dark /><div className="tstat" role="status"><span className="pd" /><span className="tt"><b>{NAME[p]}</b><small>{HINT[p]}</small></span></div></div>
        <div className="tbc">
          <div className="pseg" role="group" aria-label="Availability" title={HINT[p]}>
            {seg('offline', 'Offline', () => actions.setPresence('OFFLINE'))}
            {seg('online', p === 'PAUSED' ? 'Resume' : p === 'BUSY' ? 'Busy' : 'Online', () => actions.setPresence('ONLINE'))}
            {seg('pause', 'Pause', () => actions.setPresence('PAUSED'))}
          </div>
          <span className="sr" role="status">{HINT[p]}</span>
        </div>
        <div className="tbr">
          <span className={`conn ${c.tone}`} role="status" title={c.bar ?? 'Connected to the platform and the marketplace'}><i />{c.chip}</span>
          <div className="acct" ref={box}>
            <button className="acbtn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
              <Av name={name || '?'} size={28} /><span className="acname">{name || 'Account'}</span><i aria-hidden>▾</i>
            </button>
            {open && (
              <div className="acmenu" role="menu">
                <div className="achead"><Av name={name || '?'} size={40} /><div><strong>{name}</strong><span>Advisor · Psychotherapy</span></div></div>
                <button role="menuitem" onClick={() => { setOpen(false); onSkills(); }}>My skills</button>
                <button role="menuitem" onClick={() => { setOpen(false); onAi(); }}>AI settings</button>
                <button role="menuitem" className="row" aria-checked={theme === 'dark'} onClick={flip}>Dark mode<span className={`sw${theme === 'dark' ? ' on' : ''}`} aria-hidden /></button>
                <button role="menuitem" className="out" onClick={onSignOut}>Sign out</button>
              </div>
            )}
          </div>
        </div>
      </header>
      {c.bar && <div className={`linkbar2 ${c.tone}`} role="status"><i /><span>{c.bar}</span>{held > 0 && <b>{held} message{held > 1 ? 's' : ''} held, sent in order when it is back</b>}</div>}
    </div>
  );
}
