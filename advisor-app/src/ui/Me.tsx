import { useState } from 'react';
import type { State } from '../state/types';
import { Av } from './avatar';
import { Ic } from './icons';
import { applyTheme, getTheme } from './theme';
import type { Theme } from './theme';
import { connectionOf } from './TopBar';

const NAME: Record<string, string> = { OFFLINE: 'Offline', ONLINE: 'Online', BUSY: 'Busy', PAUSED: 'Paused' };

/** Account: availability, AI settings, skills, dark mode, history, connection, sign out. One list. */
export function Me({ st, onAi, onSkills, onAvail, toHistory, onSignOut }: { st: State; onAi: () => void; onSkills: () => void; onAvail: () => void; toHistory: () => void; onSignOut: () => void }) {
  const [theme, setTheme] = useState<Theme>(getTheme);
  const name = st.me?.name ?? '';
  const c = connectionOf(st.link, st.channel);
  const flip = () => { const t: Theme = theme === 'dark' ? 'light' : 'dark'; setTheme(t); applyTheme(t); };
  return (
    <div className="page"><div className="in" style={{ maxWidth: 680 }}>
      <div className="acc"><Av name={name || '?'} size={64} /><div><h2>{name || 'Account'}</h2><p>Advisor · VEYORA</p></div></div>
      <ul className="edl">
        <li><button onClick={onAvail}><Ic n="power" /><span>Availability</span><em>{NAME[st.presence]}</em></button></li>
        <li><button onClick={onAi}><Ic n="sliders" /><span>AI settings</span><Ic n="chev" className="chv" /></button></li>
        <li><button onClick={onSkills}><Ic n="spark" /><span>My skills</span><Ic n="chev" className="chv" /></button></li>
        <li><button role="switch" aria-checked={theme === 'dark'} onClick={flip}><Ic n="moon" /><span>Dark mode</span><span className={`sw2${theme === 'dark' ? ' on' : ''}`} aria-hidden /></button></li>
        <li><button onClick={toHistory}><Ic n="hist" /><span>Session history</span><Ic n="chev" className="chv" /></button></li>
        <li><div className="static"><Ic n="link" /><span>Connection</span><em className={`conn ${c.tone}`}>{c.chip}</em></div></li>
        <li><button onClick={onSignOut}><Ic n="out" /><span>Sign out</span></button></li>
      </ul>
      <p className="muted small" style={{ textAlign: 'center', marginTop: 16 }}>{c.bar ?? 'Connected to the platform and the marketplace'}</p>
    </div></div>
  );
}
