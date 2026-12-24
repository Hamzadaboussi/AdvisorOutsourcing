import { realName, casual, addsNothing, isNudge, isRepeat, stageOf } from './useAutopilot';
import { describe, expect, it } from 'vitest';
import type { Msg } from '../state/types';
import { SENSITIVE, autoPrompt, isMeta, parseReply, pickShape, unreadOf } from './useAutopilot';

const m = (id: string, dir: 'in' | 'out' | 'sys', text: string): Msg => ({ id, dir, text, ts: '2026-01-01T10:00:00Z' });

describe('automatic reply prompt', () => {
  const base = { seer: 'SEER SHEET', tools: 'TOOL: tarot', kit: 'KIT FACTS', name: 'Tarek', file: 'FILE', convo: 'Client: hi', unread: ['hi'], shape: { kind: 'lines' as const, n: 2 }, steers: [] as string[], proactive: false, merged: false, stage: 'read' as const, emoji: false };
  it('puts the advisor direction first and names the client', () => {
    const p = autoPrompt({ ...base, steers: ['be warmer', 'ask about his boss'] });
    expect(p).toContain('LIVE DIRECTION FROM THE ADVISOR');
    expect(p).toContain('- ask about his boss');
    expect(p).toContain('SEER SHEET');
    expect(p).toContain('Tarek');
    expect(p.indexOf('LIVE DIRECTION')).toBeLessThan(p.indexOf('CHAT (latest last)'));
  });
  it('asks for the chosen shape and lists what the client wrote', () => {
    expect(autoPrompt(base)).toContain('exactly 2 short messages');
    expect(autoPrompt({ ...base, shape: { kind: 'para', n: 1 } })).toContain('short paragraph');
    expect(autoPrompt({ ...base, shape: { kind: 'lines', n: 1 } })).toContain('ONE short message');
    const p = autoPrompt({ ...base, unread: ['is that a yes or no', 'how long do i have'] });
    expect(p).toContain('2 messages');
    expect(p).toContain('- how long do i have');
  });
  it('tells the AI when it is folding new messages into an answer it had started', () => {
    expect(autoPrompt({ ...base, merged: true })).toContain('already answering');
    expect(autoPrompt({ ...base, unread: [], proactive: true })).toContain('new direction');
  });
  it('never stops for what the client writes, the advisor decides', () => {
    expect(SENSITIVE.test('honestly i want to die')).toBe(false);
    expect(SENSITIVE.test('i feel lost about my job')).toBe(false);
  });
});

describe('what the client wrote since the last answer', () => {
  it('collects every client message after the advisor last wrote, ignoring system lines', () => {
    const u = unreadOf([m('1', 'in', 'hello'), m('2', 'out', 'hi'), m('3', 'in', 'a'), m('4', 'sys', 'note'), m('5', 'in', 'b')]);
    expect(u.map((x) => x.id)).toEqual(['3', '5']);
    expect(unreadOf([m('1', 'in', 'x'), m('2', 'out', 'y')])).toEqual([]);
  });
});

describe('the shape of an answer varies', () => {
  const draw = (unread: string[], steers: string[] = [], n = 4000) => {
    const out: Record<string, number> = {};
    for (let i = 0; i < n; i++) { const sh = pickShape(unread, steers, () => (i + 0.5) / n); const k = sh.kind === 'para' ? 'para' : String(sh.n); out[k] = (out[k] ?? 0) + 1; }
    return out;
  };
  it('a one-word message mostly gets one short line, a long one gets lines or a paragraph', () => {
    const short = draw(['ok']);
    expect(short['1']).toBeGreaterThan(short['2'] ?? 0);
    expect(short['para'] ?? 0).toBe(0);
    const long = draw(['my ex left me three months ago and i keep checking my phone and i cannot sleep and i do not know what to do anymore']);
    expect(long['para']).toBeGreaterThan(long['1']);
    expect(Object.keys(long).length).toBeGreaterThanOrEqual(4);
  });
  it('a direction can ask for short or long', () => {
    expect(pickShape(['hello there my friend how are you today'], ['Shorter'])).toEqual({ kind: 'lines', n: 1 });
    expect(pickShape(['ok'], ['explain in a paragraph'])).toEqual({ kind: 'para', n: 1 });
  });
});

describe('cutting the model answer to the shape', () => {
  it('keeps only the number of lines asked for', () => {
    expect(parseReply('one\n\ntwo\n\nthree', { kind: 'lines', n: 2 })).toEqual(['one', 'two']);
  });
  it('joins a paragraph into one message and caps it', () => {
    expect(parseReply('first part.\nsecond part.', { kind: 'para', n: 1 })).toEqual(['first part. second part.']);
    const long = Array.from({ length: 200 }, (_, i) => `w${i}`).join(' ') + '.';
    expect(parseReply(long, { kind: 'para', n: 1 })[0].split(' ').length).toBeLessThanOrEqual(75);
  });
  it('returns nothing for an empty answer', () => { expect(parseReply('   ', { kind: 'lines', n: 2 })).toEqual([]); });
});

describe('replies that must never reach the client', () => {
  it('blocks refusals and talk about the client in the third person', () => {
    expect(isMeta(["I won't write the hook version. It's meant to keep someone worried."], 'Omar')).toBe(true);
    expect(isMeta(['Omar has said the charges are eating his credit.'], 'Omar')).toBe(true);
    expect(isMeta(['The client seems upset'], 'Omar')).toBe(true);
    expect(isMeta(["I didn't write the new-moon timing or the certainty."], 'Omar')).toBe(true);
    expect(isMeta(['heads up before the draft: I wrote these messages to be honest'], 'Omar')).toBe(true);
    expect(isMeta(['no, i won\'t apologise for that. the results come in january'], 'Omar')).toBe(true);
  });
  it('lets normal speech to the client through', () => {
    expect(isMeta(['I hear you, Omar. Rent stress is heavy.', 'What worries you most right now?'], 'Omar')).toBe(false);
  });
  it('the first message greets and does not read yet', () => {
    const p = autoPrompt({ seer: 's', tools: '', kit: 'k', name: 'Tariq', file: 'f', convo: '', unread: [], shape: { kind: 'lines', n: 1 }, steers: [], proactive: false, merged: false, stage: 'first', emoji: false });
    expect(p).toContain('your first message');
    expect(p).toContain('No reading yet');
  });
});
describe('a client who writes a lot gets a paragraph, not a stream', () => {
  it('a paragraph is the most likely shape for many unread messages', () => {
    let para = 0;
    for (let i = 0; i < 1000; i++) if (pickShape(['a', 'b', 'c', 'd'], [], () => (i + 0.5) / 1000).kind === 'para') para++;
    expect(para).toBeGreaterThan(350);
  });
});

describe('what an automatic reply may send', () => {
  it('does not greet a placeholder as a name', () => { expect(realName('Client')).toBe(''); expect(realName('Malik')).toBe('Malik'); });
  it('types casually', () => {
    expect(casual('Three years is a long stretch.')).toBe('three years is a long stretch');
    expect(casual("I'm here for you.")).toBe("I'm here for you");
  });
  it('drops a filler and a near copy, keeps something new', () => {
    const said = ['2027 leans good for you two, i feel it ,,, things get steadier around spring'];
    expect(addsNothing("ohh you're back my dear ,,, i'm right here", [])).toBe(true);
    expect(addsNothing('hmm ok so 2027 leans good, i feel it ,,, steadier around spring', said)).toBe(true);
    expect(addsNothing('i feel the wedding talk would make it heavier, keep it soft this week', said)).toBe(false);
  });
});

describe('nudges', () => {
  it('a nudge is not a new question', () => {
    for (const t of ['hello?? still there', 'the timer is literally running', 'ok im done waiting, not paying for silence lol']) expect(isNudge(t)).toBe(true);
    for (const t of ['so is it the distance or is he over it', 'he texts like once a day now. used to be every night']) expect(isNudge(t)).toBe(false);
  });
});

describe('the stage of a chat', () => {
  it('listens first, reads when asked or after two exchanges, closes when time is short', () => {
    expect(stageOf({ advisorMsgs: 0, unread: ['hi'], first: true })).toBe('first');
    expect(stageOf({ advisorMsgs: 1, unread: ['my ex left me and i feel empty'] })).toBe('listen');
    expect(stageOf({ advisorMsgs: 1, unread: ['will he come back'] })).toBe('read');
    expect(stageOf({ advisorMsgs: 4, unread: ['hm ok'] })).toBe('read');
    expect(stageOf({ advisorMsgs: 4, unread: ['ok'], secondsLeft: 90 })).toBe('close');
  });
  it('the prompt carries the reminder, the emoji choice and no price talk', () => {
    const p = autoPrompt({ ...{ seer: 'S', tools: '', kit: 'K', name: 'Tarek', file: 'F', convo: 'C', unread: ['hi'], shape: { kind: 'lines' as const, n: 1 }, steers: [] as string[], proactive: false, merged: false }, stage: 'read', emoji: true });
    expect(p).toContain('REMINDER');
    expect(p).toContain('one fitting emoji');
    expect(autoPrompt({ seer: 'S', tools: '', kit: 'K', name: 'Tarek', file: 'F', convo: 'C', unread: ['hi'], shape: { kind: 'lines', n: 1 }, steers: [], proactive: false, merged: false, stage: 'read', emoji: false })).toContain('No emoji');
  });
});

describe('only an exact repeat is dropped', () => {
  it('keeps new wording about the same card, drops the same line twice', () => {
    const said = ['the star is here for you and it points to the next few weeks'];
    expect(isRepeat('the star is here for you and it points to the next few weeks', said)).toBe(true);
    expect(isRepeat('the star says the quiet period is nearly over, watch thursday', said)).toBe(false);
  });
  it('soft punctuation: no exclamation marks', () => { expect(casual('That is so true!!')).toBe('that is so true'); });
});
