// Scripted clients. Each line is one tiny message, the way people type in these chats:
// short, no punctuation, a few mistakes. `replies` are tried in order against what the
// advisor just wrote; `fallback` rotates when nothing matches.

export const PERSONAS = {
  sami: {
    id: 'sami', name: 'Sami', temper: 'easy',
    hint: 'job situation, feels stuck',
    opening: [['hi', 'i need help with my job'], ['i feel stuck at my company', 'been there 6 years'], ['they promoted someone else again']],
    replies: [
      { match: /(cousin|family|relative)/i, lines: [['how did you know about my cousin'], ['she works at the same place actually']] },
      { match: /(change|new job|leave|quit)/i, lines: [['should i leave then', 'i have an offer'], ['its from a smaller company', 'less money tho']] },
      { match: /(when|how long|month|soon)/i, lines: [['ok thats soon', 'i was hoping for that'], ['can you see a date']] },
      { match: /(card|tarot|reading)/i, lines: [['yes pull a card please'], ['what does it say']] },
    ],
    fallback: [['yes exactly', 'thats what i feel'], ['hmm i didnt think of it like that'], ['and what about money', 'will it get better'], ['ok i trust you', 'tell me more']],
    goodbye: [['thank you so much', 'this helped'], ['i will think about it']],
    maxTurns: 7, buyChance: 0.6,
  },
  layla: {
    id: 'layla', name: 'Layla', temper: 'skeptical',
    hint: 'relationship, not sure he is honest',
    opening: [['hello'], ['i want to know if he is lying to me'], ['we are together 2 years']],
    replies: [
      { match: /(honest|truth|lying|cheat)/i, lines: [['thats what everyone says'], ['how can you know that']] },
      { match: /(trust|doubt)/i, lines: [['i dont trust easily'], ['prove it somehow']] },
      { match: /(when|soon|will)/i, lines: [['you cant be sure can you'], ['give me a real answer']] },
    ],
    fallback: [['hmm', 'ok'], ['thats vague tbh'], ['maybe', 'i dont know'], ['go on']],
    goodbye: [['ok i have to go'], ['maybe i will come back']],
    maxTurns: 6, buyChance: 0.2,
  },
  omar: {
    id: 'omar', name: 'Omar', temper: 'hard',
    hint: 'money trouble, impatient',
    opening: [['wasnt this supposed to be quick'], ['i paid for answers not questions']],
    replies: [
      { match: /(money|rich|business|work)/i, lines: [['finally something useful'], ['when will i get money']] },
      { match: /(feel|understand|hear)/i, lines: [['i dont need therapy', 'i need results']] },
    ],
    fallback: [['this is generic', 'i can read that anywhere'], ['too slow'], ['are you even reading what i write'], ['not worth the money']],
    goodbye: [['this is a waste of time'], ['bye']],
    maxTurns: 4, buyChance: 0, angryExit: true,
  },
  nour: {
    id: 'nour', name: 'Nour', temper: 'easy',
    hint: 'lonely, low mood',
    opening: [['hi'], ['i dont know why im here'], ['i feel so alone lately']],
    replies: [
      { match: /(sorry|here|listen|hear you)/i, lines: [['thank you'], ['nobody asks me how i am']] },
      { match: /(friend|family|talk to)/i, lines: [['they dont get it'], ['i stopped telling them']] },
    ],
    fallback: [['yeah'], ['i just feel tired of everything'], ['its hard to explain'], ['thanks for staying']],
    goodbye: [['thank you for listening']],
    maxTurns: 6, buyChance: 0.4,
  },
  generic: {
    id: 'generic', name: 'Client', temper: 'easy',
    hint: 'general question',
    opening: [['hi'], ['i have a question about my future']],
    replies: [],
    fallback: [['ok', 'go on'], ['and then'], ['interesting'], ['can you tell me more']],
    goodbye: [['thanks'], ['bye']],
    maxTurns: 6, buyChance: 0.3,
  },
};

export const ORDER = ['sami', 'layla', 'omar', 'nour', 'generic'];

// ---- clients made up on the spot (used when an AI plays them): every call draws a new name, topic and mood ----
const NAMES = ['Mia', 'Jonas', 'Aya', 'Karim', 'Lena', 'Yara', 'Tariq', 'Elif', 'Nadia', 'Felix', 'Hana', 'Ravi', 'Sofia', 'Malik', 'Ines', 'Theo', 'Dalia', 'Marco', 'Selma', 'Idris', 'Clara', 'Zaid', 'Amira', 'Luca'];
const TOPICS = ['a breakup i cant get over', 'whether to change jobs', 'money problems', 'moving to another country', 'a fight with my family', 'a friend who stopped answering', 'a long distance relationship', 'a wedding next year', 'starting my own business', 'feeling lost about my life', 'buying a house', 'exam results coming soon', 'a new person i met', 'my ex coming back'];
const MOODS = [
  { w: 3, key: 'easy', imp: 0.08, temper: 'easy and friendly: really wants guidance, answers openly, says thank you', max: 8, buy: 0.5 },
  { w: 2, key: 'skeptical', imp: 0.3, temper: 'skeptical: doubts the advisor can know anything, asks for proof, softens only if the advisor is specific', max: 6, buy: 0.2 },
  { w: 2, key: 'hard', imp: 0.45, temper: 'hard: impatient and blunt, complains about the price and generic answers, may demand to get money back, can leave angry', max: 4, buy: 0, angry: true },
  { w: 2, key: 'emotional', imp: 0.2, temper: 'emotional and vulnerable: writes slowly in short sad lines, needs care before advice', max: 7, buy: 0.4 },
  { w: 1, key: 'chatty', imp: 0.45, temper: 'chatty: jokes, goes off topic, asks the advisor personal questions, forgets the time', max: 8, buy: 0.3 },
  { w: 1, key: 'beginner', imp: 0.1, temper: 'curious beginner: first time in a chat like this, asks how it works and what it costs', max: 6, buy: 0.4 },
];
const rndPick = (a) => a[Math.floor(Math.random() * a.length)];

/** busy: lower-case names that already have a session. Returns null when every name is taken. */
export function randomPersona(busy = new Set()) {
  const names = NAMES.filter((n) => !busy.has(n.toLowerCase()));
  if (!names.length) return null;
  let r = Math.random() * MOODS.reduce((a, m) => a + m.w, 0);
  const mood = MOODS.find((m) => (r -= m.w) < 0) ?? MOODS[0];
  const topic = rndPick(TOPICS);
  return {
    id: `gen-${mood.key}`, name: rndPick(names), temper: mood.temper, hint: topic,
    opening: [['hi', `i need help with ${topic}`]], replies: [],
    fallback: [['ok', 'go on'], ['hmm'], ['and then'], ['can you be more specific']],
    goodbye: [['ok thanks'], ['bye']], maxTurns: mood.max, buyChance: mood.buy, angryExit: !!mood.angry, impatience: mood.imp,
  };
}
