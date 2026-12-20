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
