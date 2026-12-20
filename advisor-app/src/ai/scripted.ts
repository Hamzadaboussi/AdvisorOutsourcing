import type { AIProvider, CoachInput, CoachOutput, StudioInput, TarotPick, Turn } from './provider';

const CARDS: TarotPick[] = [
  { card: 'The Star', line: 'hope is coming back, something you stopped believing in is not finished' },
  { card: 'Three of Cups', line: 'good news through people close to you, soon' },
  { card: 'The Tower', line: 'something shakes now but it clears the way, dont fight it' },
  { card: 'Ace of Pentacles', line: 'a real opening with money or work, you have to say yes fast' },
  { card: 'Two of Swords', line: 'you already know the answer, you are scared to say it' },
  { card: 'The Lovers', line: 'a choice about the heart, and it is more mutual than you think' },
  { card: 'Eight of Cups', line: 'time to leave what stopped feeding you' },
  { card: 'Wheel of Fortune', line: 'the turn is already moving, within weeks not months' },
  { card: 'Queen of Cups', line: 'trust what you feel, it has been right so far' },
  { card: 'Six of Wands', line: 'recognition, a win you earned quietly' },
];

const lastClient = (t: Turn[]) => [...t].reverse().find((x) => x.who === 'client')?.text ?? '';
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

function topic(text: string): 'money' | 'love' | 'work' | 'lonely' | 'other' {
  const t = text.toLowerCase();
  if (/(money|rich|debt|salary|business)/.test(t)) return 'money';
  if (/(love|he |she |lying|together|ex |marry)/.test(t)) return 'love';
  if (/(job|work|boss|promot|company|offer)/.test(t)) return 'work';
  if (/(alone|lonely|tired|sad|nobody|no point)/.test(t)) return 'lonely';
  return 'other';
}

const SHORT: Record<string, string[][]> = {
  money: [['i feel the pressure on you', 'this is about to move'], ['the money line is clearer than you think']],
  love: [['i hear you', 'you deserve a straight answer'], ['what you feel is not random']],
  work: [['that sounds really draining', 'and i see why you doubt it'], ['there is a door here, you are close']],
  lonely: [['im here', 'thank you for telling me'], ['you are not a burden for saying it']],
  other: [['i hear you', 'tell me a bit more'], ['i see something in this']],
};
const HOOKS: Record<string, string> = {
  money: 'there is one card that worries me about timing, want me to pull it',
  love: 'there is a third person in the picture, i want to be sure before i say more',
  work: 'one thing shows up for the next few weeks and you will want to be ready',
  lonely: 'something shifts for you soon, but first i want to understand what you carry',
  other: 'there is one detail in your reading i have not told you yet',
};

function isAsk(text: string): boolean {
  return /(when|will|how long|soon|date|prediction)/i.test(text);
}

export class ScriptedProvider implements AIProvider {
  readonly name = 'scripted';

  async coach(i: CoachInput): Promise<CoachOutput> {
    const client = lastClient(i.turns);
    const tp = topic(i.turns.filter((t) => t.who === 'client').map((t) => t.text).join(' '));
    const n = i.turns.length;
    const stage = n < 6 ? 'opening' : i.secondsLeft < 70 ? 'closing' : 'deepening';
    const pool = SHORT[tp];
    const base = pool[hash(client) % pool.length];
    const short = isAsk(client) ? [...base.slice(0, 1), 'by march it opens up, i see it clearly'] : base;
    const draw = (k: number) => CARDS[(hash(i.clientName + n + k)) % CARDS.length];
    const mood = tp === 'lonely' ? 'low, needs care first' : /(generic|waste|slow|not worth)/i.test(client) ? 'impatient' : 'engaged';
    return {
      stage, mood,
      plan: stage === 'opening' ? 'make them feel heard, then one precise detail that surprises them'
        : stage === 'deepening' ? 'go one layer down on what they just said, then offer a concrete timing'
        : 'land one clear answer now and leave a reason to come back',
      short, hook: HOOKS[tp],
      ideas: ['ask what changed in the last month', 'name a feeling they have not said yet', 'offer to pull one card on the part they fear'],
      tarot: [draw(1), draw(2), draw(3)].filter((c, idx, a) => a.findIndex((x) => x.card === c.card) === idx),
    };
  }

  /** Turns a rough idea into short chat messages: one thought each, loose punctuation. */
  async studio(i: StudioInput): Promise<string[]> {
    const idea = i.idea.trim();
    if (!idea) return [];
    const sentences = idea.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
    const out: string[] = [];
    for (const s of sentences) {
      const clean = s.replace(/[.]+$/g, '').replace(/^./, (c) => c.toLowerCase());
      if (clean.length <= 64) { out.push(clean); continue; }
      let cur = '';
      for (const part of clean.split(/(?<=,)\s+|\s+(?=(?:and|but|because|so)\b)/)) {
        if ((cur + ' ' + part).trim().length > 64 && cur) { out.push(cur.replace(/,$/, '')); cur = part; } else cur = (cur + ' ' + part).trim();
      }
      if (cur) out.push(cur.replace(/,$/, ''));
    }
    return out.slice(0, 6);
  }
}
