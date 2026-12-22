import { describe, expect, it } from 'vitest';
import type { Msg } from '../state/types';
import { dangerOf, riskOf, worse } from './danger';

const m = (id: string, text: string): Msg => ({ id, dir: 'in', text, ts: '2026-01-01T10:00:00Z' });

describe('danger signs', () => {
  it.each([
    "I'm becoming afraid of him",
    'he threw a bottle across the room',
    'he smashed my phone',
    "I don't want to be here anymore",
    'i want to die',
    "last time he smashed my phone because i asked who he was texting",
    'my husband hit me again',
    'she wont let me leave the house',
    'he takes my phone and my money',
  ])('care: %s', (t) => expect(riskOf(t)).toBe('care'));

  it.each([
    'he scares me sometimes',
    'he gets so angry',
    'my boyfriend is so jealous',
    "i'm walking on eggshells at home",
  ])('check: %s', (t) => expect(riskOf(t)).toBe('check'));

  it.each([
    "I'm afraid he will forget my birthday",
    'I threw a party',
    "I'm scared of the exam",
    'he is so happy about the new job',
    'i feel lost about my career',
    'my mom threw me a surprise party',
  ])('none: %s', (t) => expect(riskOf(t)).toBe('none'));

  it('takes the worst level across recent messages and respects a dismissal', () => {
    const msgs = [m('1', 'he gets so angry'), m('2', 'ok'), m('3', 'last time he smashed my phone')];
    expect(dangerOf(msgs).level).toBe('care');
    expect(dangerOf(msgs, new Set(['3'])).level).toBe('check');
    expect(dangerOf(msgs, new Set(['1', '3'])).level).toBe('none');
  });
  it('combines two sources of risk', () => {
    expect(worse('check', 'care')).toBe('care');
    expect(worse('none', 'check')).toBe('check');
  });
});
