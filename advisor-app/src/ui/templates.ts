export const TPL = [
  { k: 'Welcome', g: 'Greeting', t: 'Hello {name}, welcome. I am here with you now. Tell me what you would like to look at today.' },
  { k: 'Welcome back', g: 'Greeting', t: 'Welcome back, {name}. Last time we talked about {topic}. How have things moved since then?' },
  { k: 'Quick hello', g: 'Greeting', t: 'Hi {name}, give me a moment to read your details and I will be right with you.' },
  { k: 'Ask for detail', g: 'Prompt', t: 'Can you tell me a little more about what happened just before this?' },
  { k: 'Slow down', g: 'Prompt', t: 'Let us slow down for a moment. What do you most want to understand?' },
  { k: 'Wrap up', g: 'Closing', t: 'We are close to time. What I would keep from today is the one thing we found together. Anything you want to add?' },
  { k: 'Thanks and follow-up', g: 'Closing', t: 'Thank you for trusting me with this, {name}. If something shifts, come back and tell me.' },
];
export const CHIPS = ['Welcome', 'Welcome back', 'Ask for detail', 'Wrap up'];
export const EMO: Record<string, string[]> = {
  Warm: ['😊', '🙏', '❤️', '🤗', '🌸', '✨', '😌', '🫶', '💛', '🌿', '☀️', '🌙'],
  Calm: ['🕊️', '🌊', '🌿', '🧘', '🫂', '🍃', '🌤️', '💫', '🪷', '☁️', '🤍', '😌'],
  Mystic: ['🔮', '✨', '🌙', '⭐', '🌟', '🪐', '🃏', '🕯️', '🧿', '🌌', '☄️', '🌓'],
  React: ['👍', '👏', '😅', '🤔', '😮', '🙌', '💪', '🎉', '😢', '🙂', '😉', '🫡'],
};
export const DECK: [string, string][] = [['The Fool', 'a fresh start and a leap of trust'], ['The Magician', 'skill and the tools already in your hands'], ['The High Priestess', 'listening to intuition before acting'], ['The Empress', 'growth that needs patient care'], ['The Emperor', 'structure, limits and steady authority'], ['The Lovers', 'a real choice that must match your values'], ['The Chariot', 'drive and direction after effort'], ['Strength', 'patience and quiet courage'], ['The Hermit', 'time alone to find your own answer'], ['Wheel of Fortune', 'a cycle turning, change on its way'], ['Justice', 'fair outcomes and honest accounting'], ['The Star', 'hope returning after a hard stretch']];
export const fillTpl = (t: string, name: string, topic = 'what was on your mind'): string => t.replace('{name}', name).replace('{topic}', topic);
