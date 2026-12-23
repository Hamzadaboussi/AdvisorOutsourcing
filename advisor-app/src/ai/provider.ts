import type { Msg } from '../state/types';

export interface Turn { who: 'client' | 'advisor'; text: string }

/**
 * A short reminder placed right after the chat, where the model reads last. In a long chat the live conversation
 * outweighs the persona at the top of the prompt, so the voice drifts; this keeps pulling it back. When the chat is
 * already a few turns old, the advisor's first lines are repeated as the fixed example of how this advisor writes.
 */
export function voiceCheck(turns: Turn[]): string {
  const first = turns.filter((t) => t.who === 'advisor').slice(1, 4).map((t) => '- ' + t.text.replace(/\s+/g, ' ').trim().replace(/^(hey|hi+|hello|hiii+)\s+[\w'’-]+\s*,+\s*/i, ''));
  const anchor = turns.length >= 5 && first.length ? `\nHOW YOU WROTE AT THE START OF THIS CHAT (this is your voice: the casual tone and spelling, not these exact openings or phrases, never start a message the same way twice):\n${first.join('\n')}\n` : '';
  return `${anchor}\nVOICE CHECK before you write: same person, same voice as the PERSONA above, however long the chat or heavy the topic. Short casual messages, light imperfect punctuation, no formal full sentences, no counsellor tone, no safety lecture. Answer what they asked, clearly, with the same confidence as at the start. If the client pushed back or doubted you, the reading stands: no apology, no flattery, no "that is just my read", no asking permission, and do not end on a question unless you truly need one fact.`;
}
export interface CoachInput { clientName: string; turns: Turn[]; instructions: string; secondsLeft: number }
export interface TarotPick { card: string; line: string }
export interface CoachOutput {
  stage: 'opening' | 'deepening' | 'closing';
  mood: string;
  plan: string;
  short: string[];
  hook: string;
  ideas: string[];
  tarot: TarotPick[];
}
export interface StudioInput { clientName: string; turns: Turn[]; idea: string; instructions: string }

/**
 * Anything that can power the coach and the studio. The scripted one below needs no key and is
 * repeatable, which is what resilience tests want. A model-backed provider (API key held by the
 * backend, never by the browser) implements the same two calls.
 */
export interface AIProvider {
  readonly name: string;
  coach(input: CoachInput): Promise<CoachOutput>;
  studio(input: StudioInput): Promise<string[]>;
}

export function turnsOf(messages: Msg[]): Turn[] {
  return messages.filter((m) => m.dir !== 'sys').map((m) => ({ who: m.dir === 'in' ? 'client' : 'advisor', text: m.text }));
}
