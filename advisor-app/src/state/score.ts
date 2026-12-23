/** A plain, explainable score for a finished session. Nothing hidden: three parts, each shown to the advisor. */
export interface ScoreMsg { dir: string; ts: string }
export interface ScorePart { key: 'speed' | 'answered' | 'mood'; label: string; value: number; detail: string }
export interface Score { total: number | null; label: 'Strong' | 'Good' | 'Needs a look' | 'No exchange'; parts: ScorePart[]; medianReplySec: number | null; clientTurns: number; answered: number }

export const MOOD_POINTS: Record<string, number> = { Relieved: 100, Hopeful: 90, Unsure: 60, Worried: 45, Upset: 20 };
const FAST = 30, SLOW = 150; // seconds: at or under FAST is full marks, at or over SLOW is zero

const median = (v: number[]): number => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function scoreOf(messages: ScoreMsg[], mood: string): Score {
  const list = messages.filter((m) => m.dir === 'in' || m.dir === 'out').sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  let waiting: number | null = null, turns = 0;
  const gaps: number[] = [];
  for (const m of list) {
    const t = Date.parse(m.ts);
    if (m.dir === 'in') { if (waiting === null) { waiting = t; turns++; } }
    else if (waiting !== null) { gaps.push(Math.max(0, (t - waiting) / 1000)); waiting = null; }
  }
  const med = gaps.length ? median(gaps) : null;
  const speed = med === null ? 0 : Math.max(0, Math.min(100, ((SLOW - med) / (SLOW - FAST)) * 100));
  const answered = turns ? (gaps.length / turns) * 100 : 0;
  const moodPts = MOOD_POINTS[mood] ?? 70;
  const parts: ScorePart[] = [
    { key: 'speed', label: 'Reply speed', value: Math.round(speed), detail: med === null ? 'no reply yet' : `${Math.round(med)} s typical` },
    { key: 'answered', label: 'Answered', value: Math.round(answered), detail: `${gaps.length} of ${turns}` },
    { key: 'mood', label: 'Client left', value: moodPts, detail: mood || 'not recorded' },
  ];
  if (!turns) return { total: null, label: 'No exchange', parts, medianReplySec: med, clientTurns: 0, answered: 0 };
  const total = Math.round(0.4 * speed + 0.3 * answered + 0.3 * moodPts);
  return { total, label: total >= 80 ? 'Strong' : total >= 60 ? 'Good' : 'Needs a look', parts, medianReplySec: med, clientTurns: turns, answered: gaps.length };
}
