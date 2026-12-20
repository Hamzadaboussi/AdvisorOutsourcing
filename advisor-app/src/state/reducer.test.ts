import { describe, expect, it } from 'vitest';
import { reducer as reduce } from './reducer';
import { initialState } from './types';

const ev = (seq: number, type: string, data: Record<string, unknown>) => ({ type: 'event' as const, ev: { seq, type, ...data } as never });
const me = { ...initialState, me: { id: 'adv-x', name: 'X' } } as typeof initialState;

describe('reducer', () => {
  it('ignores events already seen (replay after reconnect)', () => {
    let s = reduce(me, ev(5, 'presence', { advisorId: 'adv-x', state: 'ONLINE' }));
    s = reduce(s, ev(5, 'presence', { advisorId: 'adv-x', state: 'OFFLINE' }));
    expect(s.presence).toBe('ONLINE');
  });
  it('clock action only moves the offset and keeps messages', () => {
    const s0 = initialState;
    const s = reduce(s0, { type: 'clock', serverTime: new Date(Date.now() + 5000).toISOString() });
    expect(Math.abs(s.clockOffsetMs - 5000)).toBeLessThan(200);
    expect(s.sessions).toBe(s0.sessions);
  });
});
