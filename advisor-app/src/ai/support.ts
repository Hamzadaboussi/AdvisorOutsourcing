import type { Turn } from './provider';
import { voiceCheck } from './provider';
import type { Risk } from './danger';

/** The three AI helpers around the advisor: a hint above the reply box, "Help me say it", and the notes after a chat. */
export const MOVES = ['reflect_feeling', 'ask_one_question', 'answer_directly', 'take_blame_off', 'new_view', 'small_step', 'pull_card', 'follow_up'] as const;
export type Move = (typeof MOVES)[number];
export const INTENTS = ['feelings', 'outcome', 'timing', 'reason', 'action', 'loyalty', 'self_worth', 'career_money', 'other'] as const;

export interface Direction { move: string; title: string; why: string; draft: string }
export interface Hint { need: string; intent: string; risk: Risk; openQuestion: string; directions: Direction[]; avoid: string }
export interface Angle { label: string; text: string }
export interface Recap { consent: boolean; sessions?: number; last: { summary: string; mood?: string; at: string } | null; told: { body: string; at: string }[]; ask: { body: string; dueAt: string } | null }
export interface WrapDraft { summary: string; facts: string[]; told: string[]; reminder: { text: string; days: number } | null }

const clip = (x: unknown, m: number): string => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, m);
const turnsText = (turns: Turn[], n: number): string => turns.slice(-n).map((t) => (t.who === 'client' ? 'Client: ' : 'Advisor: ') + t.text).join('\n');

export function recapText(r: Recap | null): string {
  if (!r || !r.consent) return '';
  const parts: string[] = [];
  if (r.last) parts.push(`Last session (${r.last.at.slice(0, 10)}): ${r.last.summary}`);
  if (r.told.length) parts.push('What the advisor told them before: ' + r.told.map((t) => `${t.at.slice(0, 10)}: ${t.body}`).join(' | '));
  if (r.ask) parts.push('To ask about: ' + r.ask.body);
  return parts.length ? `WHAT THE ADVISOR REMEMBERS (the client agreed to notes):\n${parts.join('\n')}\n` : '';
}

export function hintPrompt(o: { style: string; coach: string; name: string; file: string; turns: Turn[]; recap: Recap | null; ask?: string; typed?: string }): string {
  const extra = (o.ask ? `\nTHE ADVISOR ASKS FOR: ${o.ask}\nAll 3 directions must follow this request, each a different path.` : '') + (o.typed ? `\nTHE ADVISOR ALREADY TYPED (keep their meaning and words in at least one draft): ${o.typed}` : '') + `\n${voiceCheck(o.turns)}`;
  return `${o.coach}\n\n${o.style}\n\nCLIENT: ${o.name}. If you do not know their gender, avoid he and she.\nCLIENT CARD: ${o.file}\n${recapText(o.recap)}CHAT (latest last):\n${turnsText(o.turns, 8)}${extra}\n\n`
    + `Return ONLY this JSON, kept short:\n{"need":"what they are really asking, at most 8 words","intent":"one of ${INTENTS.join(' | ')}","risk":"none | check | care","openQuestion":"the client's last question if it is still unanswered, else empty",`
    + `"directions":[{"move":"one of ${MOVES.join(' | ')}","title":"2 to 6 words","why":"one short reason, 8 words at most","draft":"the message itself, 1 or 2 short lines, written as the advisor would send it, using this client's own words and details"}],"avoid":"one thing not to do, at most 10 words"}\n`
    + `At most 3 directions, each a different move and each with a real draft. When the client asks what will happen, one draft gives a reading as a possibility ("I feel…", "the cards lean toward…"), honest and warm, never a promise or a date. Write like a warm human advisor who knows this work, never like a bot or a therapist leaflet. If the advisor already started typing, one draft keeps their meaning and words. risk is "care" if the client fears a person and something happened or may harm themselves, "check" if it is unclear, else "none".`;
}

function json(raw: string): any | null {
  const a = raw.indexOf('{'), b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(raw.slice(a, b + 1)); } catch { return null; }
}

/** The model's answer as a hint, or null when it is not usable (then nothing is shown, never a made-up hint). */
export function parseHint(raw: string): Hint | null {
  const v = json(raw);
  if (!v || typeof v !== 'object') return null;
  const dirs = (Array.isArray(v.directions) ? v.directions : [])
    .filter((d: any) => d && d.title)
    .slice(0, 3)
    .map((d: any) => ({ move: clip(d.move, 40), title: clip(d.title, 48), why: clip(d.why, 120), draft: String(d.draft ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, 400) }));
  const need = clip(v.need, 80);
  if (!need || !dirs.length) return null;
  const risk: Risk = v.risk === 'care' ? 'care' : v.risk === 'check' ? 'check' : 'none';
  return { need, intent: clip(v.intent, 20), risk, openQuestion: clip(v.openQuestion, 120), directions: dirs, avoid: clip(v.avoid, 80) };
}

/** What can already be shown while the model is still writing: the need and every direction that is complete so far. */
export function parsePartialHint(raw: string): Hint | null {
  const at = raw.indexOf('"directions"');
  const head = at >= 0 ? raw.slice(0, at) : raw;
  const q = (k: string) => { const m = head.match(new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"')); try { return m ? String(JSON.parse('"' + m[1] + '"')) : ''; } catch { return ''; } };
  const dirs: Direction[] = [];
  if (at >= 0) {
    const body = raw.slice(raw.indexOf('[', at) + 1);
    let depth = 0, start = -1, inStr = false, esc = false;
    for (let i = 0; i < body.length && dirs.length < 3; i++) {
      const c = body[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{') { if (depth++ === 0) start = i; }
      else if (c === '}' && --depth === 0 && start >= 0) {
        try { const d = JSON.parse(body.slice(start, i + 1)); if (d && d.title) dirs.push({ move: clip(d.move, 40), title: clip(d.title, 48), why: clip(d.why, 120), draft: String(d.draft ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, 400) }); } catch { /* not complete yet */ }
        start = -1;
      } else if (c === ']' && depth === 0) break;
    }
  }
  if (!dirs.length) return null;
  const risk: Risk = q('risk') === 'care' ? 'care' : q('risk') === 'check' ? 'check' : 'none';
  return { need: clip(q('need'), 80), intent: clip(q('intent'), 20), risk, openQuestion: '', directions: dirs, avoid: '' };
}

export function anglesPrompt(o: { style: string; studio: string; name: string; file: string; turns: Turn[]; idea: string; tweak?: string; recap: Recap | null }): string {
  const tw = o.tweak ? `\nChange to make: ${o.tweak}. Apply it to all 3 angles.` : '';
  return `${o.studio.replace(/\{\{?name\}?\}/g, o.name)}\n\n${o.style}\n\nCLIENT: ${o.name}\nCLIENT CARD: ${o.file}\n${recapText(o.recap)}CHAT (latest last):\n${turnsText(o.turns, 8)}\n\nTHE ADVISOR'S IDEA: ${o.idea}${tw}\n\n`
    + `Return ONLY JSON: {"warning":"one line if the idea could hurt the client or promises an outcome, else empty","angles":[{"label":"2 to 3 words","text":"1 or 2 short lines the advisor could send"}]}\nExactly 3 angles.`;
}

export function parseAngles(raw: string): { warning: string; angles: Angle[] } | null {
  const v = json(raw);
  if (!v) return null;
  const angles = (Array.isArray(v.angles) ? v.angles : []).filter((a: any) => a && a.text).slice(0, 3).map((a: any) => ({ label: clip(a.label, 30) || 'Angle', text: String(a.text).replace(/[ \t]+/g, ' ').trim().slice(0, 400) }));
  return angles.length ? { warning: clip(v.warning, 160), angles } : null;
}

export function wrapPrompt(o: { style: string; name: string; file: string; turns: Turn[] }): string {
  return `You help a human advisor write notes after a chat. Draft only what the chat shows, never guess or add facts. Keep each item short and neutral.\n\n${o.style}\n\nCLIENT: ${o.name}\nCLIENT CARD: ${o.file}\nCHAT:\n${turnsText(o.turns, 60)}\n\n`
    + `Return ONLY JSON: {"summary":"2 or 3 short sentences: what happened and what the client will do","facts":["new facts the client told, at most 4"],"told":["what the advisor told the client that matters later, such as advice or any prediction with its date, at most 3"],"reminder":{"text":"one thing to ask next time","days":7} or null}`;
}

export function parseWrap(raw: string): WrapDraft | null {
  const v = json(raw);
  if (!v || !clip(v.summary, 500)) return null;
  const list = (x: unknown, n: number) => (Array.isArray(x) ? x : []).map((i) => clip(i, 300)).filter(Boolean).slice(0, n);
  const r = v.reminder && clip(v.reminder.text, 200) ? { text: clip(v.reminder.text, 200), days: Math.max(1, Math.min(90, Number(v.reminder.days) || 7)) } : null;
  return { summary: clip(v.summary, 500), facts: list(v.facts, 4), told: list(v.told, 3), reminder: r };
}

export function tarotPrompt(o: { style: string; name: string; card: string; turns: Turn[] }): string {
  return `${o.style}\n\nThe advisor really pulled the card ${o.card} for ${o.name}. Give 2 ideas for how to read it for this client, tied to what they said. A reading is a possibility, never a promise or a date.\nCHAT (latest last):\n${turnsText(o.turns, 8)}\n\nReturn ONLY JSON: {"ideas":["one short line each"]}`;
}
export function parseIdeas(raw: string): string[] {
  const v = json(raw);
  return v && Array.isArray(v.ideas) ? v.ideas.map((i: unknown) => clip(i, 220)).filter(Boolean).slice(0, 3) : [];
}

/** Support lines the app can show. Short, official, and to be checked by a person before launch: the AI never writes a number. */
export const SUPPORT: { country: string; lines: { name: string; number: string; url?: string }[] }[] = [
  { country: 'United States', lines: [{ name: 'Emergency', number: '911' }, { name: 'National Domestic Violence Hotline', number: '1-800-799-7233', url: 'https://www.thehotline.org' }, { name: '988 Suicide & Crisis Lifeline', number: '988', url: 'https://988lifeline.org' }] },
  { country: 'United Kingdom', lines: [{ name: 'Emergency', number: '999' }, { name: 'National Domestic Abuse Helpline', number: '0808 2000 247', url: 'https://www.nationaldahelpline.org.uk' }, { name: 'Samaritans', number: '116 123', url: 'https://www.samaritans.org' }] },
  { country: 'France', lines: [{ name: 'Emergency', number: '112' }, { name: 'Violences femmes info', number: '3919', url: 'https://www.service-public.fr' }] },
  { country: 'Germany', lines: [{ name: 'Emergency', number: '112' }, { name: 'Hilfetelefon Gewalt gegen Frauen', number: '116 016', url: 'https://www.hilfetelefon.de' }] },
  { country: 'Canada', lines: [{ name: 'Emergency', number: '911' }, { name: 'Talk Suicide Canada', number: '988', url: 'https://talksuicide.ca' }] },
  { country: 'Australia', lines: [{ name: 'Emergency', number: '000' }, { name: '1800RESPECT', number: '1800 737 732', url: 'https://www.1800respect.org.au' }] },
];
export const SUPPORT_FALLBACK = { name: 'Find a helpline in any country', url: 'https://findahelpline.com' };
