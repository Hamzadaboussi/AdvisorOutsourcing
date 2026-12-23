import { scoreOf } from '../state/score';
import type { ScoreMsg } from '../state/score';
import { mmss } from './avatar';

const TONE = { Strong: 'good', Good: 'ok', 'Needs a look': 'warn', 'No exchange': 'none' } as const;

/** What the advisor sees on top of a closed chat: how it went in one number, and what is worth remembering. */
export function SessionSummary({ name, messages, durSec, mood, note, facts, told, reminder }: {
  name: string; messages: ScoreMsg[]; durSec: number; mood: string; note: string; facts: string[]; told: string[]; reminder: string;
}) {
  const sc = scoreOf(messages, mood);
  const C = 2 * Math.PI * 26, off = sc.total === null ? C : C * (1 - sc.total / 100);
  const know = [...(note ? [note] : []), ...facts.slice(0, 3)];
  return (
    <section className={`sum ${TONE[sc.label]}`} aria-label="Session summary">
      <div className="sumtop">
        <div className="ring2" role="img" aria-label={sc.total === null ? 'No score' : `Score ${sc.total} out of 100`}>
          <svg viewBox="0 0 64 64" width="64" height="64"><circle cx="32" cy="32" r="26" className="rt" /><circle cx="32" cy="32" r="26" className="rv" strokeDasharray={C} strokeDashoffset={off} transform="rotate(-90 32 32)" /></svg>
          <b>{sc.total ?? '–'}</b>
        </div>
        <div className="sumhead">
          <h3>Session with {name}</h3>
          <div className="sumsub"><span className="chip">{sc.label}</span><span>{mmss(durSec * 1000)} · {messages.filter((m) => m.dir !== 'sys').length === 1 ? '1 message' : `${messages.filter((m) => m.dir !== 'sys').length} messages`}</span></div>
        </div>
      </div>
      <div className="sumparts">
        {sc.parts.map((p) => (
          <div key={p.key} className="part"><span>{p.label}</span><b>{p.detail}</b><i style={{ ['--v' as string]: `${p.value}%` }} /></div>
        ))}
      </div>
      <div className="sumknow">
        <h4>Worth knowing</h4>
        {know.length === 0 && !reminder && told.length === 0
          ? <p className="muted">Nothing saved for {name} yet.</p>
          : <ul>
            {know.map((x, i) => <li key={'k' + i}>{x}</li>)}
            {told.slice(0, 2).map((x, i) => <li key={'t' + i}><em>Already told:</em> {x}</li>)}
            {reminder && <li className="rem"><em>Follow up:</em> {reminder}</li>}
          </ul>}
      </div>
    </section>
  );
}
