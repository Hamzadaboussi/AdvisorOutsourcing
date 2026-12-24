import { useState } from 'react';
import type { Actions } from '../actions';
import { getPrefs, setPrefs } from '../ai/prefs';
import type { Prefs } from '../net/backend';
import type { State } from '../state/types';

const L: Record<string, [string, string]> = {
  persona: ['Advisor persona', 'Who the AI writes as: personality, how they type, how they treat each kind of client. Edit it to match you.'],
  skills: ['Skills', 'The 8 ways the advisor reads (intuition, tarot, astrology, numerology, Human Design, runes, energy and soul work, shadow and ritual) and when to use each.'],
  style: ['Writing style', 'Shared by the hint and Help me say it.'],
  studio: ['Help me say it', 'How the three angles are written. Use {{name}} for the client first name.'],
  seer: ['Robot advisor character', 'The character sheet the automatic reply writes as: who he is, how he listens and speaks. A person, not a script.'],
  modes: ['Robot advisor tools', 'The sheets for numerology, personality reading, past-life regression, tarot and runes. Only the ones that fit the chat are used.'],
  coach: ['Hint', 'What the client is really asking and up to three directions.'],
};

export function AiSettings({ st, actions, onClose }: { st: State; actions: Actions; onClose: () => void }) {
  const cur = getPrefs();
  const [prompts, setPrompts] = useState<Record<string, string>>(() => Object.fromEntries(Object.keys(L).map((k) => [k, cur.prompts?.[k] ?? st.instructions[k]?.content ?? ''])));
  const [adv, setAdv] = useState(cur.speed?.adv ?? 110);
  const [msg, setMsg] = useState('');
  const save = async () => {
    const changed: Record<string, string> = {};
    for (const k of Object.keys(L)) if (prompts[k].trim() && prompts[k].trim() !== (st.instructions[k]?.content ?? '').trim()) changed[k] = prompts[k].trim();
    const p: Prefs = { prompts: changed, speed: { adv: Math.max(10, Math.min(1000, adv || 110)) } };
    setPrefs(p);
    try { await actions.backend.savePrefs(p); setMsg('Saved. The next AI answer uses these.'); } catch { setMsg('Could not save on the platform. They apply in this window only.'); }
  };
  const reset = async () => { setPrefs({}); try { await actions.backend.savePrefs({}); } catch { /* keep going */ } onClose(); };
  return (
    <div className="pmbg" role="dialog" aria-modal="true" aria-label="AI settings">
      <div className="pm">
        <div className="pmh"><h3>AI settings</h3><button className="btn" onClick={onClose}>Close</button></div>
        <p className="small muted">Saved on the platform for you only. The next AI answer uses them.</p>
        <div className="pms">
          {Object.keys(L).map((k) => (
            <label className="pmf" key={k}><b>{L[k][0]}</b><span>{L[k][1]}</span>
              <textarea rows={k === 'persona' || k === 'skills' ? 14 : k === 'style' ? 6 : 8} value={prompts[k]} onChange={(e) => setPrompts({ ...prompts, [k]: e.target.value })} /></label>
          ))}
          <h4>Speed</h4>
          <div className="pmrow">
            <label>Your typing speed, words per minute <input type="number" min={10} max={1000} value={adv} onChange={(e) => setAdv(Number(e.target.value))} /></label>
          </div>
          <p className="small muted">A skilled advisor types about 100 to 120. Your own message is never changed by the AI. Safety rules on the server stay on whatever you write here.</p>
        </div>
        <div className="pmf2"><button className="btn brand" onClick={() => void save()}>Save</button><button className="btn" onClick={() => void reset()}>Reset to defaults</button>{msg && <span className="small muted">{msg}</span>}</div>
      </div>
    </div>
  );
}
