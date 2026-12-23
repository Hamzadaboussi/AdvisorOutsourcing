import { describe, expect, it } from 'vitest';
import { scoreOf } from './score';

const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 10, 0, s)).toISOString();

describe('scoreOf', () => {
  it('is strong for fast answers to every message and a relieved client', () => {
    const s = scoreOf([{ dir: 'in', ts: at(0) }, { dir: 'out', ts: at(20) }, { dir: 'in', ts: at(60) }, { dir: 'out', ts: at(80) }], 'Relieved');
    expect(s.total).toBe(100);
    expect(s.label).toBe('Strong');
    expect(s.medianReplySec).toBe(20);
  });
  it('drops for slow replies, unanswered messages and an upset client', () => {
    const s = scoreOf([{ dir: 'in', ts: at(0) }, { dir: 'out', ts: at(200) }, { dir: 'in', ts: at(300) }], 'Upset');
    expect(s.total).toBeLessThan(40);
    expect(s.label).toBe('Needs a look');
    expect(s.parts.find((p) => p.key === 'answered')!.detail).toBe('1 of 2');
  });
  it('counts a burst of client messages as one turn', () => {
    const s = scoreOf([{ dir: 'in', ts: at(0) }, { dir: 'in', ts: at(5) }, { dir: 'out', ts: at(40) }], '');
    expect(s.clientTurns).toBe(1);
    expect(s.answered).toBe(1);
  });
  it('has no score when the client never wrote', () => {
    expect(scoreOf([{ dir: 'out', ts: at(0) }], '').total).toBeNull();
  });
});
