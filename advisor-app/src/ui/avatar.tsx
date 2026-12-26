const AVC = ['#B4532A', '#0F766E', '#2B59C3', '#8A4FB0', '#B0383F', '#4D7C0F'];
export const colOf = (name: string): string => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVC[h % AVC.length];
};
export const initials = (n: string): string => n.split(' ').map((w) => w.charAt(0)).join('').slice(0, 2).toUpperCase();
export const hhmm = (iso: string | number): string => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
export const mmss = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export function Av({ name, size, mk }: { name: string; size: number; mk?: string }) {
  const av = <span className="av" style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: colOf(name) }}>{initials(name)}</span>;
  if (!mk) return av;
  return <span className="avwrap" title={`From ${mk}`}>{av}<i className="mk" aria-label={`From ${mk}`}>{mk.charAt(0).toUpperCase()}</i></span>;
}

export const Ticks = ({ st }: { st: 'sending' | 'sent' | 'bad' }) => st === 'sending' ? (
  <svg className="tk sending" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" role="img" aria-label="sending"><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.2 1.4" /></svg>
) : (
  <svg className="tk sent" viewBox="0 0 16 11" width="16" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="sent"><path d="M1 6l3.5 3.5L11 1.5" /></svg>
);

export const HANG = <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M3.7 14.3c4.9-4.9 11.7-4.9 16.6 0l-2.1 2.4-3.3-1.3v-2.6a8.6 8.6 0 00-5.8 0v2.6l-3.3 1.3z" /></svg>;
export const SENDI = <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20.5v-6.8l9-1.7-9-1.7V3.5L22 12z" /></svg>;
export const SPARK = <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z" /></svg>;

export const histDate = (iso: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso), n = new Date();
  if (d.toDateString() === n.toDateString()) return 'Today';
  const y = new Date(n.getTime() - 864e5);
  return d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
