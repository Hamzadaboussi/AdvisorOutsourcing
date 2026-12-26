import { SKILL_GROUPS } from '../ai/skills';
import { Sheet } from './Sheet';

export function SkillsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="My skills" onClose={onClose} tall>
      <p className="small muted">What you read with. The AI knows all of these and picks the one that fits what the client asks. You can edit how it uses them in AI settings, under Skills.</p>
      <div className="pms skl">
        {SKILL_GROUPS.map((g) => (
          <section key={g.title}>
            <h4>{g.title}</h4>
            <ul>{g.items.map(([n, d]) => <li key={n}><b>{n}</b>{d && <span> – {d}</span>}</li>)}</ul>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
