// The "brain" of an AI-played client: given who they are and the chat so far, decide what to write next.
// Providers: BRAIN=claude-cli (the Claude command-line tool, uses your Claude subscription via CLAUDE_CODE_OAUTH_TOKEN)
//            BRAIN=cmd (BRAIN_CMD: any command that reads the prompt on stdin and prints the answer, e.g. a local model)
// Nothing set = the old scripted clients.
import { spawn } from 'node:child_process';

export function briefOf(persona) {
  return [
    `Your name is ${persona.name}. You are a paying customer of a chat marketplace where advisors give psychic / astrology style readings.`,
    `Your mood and style: ${persona.temper ?? 'ordinary'}. What you came for: ${persona.hint ?? 'a general reading'}.`,
    `You opened the chat with: "${persona.opening?.[0]?.join(' ') ?? 'hi'}".`,
  ].join(' ');
}

const RULES = `You are role-playing a real customer in a TEST of a chat system. Stay in character. Never say you are an AI.
Write like people do in these chats: tiny messages, lowercase, little or no punctuation, the odd typo, one thought per message.
Answer what the advisor just said, but stay a person with your own agenda: sometimes doubt, push back, go off topic, get impatient, or ask about price or time.
You may leave when you are satisfied, annoyed or out of time.
Reply with ONLY a JSON object, no other text: {"lines": ["first message", "optional second", "optional third"], "leave": false}
"lines" has 1 to 3 short messages. Set "leave" true only if you hang up after those lines (lines may be empty then).`;

export function buildPrompt({ brief, transcript, secondsLeft, silent, cutIn }) {
  const chat = transcript.length ? transcript.map((m) => `${m.from === 'advisor' ? 'ADVISOR' : 'YOU'}: ${m.text}`).join('\n') : '(nothing yet)';
  return `${RULES}\n\nWHO YOU ARE: ${brief}\n\nCHAT SO FAR:\n${chat}\n\n${secondsLeft != null ? `Seconds left in the paid session: ${secondsLeft}.\n` : ''}${cutIn ? 'The advisor is still typing his answer, but you could not wait: cut in with ONE short extra line (an added thought, a correction, a worry, or a new question). Do not answer what he has not said yet.\n' : ''}${silent ? 'The advisor has not written for a while. Nudge them, or show impatience, in your own way.\n' : 'Write your next message(s).\n'}`;
}

/** Pulls {lines, leave} out of whatever the model printed. */
export function parseAnswer(out) {
  const m = String(out ?? '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    const lines = (Array.isArray(j.lines) ? j.lines : []).map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 3);
    if (!lines.length && !j.leave) return null;
    return { lines, leave: !!j.leave };
  } catch { return null; }
}

function runCommand(cmd, args, input, timeoutMs, env = process.env) {
  return new Promise((ok, no) => {
    const p = spawn(cmd, args, { env, stdio: ['pipe', 'pipe', 'pipe'], shell: false });
    let out = ''; let err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); no(new Error('brain timed out')); }, timeoutMs);
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { clearTimeout(timer); no(e); });
    p.on('close', (code) => { clearTimeout(timer); code === 0 ? ok(out) : no(new Error(`brain exited ${code}: ${err.slice(0, 200)}`)); });
    p.stdin.end(input);
  });
}

/** Returns an async (prompt) => text, or null when no brain is configured. */
export function brainFromEnv(env = process.env) {
  const kind = env.BRAIN;
  const timeoutMs = Number(env.BRAIN_TIMEOUT_MS ?? 60000);
  if (kind === 'claude-cli') {
    const model = env.BRAIN_MODEL ?? 'haiku';
    return (prompt) => runCommand('claude', ['-p', '--model', model, '--tools', '', '--no-session-persistence', '--output-format', 'text'], prompt, timeoutMs);
  }
  if (kind === 'cmd' && env.BRAIN_CMD) {
    const [c, ...a] = env.BRAIN_CMD.split(' ');
    return (prompt) => runCommand(c, a, prompt, timeoutMs);
  }
  return null;
}
