import { useState } from 'react';
import type { Actions } from '../actions';
import { defaultSections, getPrefs, setPrefs } from '../ai/prefs';
import type { Prefs } from '../net/backend';
import type { State } from '../state/types';

const L: Record<string, [string, string]> = {
  persona: ['Persona', 'Who the advisor is and how the advisor listens, reads and stays human.'],
  skills: ['Skills', 'The psychic crafts: sensing, tarot, numerology, personality, past life, runes, astrology.'],
  style: ['Writing style', 'Shared by the studio, the coach and the suggestions.'],
  studio: ['AI studio', 'What to say. Use {{name}} for the client first name.'],
  coach: ['Coach', 'Next move, mood, draft and ideas.'],
};

type Sec = { id: string; kind: string; title: string; prompt: string; on: boolean };

export function AiSettings({ st, actions, onClose }: { st: State; actions: Actions; onClose: () => void }) {
  const cur = getPrefs();
  const [prompts, setPrompts] = useState<Record<string, string>>(() => Object.fromEntries(Object.keys(L).map((k) => [k, cur.prompts?.[k] ?? st.instructions[k]?.content ?? ''])));
  const [adv, setAdv] = useState(cur.speed?.adv ?? 110);
  const [coach, setCoach] = useState(cur.speed?.coach ?? 1);
  const [secs, setSecs] = useState<Sec[]>(() => (cur.sections?.length ? cur.sections : defaultSections().map((x) => ({ ...x, on: true }))));
  const [msg, setMsg] = useState('');
  const mv = (i: number, d: number) => setSecs((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const edit = (i: number, patch: Partial<Sec>) => setSecs((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = async () => {
    const changed: Record<string, string> = {};
    for (const k of Object.keys(L)) if (prompts[k].trim() && prompts[k].trim() !== (st.instructions[k]?.content ?? '').trim()) changed[k] = prompts[k].trim();
    const p: Prefs = { prompts: changed, speed: { adv: Math.max(10, Math.min(1000, adv || 110)), coach: Math.max(0, Math.min(600, coach)) }, sections: secs };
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
              <textarea rows={k === 'style' ? 6 : 8} value={prompts[k]} onChange={(e) => setPrompts({ ...prompts, [k]: e.target.value })} /></label>
          ))}
          <h4>Speed</h4>
          <div className="pmrow">
            <label>Your typing speed, words per minute <input type="number" min={10} max={1000} value={adv} onChange={(e) => setAdv(Number(e.target.value))} /></label>
            <label>Coach re-reads after (seconds, 0 = only when I press Refresh) <input type="number" min={0} max={600} value={coach} onChange={(e) => setCoach(Number(e.target.value))} /></label>
          </div>
          <p className="small muted">A skilled advisor types about 100 to 120. Messages sent from the studio are typed out at your speed.</p>
          <h4>Coach sections</h4>
          <p className="small muted">Show or hide sections, rename them, change the order, or write what each should contain.</p>
          {secs.map((x, i) => (
            <div className="pmsec" key={x.id + i}>
              <div className="pmrow"><label><input type="checkbox" checked={x.on} onChange={(e) => edit(i, { on: e.target.checked })} /> Show</label>
                <input value={x.title} aria-label="Section title" onChange={(e) => edit(i, { title: e.target.value })} />
                <small>{x.kind === 'plan' ? 'steps' : x.kind === 'say' ? 'messages' : 'cards'}</small>
                <button className="btn" aria-label="Move up" onClick={() => mv(i, -1)}>↑</button><button className="btn" aria-label="Move down" onClick={() => mv(i, 1)}>↓</button>
                <button className="btn" onClick={() => setSecs((l) => l.filter((_, j) => j !== i))}>Remove</button></div>
              <textarea rows={4} value={x.prompt} onChange={(e) => edit(i, { prompt: e.target.value })} />
            </div>
          ))}
          <div><button className="btn" onClick={() => setSecs((l) => [...l, { id: 'x' + Date.now().toString(36), kind: 'list', title: 'My section', prompt: 'Three ideas for this moment. Each: t = short label, d = why it works, say = the exact message to send.', on: true }])}>Add a section</button></div>
        </div>
        <div className="pmf2"><button className="btn brand" onClick={() => void save()}>Save</button><button className="btn" onClick={() => void reset()}>Reset to defaults</button>{msg && <span className="small muted">{msg}</span>}</div>
      </div>
    </div>
  );
}
