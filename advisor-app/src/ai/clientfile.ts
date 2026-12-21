export interface Relative { name: string; rel: string; age?: number }
export interface Birth { date: string; time: string; place: string }
export interface ClientFile { facts: string[]; rel: Relative[]; note: string; birth: Birth }

export const emptyFile = (): ClientFile => ({ facts: [], rel: [], note: '', birth: { date: '', time: '', place: '' } });

const AFTER = ['Aquarius', 'Pisces', 'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn'];
const CUT = [20, 19, 21, 20, 21, 21, 23, 23, 23, 23, 22, 22];
/** Sun sign from a yyyy-mm-dd date; '' when there is no date. */
export function signOf(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date); if (!m) return '';
  const mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12) return '';
  return d >= CUT[mo - 1] ? AFTER[mo - 1] : AFTER[(mo + 10) % 12];
}
export function ageOf(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date); if (!m) return null;
  const now = new Date(); let a = now.getFullYear() - Number(m[1]);
  if (now.getMonth() + 1 < Number(m[2]) || (now.getMonth() + 1 === Number(m[2]) && now.getDate() < Number(m[3]))) a--;
  return a >= 0 && a < 130 ? a : null;
}

export function fileText(client: string, f: ClientFile, hint?: string): string {
  const age = ageOf(f.birth?.date ?? ''), sign = signOf(f.birth?.date ?? '');
  return `Name: ${client}.` + (hint ? ` ${hint}.` : '')
    + (age != null ? ` Age ${age}, sun sign ${sign}.` : '')
    + (f.birth?.place ? ` Born in ${f.birth.place}${f.birth.time ? ' at ' + f.birth.time : ''}.` : '')
    + (f.rel.length ? ` People in their life: ${f.rel.map((r) => `${r.name} (${r.rel}${r.age ? ', ' + r.age : ''})`).join(', ')}.` : '')
    + (f.facts.length ? ` Facts: ${f.facts.join('; ')}.` : '');
}
