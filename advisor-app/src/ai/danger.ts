import type { Msg } from '../state/types';

/**
 * Danger signs in what a client writes. Two levels:
 *  - care:  fear of a person plus something that happened, or self-harm. Care mode.
 *  - check: unclear (for example "he gets so angry"). A gentle question for the advisor to ask.
 * This is a fast word filter. The AI hint can also return a risk level, and either one raises the alert.
 */
export type Risk = 'none' | 'check' | 'care';

const who = String.raw`(he|she|they|my (ex|husband|wife|boyfriend|girlfriend|partner|dad|father|mum|mom|mother|brother|boss|stepdad))`;
/** Harmless uses of a violent word ("threw me a party") are taken out before looking. */
const HARMLESS = /\b(threw|throws|throwing|thrown)\s+(me |us |him |her |them )?(a |an |the )?(\w+ )?(party|shower|dinner|surprise|wedding|fit of laughter)\b/g;
const norm = (t: string) => t.toLowerCase().replace(/[’`]/g, "'").replace(HARMLESS, ' ');

const CARE: RegExp[] = [
  // self-harm
  /\b(kill myself|end my life|take my own life|suicid\w*|want to die|wanna die|hurt myself|self.?harm\w*|no reason to live|better off (dead|without me)|can'?t go on|cant go on)\b/,
  /\bdon'?t want to (live|be here|be alive)( anymore| any more)?\b/,
  /\b(hopeless|can'?t take it anymore)\b.*\b(die|end it|end everything)\b/,
  // afraid OF a person
  /\b(afraid|scared|terrified|frightened|fear)\s+(of|about)\s+(him|her|them|my (ex|husband|wife|boyfriend|girlfriend|partner|dad|father|mum|mom|mother|brother|boss|stepdad))\b/,
  /\b(becoming|getting|am|i'm|im)\s+(afraid|scared|terrified)\s+of\s+(him|her|them)\b/,
  // something happened: violence or threats, said about someone else
  new RegExp(String.raw`\b${who}\s+(\w+\s+){0,2}(threw|throws|thrown|throwing|smashed|smashes|smashing|broke|breaks|breaking|punched|punches|hit|hits|slapped|slaps|choked|chokes|strangled|kicked|kicks|pushed|pushes|shoved|grabbed|grabs|dragged|beat|beats|burned|burnt|threatened|threatens|stalks|stalked|followed me)\b`),
  /\b(hit|hits|hurt|hurts|beat|beats|choked|slapped|punched|kicked|pushed|shoved|grabbed|threatened|threatens|follows|followed)\s+me\b/,
  /\bthreatens? (to|me)\b/,
  /\b(won'?t|doesn'?t|don'?t|not) let me (leave|go|see|talk|call|work|out)\b/,
  /\b(locked me|takes? (my|all my) (phone|money|keys|passport|card)|took my (phone|money|keys|passport)|cuts? me off from|isolat(es|ed|ing) me|controls? (everything|my money|who i see))\b/,
];

const CHECK: RegExp[] = [
  new RegExp(String.raw`\b${who}\s+(\w+\s+){0,2}(gets?|got|is|was|becomes?|became)\s+(so |really |very |too |extremely )?(angry|mad|furious|aggressive|violent|jealous|controlling)\b`),
  /\b(scares?|frightens?|intimidates?) me\b/,
  /\b(yells?|screams?|shouts?) at me\b/,
  /\bwalking on eggshells\b/,
  /\b(afraid|scared|nervous) to (tell|say|ask|go home|speak)\b/,
  /\bhas a (bad |terrible |short )?temper\b/,
  /\bchecks? (my phone|my messages)\b/,
];

export function riskOf(text: string): Risk {
  const t = norm(text);
  if (CARE.some((r) => r.test(t))) return 'care';
  if (CHECK.some((r) => r.test(t))) return 'check';
  return 'none';
}

const ORDER: Record<Risk, number> = { none: 0, check: 1, care: 2 };
export const worse = (a: Risk, b: Risk): Risk => (ORDER[a] >= ORDER[b] ? a : b);

/** The worst risk in the client's recent messages, ignoring messages the advisor already dismissed. */
export function dangerOf(messages: Msg[], dismissed: ReadonlySet<string> = new Set(), recent = 8): { level: Risk; msg: Msg | null } {
  const clientMsgs = messages.filter((m) => m.dir === 'in' && !dismissed.has(m.id)).slice(-recent);
  let level: Risk = 'none';
  let msg: Msg | null = null;
  for (const m of clientMsgs) {
    const r = riskOf(m.text);
    if (ORDER[r] > ORDER[level]) { level = r; msg = m; }
  }
  return { level, msg };
}

/** Kept for code that only needs a yes/no: true when the care level is reached. */
export const isSerious = (text: string): boolean => riskOf(text) === 'care';
