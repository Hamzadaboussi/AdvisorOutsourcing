import { SKILL_GROUPS } from '../ai/skills';

export function SkillsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="pmbg" role="dialog" aria-modal="true" aria-label="My skills">
      <div className="pm">
        <div className="pmh"><h3>My skills</h3><button className="btn" onClick={onClose}>Close</button></div>
        <p className="small muted">What you read with. The AI knows all of these and picks the one that fits what the client asks. You can edit how it uses them in AI settings, under Skills.</p>
        <div className="pms skl">
          {SKILL_GROUPS.map((g) => (
            <section key={g.title}>
              <h4>{g.title}</h4>
              <ul>{g.items.map(([n, d]) => <li key={n}><b>{n}</b>{d && <span> – {d}</span>}</li>)}</ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
