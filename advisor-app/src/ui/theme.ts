export type Theme = 'light' | 'dark';
const KEY = 'advisor_theme';

/** The advisor's own choice if there is one, otherwise whatever the phone or computer is set to. */
export const getTheme = (): Theme => {
  try { const s = localStorage.getItem(KEY); if (s === 'dark' || s === 'light') return s; } catch { /* private mode */ }
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

const hasChoice = (): boolean => { try { return !!localStorage.getItem(KEY); } catch { return false; } };

/** Sets the look. Only a choice made in the app is remembered; following the device is not stored. */
export const applyTheme = (t: Theme, remember = true): void => {
  document.documentElement.setAttribute('data-theme', t);
  // "only" tells the phone's browser not to force its own dark mode over the page (it turned light into a broken dark)
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', t === 'dark' ? 'only dark' : 'only light');
  if (!remember) return;
  try { localStorage.setItem(KEY, t); } catch { /* private mode: the choice just is not remembered */ }
};

/** While the advisor has not chosen, a change on the device changes the app too. */
export const followDevice = (): void => {
  if (typeof matchMedia === 'undefined') return;
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!hasChoice()) applyTheme(getTheme(), false); });
};

export type Choice = 'auto' | 'light' | 'dark';
/** What the advisor picked in the app: follow the device, or force one look. */
export const getChoice = (): Choice => { try { const s = localStorage.getItem(KEY); if (s === 'dark' || s === 'light') return s; } catch { /* private mode */ } return 'auto'; };
export const setChoice = (c: Choice): void => {
  if (c === 'auto') { try { localStorage.removeItem(KEY); } catch { /* private mode */ } applyTheme(getTheme(), false); return; }
  applyTheme(c);
};
