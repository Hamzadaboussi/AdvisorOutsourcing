import type { Actions } from '../actions';
import type { State } from '../state/types';
import { Av } from './avatar';
import { Brand } from './Brand';
import { Ic } from './icons';

export type Tab = 'home' | 'chats' | 'history' | 'me';
const NAME: Record<string, string> = { OFFLINE: 'Offline', ONLINE: 'Online', BUSY: 'Busy', PAUSED: 'Paused' };
export const HINT: Record<string, string> = {
  OFFLINE: 'You are not receiving requests',
  ONLINE: 'Taking requests, each one rings full screen',
  BUSY: 'Chats running, new requests wait',
  PAUSED: 'No new requests, your chats continue',
};

/** Connection, said plainly: whether the app reaches the platform, and whether the platform reaches the marketplace. */
export function connectionOf(link: State['link'], channel: State['channel']): { tone: 'ok' | 'warn' | 'bad'; chip: string; bar: string | null } {
  if (link === 'connecting') return { tone: 'warn', chip: 'Connecting', bar: 'Connecting to the platform…' };
  if (link !== 'live') return { tone: 'bad', chip: 'Offline', bar: 'Connection to the platform lost. Reconnecting… what you write is kept.' };
  if (channel === 'RECOVERING') return { tone: 'warn', chip: 'Reconnecting', bar: 'Reconnecting to the marketplace… your chats are kept.' };
  if (channel !== 'LIVE') return { tone: 'bad', chip: 'Marketplace down', bar: 'The marketplace is not connected. New requests cannot arrive until it is back.' };
  return { tone: 'ok', chip: 'Connected', bar: null };
}

const dotOf = (p: string) => (p === 'BUSY' ? 'busy' : p === 'PAUSED' ? 'paused' : p === 'ONLINE' ? 'online' : 'offline');

/** Top bar: wordmark, the three places on desktop, availability, account. On a phone the bottom bar carries the places. */
export function TopBar({ st, actions, tab, go, waiting, onAvail }: { st: State; actions: Actions; tab: Tab; go: (t: Tab) => void; waiting: number; onAvail: () => void }) {
  const p = st.presence;
  const name = st.me?.name ?? '';
  const sel = p === 'OFFLINE' ? 'offline' : p === 'PAUSED' ? 'paused' : 'online';
  const seg = (k: string, label: string, fn: () => void) => <button key={k} className={sel === k ? 'on' : ''} aria-pressed={sel === k} onClick={fn}><i className={`dotp ${k}`} />{label}</button>;
  const c = connectionOf(st.link, st.channel);
  const held = Object.values(st.sessions).reduce((n, s) => n + s.messages.filter((m) => m.dir === 'out' && (m.pending || m.status === 'QUEUED')).length, 0);
  const nav = (t: Tab, l: string, badge = 0) => <button key={t} aria-current={tab === t ? 'page' : 'false'} onClick={() => go(t)}>{l}{badge > 0 && <span className="bdg">{badge}</span>}</button>;
  return (
    <>
      <header className="topbar" data-pres={p.toLowerCase()}>
        <Brand />
        <nav className="nav" aria-label="Main">{nav('home', 'Home')}{nav('chats', 'Chats', waiting)}{nav('history', 'History')}</nav>
        <span className="grow" />
        <div className="pseg" role="group" aria-label="Availability" title={HINT[p]}>
          {seg('offline', 'Offline', () => void actions.setPresence('OFFLINE'))}
          {seg('online', p === 'PAUSED' ? 'Resume' : p === 'BUSY' ? 'Busy' : 'Online', () => void actions.setPresence('ONLINE'))}
          {seg('paused', 'Pause', () => void actions.setPresence('PAUSED'))}
        </div>
        <button className="stchip m" onClick={onAvail} aria-label={`Availability: ${NAME[p]}`}><i className={`dotp ${dotOf(p)}`} />{NAME[p]}</button>
        <button className="me-btn" onClick={() => go('me')} aria-label="Account"><Av name={name || '?'} size={36} />{(name || 'Account').split(' ')[0]}</button>
      </header>
      {c.bar && <div className="linkbar" role="status">{c.bar}{held > 0 && <b> · {held} message{held > 1 ? 's' : ''} held, sent in order when it is back</b>}</div>}
    </>
  );
}

/** Phone navigation: four places and, in the middle, the one button an advisor presses most. */
export function BottomTabs({ st, tab, go, waiting, toggle }: { st: State; tab: Tab; go: (t: Tab) => void; waiting: number; toggle: () => void }) {
  const on = st.presence === 'ONLINE' || st.presence === 'BUSY';
  const t = (k: Tab, l: string, i: string) => <button key={k} aria-current={tab === k ? 'page' : 'false'} onClick={() => go(k)}><Ic n={i} />{l}{k === 'chats' && waiting > 0 && <span className="bdg">{waiting}</span>}</button>;
  return (
    <nav className="tabs" aria-label="Main">
      {t('home', 'Home', 'home')}{t('chats', 'Chats', 'chat')}
      <button className="mid" data-on={on} aria-label={on ? 'Go offline' : 'Go online'} onClick={toggle}><i><Ic n="power" /></i><span>{on ? 'Online' : 'Go online'}</span></button>
      {t('history', 'History', 'hist')}{t('me', 'Me', 'user')}
    </nav>
  );
}
