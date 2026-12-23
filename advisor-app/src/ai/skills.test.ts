import { describe, expect, it } from 'vitest';
import { SKILL_GROUPS } from './skills';
import skillsMd from '../../../backend/src/main/resources/ai/skills.md?raw';

describe('skills', () => {
  const shipped = skillsMd.replace(/\s+/g, ' ');
  it('the AI text carries every skill the owner listed, with their definition', () => {
    for (const g of SKILL_GROUPS) for (const [n, d] of g.items) {
      expect(shipped).toContain(n);
      if (d) expect(shipped).toContain(d.replace(/\.$/, ''));
    }
  });
});
