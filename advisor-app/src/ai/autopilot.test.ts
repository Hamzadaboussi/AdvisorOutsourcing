import { describe, expect, it } from 'vitest';
import { SENSITIVE, autoPrompt } from './useAutopilot';

describe('automatic reply prompt', () => {
  const base = { style: 'STYLE', studio: 'Write for {name}', name: 'Tarek', file: 'FILE', convo: 'Client: hi', steers: [] as string[], proactive: false };
  it('puts the advisor direction first and names the client', () => {
    const p = autoPrompt({ ...base, steers: ['be warmer', 'ask about his boss'] });
    expect(p).toContain('LIVE DIRECTION FROM THE ADVISOR');
    expect(p).toContain('- ask about his boss');
    expect(p).toContain('Write for Tarek');
    expect(p.indexOf('LIVE DIRECTION')).toBeLessThan(p.indexOf('CHAT (latest last)'));
  });
  it('has no direction block when there is none, and a proactive variant', () => {
    expect(autoPrompt(base)).not.toContain('LIVE DIRECTION');
    expect(autoPrompt({ ...base, proactive: true })).toContain('new direction');
  });
  it('recognises serious messages so the AI stops', () => {
    expect(SENSITIVE.test('honestly i want to die')).toBe(true);
    expect(SENSITIVE.test('i feel lost about my job')).toBe(false);
  });
});
