import { useState } from 'react';
import type { State } from '../state/types';
import { Av } from './avatar';
import { Ic } from './icons';
import { getChoice, setChoice } from './theme';
import type { Choice } from './theme';
import { connectionOf } from './TopBar';

const NAME: Record<string, string> = { OFFLINE: 'Offline', ONLINE: 'Online', BUSY: 'Busy', PAUSED: 'Paused' };

/** Account: availability, AI settings, skills, dark mode, history, connection, sign out. One list. */
export function Me({ st, onAi, onSkills, onAvail, toHistory, onSignOut }: { st: State; onAi: () => void; onSkills: () => void; onAvail: () => void; toHistory: () => void; onSignOut: () => void }) {
  const [look, setLook] = useState<Choice>(getChoice);
  const name = st.me?.name ?? '';
  const c = connectionOf(st.link, st.channel);
  const pick = (c: Choice) => { setLook(c); setChoice(c); };
  return (
    <div className="page"><div className="in" style={{ maxWidth: 680 }}>
      <div className="acc"><Av name={name || '?'} size={64} /><div><h2>{name || 'Account'}</h2><p>Advisor · VEYORA</p></div></div>
      <ul className="edl">
        <li><button onClick={onAvail}><Ic n="power" /><span>Availability</span><em>{NAME[st.presence]}</em></button></li>
        <li><button onClick={onAi}><Ic n="sliders" /><span>AI settings</span><Ic n="chev" className="chv" /></button></li>
        <li><button onClick={onSkills}><Ic n="spark" /><span>My skills</span><Ic n="chev" className="chv" /></button></li>
        <li><div className="static"><Ic n="moon" /><span>Theme</span>
          <span className="lseg" role="radiogroup" aria-label="Appearance">{(['auto', 'light', 'dark'] as Choice[]).map((c) => <button key={c} role="radio" aria-checked={look === c} className={look === c ? 'on' : ''} onClick={() => pick(c)}>{c === 'auto' ? 'Auto' : c === 'light' ? 'Light' : 'Dark'}</button>)}</span></div></li>
        <li><button onClick={toHistory}><Ic n="hist" /><span>Session history</span><Ic n="chev" className="chv" /></button></li>
        <li><div className="static"><Ic n="link" /><span>Connection</span><em className={`conn ${c.tone}`}>{c.chip || "Live"}</em></div></li>
        <li><button onClick={onSignOut}><Ic n="out" /><span>Sign out</span></button></li>
      </ul>
      <p className="muted small" style={{ textAlign: 'center', marginTop: 16 }}>{c.bar ?? 'Connected to the platform and the marketplace'}</p>
    </div></div>
  );
}
