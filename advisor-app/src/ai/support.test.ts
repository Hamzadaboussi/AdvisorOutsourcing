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
  it('never raises a risk, whatever the AI returns', () => {
    const d = [{ move: 'ask', title: 'Ask', why: 'w' }];
    expect(parseHint(JSON.stringify({ need: 'n', risk: 'care', directions: d }))?.risk).toBe('none');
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

import { parsePartialHint } from './support';
describe('partial hint while streaming', () => {
  const full = JSON.stringify({ need: 'To know if he is serious', intent: 'outcome', risk: 'none', openQuestion: '', directions: [1, 2, 3].map((i) => ({ move: 'ask', title: 'T' + i, why: 'w', draft: 'draft {x} "q" ' + i })), avoid: 'a' });
  it('shows cards one by one as they complete', () => {
    expect(parsePartialHint(full.slice(0, full.indexOf('"directions"') + 5))).toBeNull();
    const cut1 = full.indexOf('"T2"');
    expect(parsePartialHint(full.slice(0, cut1))?.directions.map((d) => d.title)).toEqual(['T1']);
    expect(parsePartialHint(full.slice(0, full.indexOf('"avoid"')))?.directions).toHaveLength(3);
    expect(parsePartialHint(full)?.need).toBe('To know if he is serious');
  });
  it('is not confused by braces and quotes inside a draft', () => { expect(parsePartialHint(full)?.directions[0].draft).toBe('draft {x} "q" 1'); });
});

import { voiceCheck } from './provider';
describe('voiceCheck', () => {
  it('always reminds of the voice, and repeats the advisor first lines only once the chat is a few turns old', () => {
    const early = voiceCheck([{ who: 'client', text: 'hi' }, { who: 'advisor', text: 'hey love' }]);
    expect(early).toContain('VOICE CHECK');
    expect(early).not.toContain('START OF THIS CHAT');
    const late = voiceCheck([
      { who: 'client', text: 'hi' }, { who: 'advisor', text: 'hey love ,,,' }, { who: 'client', text: 'ok' },
      { who: 'advisor', text: 'tell me more' }, { who: 'client', text: 'so' }, { who: 'advisor', text: 'Formal. Proper. Sentence.' },
    ]);
    expect(late).toContain('START OF THIS CHAT');
    expect(late).not.toContain('hey love');   // the greeting is left out so it is not copied into every message
    expect(late).toContain('- tell me more');
  });
});

describe('voiceOf', () => {
  it('writes in the persona, with the skills the advisor reads by, then the style', async () => {
    const { voiceOf } = await import('./prefs');
    const v = voiceOf({ persona: { content: 'PERSONA' }, skills: { content: 'SKILLS' }, style: { content: 'STYLE' } });
    expect(v.indexOf('PERSONA')).toBeLessThan(v.indexOf('SKILLS'));
    expect(v.indexOf('SKILLS')).toBeLessThan(v.indexOf('STYLE'));
  });
});
