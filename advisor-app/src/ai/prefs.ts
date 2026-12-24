import { SECS } from './coach';
import type { SecDef } from './coach';
import type { Prefs } from '../net/backend';

/** The advisor's own settings, applied on top of what the platform ships. */
let current: Prefs = {};
const DEFAULTS: SecDef[] = SECS.map((x) => ({ ...x }));
export const defaultSections = (): SecDef[] => DEFAULTS.map((x) => ({ ...x }));

export type EditSec = SecDef & { on: boolean };

export function setPrefs(p: Prefs): void {
  current = p ?? {};
  const list = current.sections?.length ? current.sections : null;
  const wanted: SecDef[] = list ? list.filter((x) => x.on).map((x) => ({ id: x.id, title: x.title, kind: x.kind as SecDef['kind'], prompt: x.prompt })) : defaultSections();
  SECS.splice(0, SECS.length, ...(wanted.length ? wanted : defaultSections()));
}

type Instr = Record<string, { content?: string } | undefined>;
/** Who the advisor is, what the advisor knows and how the advisor writes: one voice for the suggestions, the studio and the auto reply. */
export const voiceOf = (instr: Instr): string =>
  [promptOf('persona', instr.persona?.content), promptOf('skills', instr.skills?.content), promptOf('style', instr.style?.content)].filter(Boolean).join('\n\n');
export const promptOf = (kind: string, shipped?: string): string => current.prompts?.[kind]?.trim() || shipped || '';
/** Seconds the coach waits after the last message; 0 = only when asked. */
export const coachDelaySec = (): number => (current.speed?.coach ?? 1);
export const advisorWpm = (): number => Math.max(10, Math.min(1000, current.speed?.adv ?? 110));
export const getPrefs = (): Prefs => current;
