import type { Msg } from '../state/types';

export interface Turn { who: 'client' | 'advisor'; text: string }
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
