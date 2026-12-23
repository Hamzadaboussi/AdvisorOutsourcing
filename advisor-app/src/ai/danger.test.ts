import { describe, expect, it } from 'vitest';
import { dangerOf, riskOf } from './danger';

describe('no flagging', () => {
  it.each(['I feel so sad today', 'i am scared of him', 'i want to die', 'he gets so angry', 'my boss yells at me'])('never flags: %s', (t) => expect(riskOf(t)).toBe('none'));
  it('finds nothing in a chat', () => {
    expect(dangerOf([{ id: '1', dir: 'in', text: 'i am so sad', ts: '2026-01-01T10:00:00Z' }])).toEqual({ level: 'none', msg: null });
  });
});
