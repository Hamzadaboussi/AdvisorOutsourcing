import type { Msg } from '../state/types';

/**
 * No automatic flagging of what a client writes. The human advisor reads the chat and decides what matters and what to do.
 * The types stay so the rest of the code keeps its shape; every level is always 'none'.
 */
export type Risk = 'none' | 'check' | 'care';

export const riskOf = (_text: string): Risk => 'none';
export const worse = (a: Risk, _b: Risk): Risk => a;
export function dangerOf(_messages: Msg[], _dismissed: ReadonlySet<string> = new Set(), _recent = 8): { level: Risk; msg: Msg | null } {
  return { level: 'none', msg: null };
}
export const isSerious = (_text: string): boolean => false;
