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
  const [q, setQ] = useState('');
  const [panel, setPanel] = useState<'queue' | 'chat'>('queue');
  const pick = (id: string) => { store.dispatch({ type: 'select', id }); setPanel('chat'); };
  const live = Object.values(st.sessions).filter((x) => x.state === 'ACTIVE').length;
  const conn = st.channel;
  const waiting = st.offers.length;
  useEffect(() => { document.title = `${st.presence} · Advisor desk`; }, [st.presence]);

  return (
    <div id="app" data-panel={panel} data-pres={st.presence.toLowerCase()}>
      {st.link !== 'live' && <div className="linkbar">{st.link === 'connecting' ? 'Connecting to the platform…' : 'Connection to the platform lost. Reconnecting… what you write is kept.'}</div>}
      <aside id="side" aria-label="Chats">
        <div className="sh">
          <PresenceBar st={st} actions={actions} />
          <div className="r"><span className="brandname">Advisor desk</span><span className="grow" />
            <button className="btn" onClick={() => { sessionStorage.removeItem('advisor_token'); location.reload(); }}>Sign out</button></div>
          <div className="r"><span className={`pill ${conn}`} title="Connection to the marketplace"><i /><span>{conn}</span></span><span className="small muted">{st.me?.name ?? '…'} · {live} live</span></div>
          <input className="search" type="search" placeholder="Search clients" aria-label="Search clients" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <ChatList st={st} select={pick} q={q} />
      </aside>
      <section id="center" aria-label="Main">
        {sel ? <div className="panes"><ChatPane key={sel.id} st={st} s={sel} actions={actions} draft={drafts[sel.id] ?? ''} setDraft={setDraft} ai={ai} onBack={() => setPanel('queue')} /></div> : (
          <div className="blank"><h2>{st.presence === 'ONLINE' ? 'Waiting for a client' : 'You are ' + st.presence.toLowerCase()}</h2><p className="muted">{st.presence === 'ONLINE' ? 'A request will appear here with a countdown.' : 'Go online to start receiving requests.'}</p></div>
        )}
      </section>
      <nav className="tabs" aria-label="Panels">
        <button data-p="queue" onClick={() => setPanel('queue')}>Chats{waiting > 0 && <span className="badge">{waiting}</span>}</button>
        <button data-p="chat" onClick={() => setPanel('chat')}>Open view</button>
      </nav>
      <RequestAlert st={st} actions={actions} />
      <Toasts st={st} store={store} />
    </div>
  );
}
