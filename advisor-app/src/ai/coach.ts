import type { Turn } from './provider';

export const STAGES = ['Opening', 'Understanding', 'Guidance', 'Closing'];
export const QUICKS = ['Make it longer', 'Make it shorter', 'Warmer', 'More direct', 'Add a question', 'Add an emoji', 'Give me more messages'];

export interface SecDef { id: string; title: string; kind: 'plan' | 'say' | 'list'; prompt: string }
export const SECS: SecDef[] = [
  { id: 'plan', title: 'The plan', kind: 'plan', prompt: 'Give the advisor a vision: 3 or 4 steps to lead this conversation from now to a warm close. Each step has a short name (1 to 3 words) and one short line on what to do. Set current to the index of the step the chat is in right now.' },
  { id: 'say', title: 'Say next', kind: 'say', prompt: "The exact next messages the advisor can send: empathy, then meaning, then a short answer to the client's last message, ending with one open question or a small step. 3 to 6 very short messages, 3 to 12 words each." },
  { id: 'tarot', title: 'Tarot', kind: 'list', prompt: 'Tarot ideas for this exact moment. Suggest one fitting spread (a 3 card line, a 2 card choice, a single card) and the cards to pull, as 2 or 3 items. For each: t = card and position, d = how to read it for this client in one short line, say = the short message that reveals the card to the client. Smart and specific to their situation. A card can be read as a possibility, never a promise or a date.' },
  { id: 'ideas', title: 'Keep it going', kind: 'list', prompt: 'Three ideas to keep the discussion alive: a question, an observation, or a small step. Each: t = short label, d = why it works, say = a ready short message.' },
];

export interface Item { t: string; d: string; say: string }
export interface SecOut { text?: string; current?: number; items?: Item[] }
export interface CoachState { stage: number; mood: string; short: string; secs: Record<string, SecOut>; n: number; live: boolean }

export const asParts = (t: string): string => (t || '').split(/\n+/).map((x) => x.trim()).filter(Boolean).join('\n\n');
export const isQ = (t: string): boolean => /\?\s*$|^(why|what|how|should|do you|is it|which|who)\b/i.test(t.trim());

export function convoText(turns: Turn[], n = 14): string {
  return turns.slice(-n).map((t) => (t.who === 'client' ? 'Client: ' : 'Advisor: ') + t.text).join('\n');
}

/** What the coach reads for: where the conversation is going. It describes, it never sends anything. */
export const COACH_READ = `You are the coach beside a human advisor who gives paid chat readings (tarot, astrology, intuitive guidance). Read the chat and the client file and give the advisor clarity on the discussion: which stage it is in, how the client feels, what they really want, what has not been answered yet, and the next good moves. Be specific to this client, never generic. The advisor leads with empathy and meaning and answers shortly. Readings are possibilities, never promises or fixed dates, and no medical, legal or financial advice. Never use fear, loneliness or missing out to keep the client talking. If the client shows distress, danger or self-harm: mood is "in distress", the plan is care steps (acknowledge, check they are safe, point to real support), no tarot.`;

export function coachPrompt(style: string, coach: string, file: string, turns: Turn[]): string {
  const tpl = SECS.map((x) => `"${x.id}": ` + (x.kind === 'plan' ? '{"current":0,"items":[{"t":"","d":""}]}' : x.kind === 'say' ? '"messages separated by one blank line"' : '[{"t":"","d":"","say":""}]')).join(',\n');
  const desc = SECS.map((x) => `- "${x.id}" (${x.title}): ${x.prompt}`).join('\n');
  return `${style}\n\n${coach}\n\nCLIENT FILE: ${file}\nCHAT (latest last):\n${convoText(turns)}\n\nReturn ONLY JSON in exactly this shape:\n{"stage":0,"mood":"2-3 words","short":"at most 8 words: the next move",\n${tpl}\n}\nstage is 0 opening, 1 understanding, 2 guidance, 3 closing. Fill the sections like this:\n${desc}\nEvery "say" value is a short ready message in the advisor voice. Keep every text field short.`;
}

const cl = (x: unknown, m: number) => String(x ?? '').slice(0, m);

/** Reads Claude's answer: tolerates fences or a sentence around the JSON. Returns null if it is not usable. */
export function parseCoach(raw: string, n: number): CoachState | null {
  const a = raw.indexOf('{'), b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let v: any;
  try { v = JSON.parse(raw.slice(a, b + 1)); } catch { return null; }
  if (!v || typeof v !== 'object') return null;
  const secs: Record<string, SecOut> = {};
  for (const x of SECS) {
    const d = v[x.id];
    if (x.kind === 'say') {
      secs[x.id] = { text: asParts(typeof d === 'string' ? d : Array.isArray(d) ? d.join('\n') : '') };
    } else {
      const arr: any[] = x.kind === 'plan' ? (Array.isArray(d?.items) ? d.items : []) : Array.isArray(d) ? d : [];
      secs[x.id] = {
        current: x.kind === 'plan' ? Math.max(0, Math.min(arr.length - 1, Number(d?.current) || 0)) : 0,
        items: arr.filter((i) => i && i.t).slice(0, 6).map((i) => ({ t: cl(i.t, 60), d: cl(i.d, 140), say: i.say ? asParts(String(i.say)) : '' })),
      };
    }
  }
  return { stage: Math.max(0, Math.min(3, Number(v.stage) || 0)), mood: cl(v.mood, 40), short: cl(v.short, 80), secs, n, live: true };
}

export function studioPrompt(o: { style: string; studio: string; name: string; file: string; turns: Turn[]; history: string; latest: string; task: string; question: boolean; len: 'msg' | 'para' | 'long' }): string {
  const polish = /^polish:/i.test(o.task);
  const task = polish ? "Polish the advisor's own draft, keeping their meaning and voice, and split it into short messages: " + o.task.replace(/^polish:\s*/i, '') : o.task;
  const form = o.len === 'para' ? 'Write one warm paragraph, then stop.' : o.len === 'long' ? 'Write a longer reading in 4 to 6 short paragraphs separated by blank lines.' : 'Send 4 to 8 short messages.';
  const head = o.question
    ? 'The advisor asked you a question. Answer as a brief note to the advisor, 2 or 3 short lines, not as messages to the client.'
    : `${o.studio.replace(/\{\{name\}\}|\{name\}/g, o.name)}\n${form}`;
  return `${o.style}\n\n${head}\n\nCLIENT FILE: ${o.file}\nCHAT (latest last):\n${convoText(o.turns, 6)}\n${o.history ? 'EARLIER IN THIS STUDIO:\n' + o.history + '\n' : ''}${o.latest && !o.question ? 'LATEST DRAFT (refine it if the task asks):\n' + o.latest + '\n' : ''}TASK FROM THE ADVISOR: ${task}`;
}
