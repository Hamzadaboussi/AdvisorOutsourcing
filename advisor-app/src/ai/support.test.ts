import { describe, expect, it } from 'vitest';
import { parseAngles, parseHint, parseIdeas, parseWrap, SUPPORT } from './support';

describe('hint parsing', () => {
  it('keeps at most three directions', () => {
    const h = parseHint(JSON.stringify({ need: 'To feel heard', intent: 'ask', risk: 'none', directions: [1, 2, 3, 4].map((i) => ({ move: 'ask', title: 'T' + i, why: 'w' })), avoid: 'No promises' }));
    expect(h?.directions).toHaveLength(3);
  });
  it('shows nothing for unusable answers', () => {
    expect(parseHint('not json')).toBeNull();
    expect(parseHint(JSON.stringify({ need: 'x', directions: [] }))).toBeNull();
    expect(parseHint(JSON.stringify({ directions: [{ title: 'a' }] }))).toBeNull();
  });
  it('passes a care risk through and treats unknown values as none', () => {
    const d = [{ move: 'ask', title: 'Ask', why: 'w' }];
    expect(parseHint(JSON.stringify({ need: 'n', risk: 'care', directions: d }))?.risk).toBe('care');
    expect(parseHint(JSON.stringify({ need: 'n', risk: 'weird', directions: d }))?.risk).toBe('none');
  });
});

describe('angles, wrap-up, ideas', () => {
  it('keeps three angles and rejects empty ones', () => {
    expect(parseAngles(JSON.stringify({ angles: [{ label: 'a', text: 'x' }, { label: 'b', text: 'y' }, { label: 'c', text: 'z' }, { label: 'd', text: 'w' }] }))?.angles).toHaveLength(3);
    expect(parseAngles('{"angles":[]}')).toBeNull();
  });
  it('wrap needs a summary and caps the lists', () => {
    expect(parseWrap('{"facts":["a"]}')).toBeNull();
    const w = parseWrap(JSON.stringify({ summary: 'ok', facts: ['1', '2', '3', '4', '5'], told: [], reminder: { text: 'ask', days: 400 } }));
    expect(w?.facts).toHaveLength(4);
    expect(w?.reminder?.days).toBe(90);
  });
  it('ideas fall back to an empty list', () => { expect(parseIdeas('nope')).toEqual([]); });
});

describe('support lines', () => { it('every country has an emergency line', () => { for (const c of SUPPORT) expect(c.lines.some((l) => /emergency/i.test(l.name))).toBe(true); }); });
