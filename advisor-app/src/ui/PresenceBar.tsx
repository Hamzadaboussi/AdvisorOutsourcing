import type { Actions } from '../actions';
import type { State } from '../state/types';

const LABEL: Record<string, string> = { ONLINE: 'Online', OFFLINE: 'Offline', PAUSED: 'Paused', BUSY: 'Busy' };
const HINT: Record<string, string> = {
  ONLINE: 'You will receive requests',
  OFFLINE: 'You will not receive requests',
  PAUSED: 'No new requests until you resume',
  BUSY: 'Two chats running, no new requests',
};

export function PresenceBar({ st, actions }: { st: State; actions: Actions }) {
  const live = Object.values(st.sessions).filter((s) => s.state === 'ACTIVE').length;
  return (
    <div className={`presence p-${st.presence.toLowerCase()}`}>
      <div className="p-top">
        <span className="p-dot" />
        <div className="p-text">
          <div className="p-state">{LABEL[st.presence]}{st.presence === 'BUSY' ? ` · ${live} chats` : ''}</div>
          <div className="p-hint">{HINT[st.presence]}</div>
        </div>
      </div>
      <div className="seg" role="group" aria-label="Status">
        <button className={st.presence === 'OFFLINE' ? 'on' : ''} onClick={() => actions.setPresence('OFFLINE')}>Offline</button>
        <button className={st.presence === 'PAUSED' ? 'on' : ''} onClick={() => actions.setPresence('PAUSED')}>Pause</button>
        <button className={st.presence === 'ONLINE' || st.presence === 'BUSY' ? 'on' : ''} onClick={() => actions.setPresence('ONLINE')}>Online</button>
      </div>
    </div>
  );
}
