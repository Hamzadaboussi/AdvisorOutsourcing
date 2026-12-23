export type Theme = 'light' | 'dark';
const KEY = 'advisor_theme';

/** Light unless the advisor chose dark: the choice is remembered on this device. */
export const getTheme = (): Theme => {
  try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
};

export const applyTheme = (t: Theme): void => {
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem(KEY, t); } catch { /* private mode: the choice just is not remembered */ }
};
