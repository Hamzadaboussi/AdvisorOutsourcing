import type { Actions } from '../actions';
import type { State } from '../state/types';

const PRES: Record<string, [string, string]> = {
  OFFLINE: ['OFFLINE', 'You are not receiving requests'],
  ONLINE: ['ONLINE', 'Taking requests. Each one rings full screen'],
  BUSY: ['BUSY', '2 chats running. New requests go to the next advisor'],
  PAUSED: ['PAUSED', 'No new requests. Your chats continue'],
};

export function PresenceBar({ st, actions }: { st: State; actions: Actions }) {
  const p = st.presence;
  const [t, h] = PRES[p];
  const sel = p === 'OFFLINE' ? 'offline' : p === 'PAUSED' ? 'pause' : 'online';
  const btn = (k: string, label: string, fn: () => void) => <button key={k} className={sel === k ? 'on' : ''} onClick={fn}>{label}</button>;
  return (
    <div className={`presbar ${p.toLowerCase()}`}>
      <span className="pd" />
      <div className="pt"><b>{t}</b><span>{h}</span></div>
      <div className="pseg" role="group" aria-label="Availability">
        {btn('offline', 'Offline', () => actions.setPresence('OFFLINE'))}
        {btn('online', p === 'PAUSED' ? 'Resume' : 'Online', () => actions.setPresence('ONLINE'))}
        {btn('pause', 'Pause', () => actions.setPresence('PAUSED'))}
      </div>
    </div>
  );
}
