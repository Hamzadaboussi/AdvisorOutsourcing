/**
 * The reading kit: everything that can be worked out or drawn by code is done here, so the model only interprets it.
 * Cards, runes, the moon, and the numbers of a date of birth and a name. Nothing here calls the AI.
 */

export type Mode = 'tarot' | 'numerology' | 'personality' | 'pastlife' | 'runes';

const MAJOR = ['The Fool', 'The Magician', 'The High Priestess', 'The Empress', 'The Emperor', 'The Hierophant', 'The Lovers', 'The Chariot', 'Strength', 'The Hermit', 'Wheel of Fortune', 'Justice', 'The Hanged Man', 'Death', 'Temperance', 'The Devil', 'The Tower', 'The Star', 'The Moon', 'The Sun', 'Judgement', 'The World'];
const RANKS = ['Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Page', 'Knight', 'Queen', 'King'];
const SUITS = ['Cups', 'Wands', 'Swords', 'Pentacles'];
export const DECK: string[] = [...MAJOR, ...SUITS.flatMap((s) => RANKS.map((r) => `${r} of ${s}`))];

export const RUNES = ['Fehu', 'Uruz', 'Thurisaz', 'Ansuz', 'Raidho', 'Kenaz', 'Gebo', 'Wunjo', 'Hagalaz', 'Nauthiz', 'Isa', 'Jera', 'Eihwaz', 'Perthro', 'Algiz', 'Sowilo', 'Tiwaz', 'Berkano', 'Ehwaz', 'Mannaz', 'Laguz', 'Ingwaz', 'Dagaz', 'Othala'];
/** Runes that look the same upside down have no reversed reading. */
const NO_REVERSE = new Set(['Gebo', 'Hagalaz', 'Isa', 'Jera', 'Eihwaz', 'Sowilo', 'Ingwaz', 'Dagaz']);

/** A small seeded random generator: the same chat always gets the same draw, a different chat a different one. */
export function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: T[], rnd: () => number): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export interface Draw { tarot: string[]; runes: string[] }
/** The cards and runes turned for one chat, in order. */
export function drawFor(sessionId: string): Draw {
  const rnd = seeded('draw:' + sessionId);
  const tarot = shuffled(DECK, rnd).slice(0, 9).map((c) => (rnd() < 0.3 ? c + ' (reversed)' : c));
  const runes = shuffled(RUNES, rnd).slice(0, 6).map((r) => (!NO_REVERSE.has(r) && rnd() < 0.3 ? r + ' (reversed)' : r));
  return { tarot, runes };
}

const plain = (t: string): string => t.toLowerCase().replace(/\(reversed\)/g, '').replace(/^the /, '').trim();
/** The next draws that the advisor has not already named in this chat. */
export function nextOf(list: string[], said: string[], n = 3): string[] {
  const text = said.join(' ').toLowerCase();
  return list.filter((c) => !text.includes(plain(c))).slice(0, n);
}

// ---- the moon ----
const SYNODIC = 29.530588853;
const NEW_MOON_REF = Date.UTC(2000, 0, 6, 18, 14);   // a known new moon
export function moonOf(now: Date): { phase: string; age: number; toFull: number; toNew: number } {
  const days = (now.getTime() - NEW_MOON_REF) / 86400000;
  const age = ((days % SYNODIC) + SYNODIC) % SYNODIC;
  const phase = age < 1.85 || age >= 27.68 ? 'new moon' : age < 5.54 ? 'waxing crescent' : age < 9.23 ? 'first quarter' : age < 12.91 ? 'waxing gibbous' : age < 16.61 ? 'full moon' : age < 20.3 ? 'waning gibbous' : age < 23.99 ? 'last quarter' : 'waning crescent';
  const half = SYNODIC / 2;
  const fix = (d: number): number => (d > SYNODIC - 1.5 ? 0 : Math.round(d));   // within a day or so of the moon itself counts as now
  return { phase, age, toFull: fix(((half - age) % SYNODIC + SYNODIC) % SYNODIC), toNew: fix(SYNODIC - age) };
}

// ---- numbers ----
const reduce = (n: number): number => { while (n > 9 && n !== 11 && n !== 22 && n !== 33) n = String(n).split('').reduce((s, d) => s + Number(d), 0); return n; };
export interface Birth { day: number; month: number; year: number; assumed?: boolean }
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** A date of birth written by the client: 12/03/1994, 12.3.94, 12 march 1994 or march 12, 1994. */
export function birthFrom(text: string): Birth | null {
  const num = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/.exec(text);
  if (num) {
    let a = Number(num[1]), b = Number(num[2]), y = Number(num[3]);
    if (y < 100) y += y > 30 ? 1900 : 2000;
    let day = a, month = b, assumed = false;
    if (a > 12 && b <= 12) { day = a; month = b; }
    else if (b > 12 && a <= 12) { day = b; month = a; }
    else assumed = a <= 12 && b <= 12 && a !== b;
    return day >= 1 && day <= 31 && month >= 1 && month <= 12 && y > 1900 && y <= new Date().getFullYear() ? { day, month, year: y, assumed } : null;
  }
  const m1 = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS.join('|')})[a-z]*\\.?,?\\s+(\\d{4})\\b`, 'i').exec(text);
  const m2 = new RegExp(`\\b(${MONTHS.join('|')})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i').exec(text);
  const p = m1 ? { day: Number(m1[1]), m: m1[2], y: Number(m1[3]) } : m2 ? { day: Number(m2[2]), m: m2[1], y: Number(m2[3]) } : null;
  if (!p) return null;
  const month = MONTHS.indexOf(p.m.toLowerCase().slice(0, 3)) + 1;
  return p.day >= 1 && p.day <= 31 && p.y > 1900 && p.y <= new Date().getFullYear() ? { day: p.day, month, year: p.y } : null;
}
export const lifePath = (b: Birth): number => reduce(reduce(b.day) + reduce(b.month) + reduce(String(b.year).split('').reduce((s, d) => s + Number(d), 0)));
const PYTH: Record<string, number> = {};
'abcdefghijklmnopqrstuvwxyz'.split('').forEach((c, i) => { PYTH[c] = (i % 9) + 1; });
/** The expression number of a name (every letter counted). */
export const expressionOf = (name: string): number | null => {
  const letters = name.toLowerCase().replace(/[^a-z]/g, '');
  return letters.length ? reduce(letters.split('').reduce((s, c) => s + PYTH[c], 0)) : null;
};
/** [month, the day the new sign starts, the sign that starts then]; before that day the previous month's sign still holds. */
const SIGNS: [number, number, string][] = [[1, 20, 'Aquarius'], [2, 19, 'Pisces'], [3, 21, 'Aries'], [4, 20, 'Taurus'], [5, 21, 'Gemini'], [6, 21, 'Cancer'], [7, 23, 'Leo'], [8, 23, 'Virgo'], [9, 23, 'Libra'], [10, 23, 'Scorpio'], [11, 22, 'Sagittarius'], [12, 22, 'Capricorn']];
export const sunSign = (b: Birth): string => { const s = SIGNS[b.month - 1]; return b.day < s[1] ? SIGNS[(b.month + 10) % 12][2] : s[2]; };

// ---- which tool fits ----
/** The specialist tools that fit what the client said; with nothing clear, the chat's own seed picks one so chats differ. */
export function pickModes(clientText: string, sessionId: string, haveBirth: boolean): Mode[] {
  const t = clientText.toLowerCase();
  const out: Mode[] = [];
  if (/past life|previous life|former life|reincarn|regress|soul memory|karm/.test(t)) out.push('pastlife');
  if (/who am i|my personality|my nature|my character|why am i (like|so)|my strengths?|my weakness|what am i (like|meant)|real me/.test(t)) out.push('personality');
  if (/numerolog|life path|birth ?date|date of birth|born (on|in)|my number|lucky number|\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/.test(t) || haveBirth) out.push('numerology');
  if (/\brunes?\b|norse|viking|odin|futhark/.test(t)) out.push('runes');
  if (/tarot|\bcards?\b|spread/.test(t)) out.push('tarot');
  if (out.length) return out.slice(0, 2);
  const r = seeded('mode:' + sessionId)();
  return [r < 0.5 ? 'tarot' : r < 0.72 ? 'runes' : r < 0.88 ? 'numerology' : 'personality'];
}

/** The part of the modes text that belongs to the given tools. */
export function modeSheets(all: string, modes: Mode[]): string {
  const parts = all.split(/^## /m).map((x) => x.trim()).filter(Boolean);
  return parts.filter((p) => modes.includes(p.split('\n')[0].trim() as Mode)).map((p) => 'TOOL: ' + p).join('\n\n');
}

/** The facts for this chat, as the platform worked them out. */
export function kitText(o: { sessionId: string; modes: Mode[]; said: string[]; clientText: string; name: string; now?: Date }): string {
  const now = o.now ?? new Date();
  const moon = moonOf(now);
  const lines: string[] = [`Moon today: ${moon.phase}; next full moon in about ${moon.toFull} days, next new moon in about ${moon.toNew} days (use it only when a reading speaks of cycles).`];
  const d = drawFor(o.sessionId);
  if (o.modes.includes('tarot')) { const n = nextOf(d.tarot, o.said); lines.push(n.length ? `Cards turned for this chat, in order, not yet named by you: ${n.join(' | ')}` : 'All cards turned for this chat are used: talk about what they showed, do not name a new one.'); }
  if (o.modes.includes('runes')) { const n = nextOf(d.runes, o.said); lines.push(n.length ? `Runes drawn for this chat, in order, not yet named by you: ${n.join(' | ')}` : 'All runes drawn for this chat are used: talk about what they showed, do not name a new one.'); }
  if (o.modes.includes('numerology') || o.modes.includes('personality')) {
    const b = birthFrom(o.clientText);
    if (b) {
      const ex = expressionOf(o.name);
      lines.push(`Date of birth given by the client: ${b.day}/${b.month}/${b.year}${b.assumed ? ' (day first assumed)' : ''}. Life path ${lifePath(b)}${ex ? `, expression number of the name "${o.name}" ${ex}` : ''}, sun sign ${sunSign(b)}.`);
    } else lines.push('The client has not given a date of birth yet. If the numbers are your tool, ask for it once, as the way you work.');
  }
  return lines.join('\n');
}
