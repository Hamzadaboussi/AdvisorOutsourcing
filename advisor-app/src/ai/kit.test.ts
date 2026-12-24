import { describe, expect, it } from 'vitest';
import { birthFrom, drawFor, expressionOf, kitText, lifePath, modeSheets, moonOf, nextOf, pickModes, sunSign } from './kit';

describe('the reading kit', () => {
  it('draws the same cards for the same chat and different cards for another', () => {
    expect(drawFor('s-1')).toEqual(drawFor('s-1'));
    expect(drawFor('s-1').tarot).not.toEqual(drawFor('s-2').tarot);
    expect(new Set(drawFor('s-1').tarot.map((c) => c.replace(' (reversed)', ''))).size).toBe(9);
  });
  it('gives the next draws the advisor has not named yet', () => {
    const d = ['The Star', 'Two of Cups (reversed)', 'The Moon', 'Ten of Wands'];
    expect(nextOf(d, ['the star shows hope'], 2)).toEqual(['Two of Cups (reversed)', 'The Moon']);
  });
  it('puts the moon where the calendar says', () => {
    expect(moonOf(new Date(Date.UTC(2000, 0, 6, 18, 14))).phase).toBe('new moon');
    expect(moonOf(new Date(Date.UTC(2000, 0, 21, 4, 40))).phase).toBe('full moon');
    expect(moonOf(new Date(Date.UTC(2000, 0, 6, 18, 14))).toFull).toBeGreaterThan(13);
  });
  it('reads a date of birth in the usual writings', () => {
    expect(birthFrom('born 12/03/1994')).toMatchObject({ day: 12, month: 3, year: 1994 });
    expect(birthFrom('25.3.1990')).toMatchObject({ day: 25, month: 3, year: 1990 });
    expect(birthFrom('3/25/1990')).toMatchObject({ day: 25, month: 3, year: 1990 });
    expect(birthFrom('i was born on 5 march 1991')).toMatchObject({ day: 5, month: 3, year: 1991 });
    expect(birthFrom('march 5, 1991')).toMatchObject({ day: 5, month: 3, year: 1991 });
    expect(birthFrom('hello there')).toBeNull();
  });
  it('works out the numbers', () => {
    expect(lifePath({ day: 12, month: 3, year: 1994 })).toBe(11);
    expect(lifePath({ day: 1, month: 1, year: 2000 })).toBe(4);
    expect(expressionOf('Ann')).toBe(11);   // 1 + 5 + 5 = 11, a master number that stays
    expect(expressionOf('Bob')).toBe(1);    // 2 + 6 + 2 = 10 -> 1
  });
  it('knows the sun sign around the changes', () => {
    expect(sunSign({ day: 5, month: 1, year: 1990 })).toBe('Capricorn');
    expect(sunSign({ day: 12, month: 3, year: 1994 })).toBe('Pisces');
    expect(sunSign({ day: 25, month: 3, year: 1994 })).toBe('Aries');
    expect(sunSign({ day: 22, month: 12, year: 1994 })).toBe('Capricorn');
  });
  it('picks the tool that fits the client, and one by the chat otherwise', () => {
    expect(pickModes('do you think i had a past life', 's-1', false)).toContain('pastlife');
    expect(pickModes('what runes say about it', 's-1', false)).toContain('runes');
    expect(pickModes('who am i really', 's-1', false)).toContain('personality');
    expect(pickModes('my ex wants me back?', 's-1', false)).toHaveLength(1);
    expect(pickModes('my ex wants me back?', 's-1', false)).toEqual(pickModes('my ex wants me back?', 's-1', false));
  });
  it('builds the facts and the tool sheets', () => {
    const k = kitText({ sessionId: 's-1', modes: ['tarot', 'numerology'], said: [], clientText: 'born 12/03/1994', name: 'Ann', now: new Date(Date.UTC(2026, 11, 24)) });
    expect(k).toMatch(/Moon today/);
    expect(k).toMatch(/Cards turned/);
    expect(k).toMatch(/Life path 11/);
    const all = '## tarot\nT text\n\n## runes\nR text';
    expect(modeSheets(all, ['runes'])).toBe('TOOL: runes\nR text');
  });
});
