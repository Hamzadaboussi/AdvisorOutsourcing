import { useEffect, useMemo, useRef, useState } from 'react';
import { Actions } from './actions';
import { ScriptedProvider } from './ai/scripted';
import { Backend } from './net/backend';
import { Store, useAppState } from './state/store';
import { ChatList } from './ui/ChatList';
import { ChatPane } from './ui/ChatPane';
import { Login } from './ui/Login';
import { PresenceBar } from './ui/PresenceBar';
import { RequestAlert } from './ui/RequestAlert';
import { SidePanel } from './ui/SidePanel';
import { Toasts } from './ui/Toasts';

// served by the backend in a hosted setup (same origin, so no CORS and no mixed content); the dev server points at localhost
const BASE = (import.meta.env.VITE_BACKEND as string | undefined) ?? (import.meta.env.DEV ? 'http://localhost:8080' : location.origin);
const ai = new ScriptedProvider();

export function App() {
  const [token, setToken] = useState<string | null>(() => new URLSearchParams(location.search).get('token') ?? sessionStorage.getItem('advisor_token'));
  const [error, setError] = useState<string | undefined>();
  if (!token) return <Login error={error} onLogin={(t) => { sessionStorage.setItem('advisor_token', t); setToken(t); }} />;
  return <Workspace token={token} onFail={(m) => { sessionStorage.removeItem('advisor_token'); setError(m); setToken(null); }} />;
}

function Workspace({ token, onFail }: { token: string; onFail: (m: string) => void }) {
  const store = useMemo(() => new Store(), [token]);
  const backend = useMemo(() => new Backend(BASE, token, store), [token, store]);
  const actions = useMemo(() => new Actions(backend, store), [backend, store]);
  const st = useAppState(store);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    backend.start().catch(() => onFail('Could not sign in. Check the token and that the platform is running.'));
    return () => backend.stop();
  }, [backend, onFail]);

  const sel = st.selected ? st.sessions[st.selected] : undefined;
  const setDraft = (v: string) => sel && setDrafts((d) => ({ ...d, [sel.id]: v }));

  return (
    <div className={`app pres-${st.presence.toLowerCase()}`}>
      {st.link !== 'live' && <div className="linkbar">{st.link === 'connecting' ? 'Connecting to the platform…' : 'Connection to the platform lost. Reconnecting… what you write is kept.'}</div>}
      <nav className="left">
        <div className="me"><b>{st.me?.name ?? '…'}</b><button className="link" onClick={() => { sessionStorage.removeItem('advisor_token'); location.reload(); }}>Sign out</button></div>
        <PresenceBar st={st} actions={actions} />
        <ChatList st={st} select={(id) => store.dispatch({ type: 'select', id })} />
      </nav>
      <main className="center">
        {sel ? <ChatPane st={st} s={sel} actions={actions} draft={drafts[sel.id] ?? ''} setDraft={setDraft} /> : (
          <div className="blank"><h2>{st.presence === 'ONLINE' ? 'Waiting for a client' : 'You are ' + st.presence.toLowerCase()}</h2><p className="muted">{st.presence === 'ONLINE' ? 'A request will appear here with a sound and a countdown.' : 'Go online to start receiving requests.'}</p></div>
        )}
      </main>
      {sel && <SidePanel st={st} s={sel} actions={actions} ai={ai} onUse={(lines) => setDraft(lines.join('\n\n'))} />}
      <RequestAlert st={st} actions={actions} />
      <Toasts st={st} store={store} />
    </div>
  );
}
