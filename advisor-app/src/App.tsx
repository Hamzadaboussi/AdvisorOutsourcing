import { useEffect, useMemo, useRef, useState } from 'react';
import { Actions } from './actions';
import { ScriptedProvider } from './ai/scripted';
import { Backend } from './net/backend';
import { Store, useAppState } from './state/store';
import type { HistClient, Stats } from './net/backend';
import { ChatList } from './ui/ChatList';
import { Dashboard } from './ui/Dashboard';
import { History } from './ui/History';
import { ranked } from './state/reducer';
import { ChatPane } from './ui/ChatPane';
import { Login } from './ui/Login';
import { PresenceBar } from './ui/PresenceBar';
import { RequestAlert } from './ui/RequestAlert';
import { Toasts } from './ui/Toasts';
import { Brand } from './ui/Brand';
import { AiSettings } from './ui/AiSettings';
import { setPrefs } from './ai/prefs';

// served by the backend in a hosted setup (same origin, so no CORS and no mixed content); the dev server points at localhost
const BASE = (import.meta.env.VITE_BACKEND as string | undefined) ?? (import.meta.env.DEV ? 'http://localhost:8080' : location.origin);
const ai = new ScriptedProvider();

export function App() {
  const [token, setToken] = useState<string | null>(() => new URLSearchParams(location.search).get('token') ?? sessionStorage.getItem('advisor_token') ?? localStorage.getItem('advisor_token'));
  const [error, setError] = useState<string | undefined>();
  if (!token) return <Login error={error} onLogin={(t, keep) => { (keep ? localStorage : sessionStorage).setItem('advisor_token', t); setToken(t); }} />;
  return <Workspace token={token} onFail={(m) => { sessionStorage.removeItem('advisor_token'); localStorage.removeItem('advisor_token'); setError(m); setToken(null); }} />;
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
    backend.prefs().then(setPrefs).catch(() => {});
    backend.start().catch(() => onFail('Could not sign in. Check the token and that the platform is running.'));
    return () => backend.stop();
  }, [backend, onFail]);

  type View = { type: 'dash' } | { type: 'session'; id: string } | { type: 'history'; cid: string };
  const [view, setView] = useState<View>({ type: 'dash' });
  const [single, setSingle] = useState(false); // side by side is the default; this is the advisor's choice to look at one chat
  const [stats, setStats] = useState<Stats | null>(null);
  const [history, setHistory] = useState<HistClient[]>([]);
  const [q, setQ] = useState('');
  const [aiSet, setAiSet] = useState(false);
  const [panel, setPanel] = useState<'queue' | 'chat'>('queue');
  const liveList = ranked(st).filter((x) => x.state === 'ACTIVE');
  const ended = Object.values(st.sessions).filter((x) => x.state === 'ENDED').length;

  const reload = () => { backend.stats().then(setStats).catch(() => {}); backend.history().then(setHistory).catch(() => {}); };
  useEffect(() => { if (st.me) reload(); }, [st.me, ended]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view.type !== 'dash') return; const t = setInterval(reload, 30_000); return () => clearInterval(t); }, [view.type]); // eslint-disable-line react-hooks/exhaustive-deps

  // a session you just accepted opens by itself; a view whose session is gone falls back to the dashboard
  const lastSel = useRef<string | null>(null);
  useEffect(() => {
    if (st.selected && st.selected !== lastSel.current && st.sessions[st.selected]) { setView({ type: 'session', id: st.selected }); setPanel('chat'); }
    lastSel.current = st.selected;
  }, [st.selected, st.sessions]);
  useEffect(() => { if (liveList.length < 2) setSingle(false); }, [liveList.length]);
  const duel = !single && liveList.length >= 2;

  const selId = view.type === 'session' ? view.id : null;
  const sel = selId ? st.sessions[selId] : undefined;
  // two chats side by side keep their places: the same pair, ordered by when each started, never re-ranked by who waits longest
  const pairRef = useRef<string[]>([]);
  const startedOf = (id: string) => Date.parse(st.sessions[id]?.startedAt ?? '') || 0;
  let ids: string[] = [];
  if (sel) {
    if (duel && sel.state === 'ACTIVE') {
      let pair = pairRef.current.filter((id) => st.sessions[id]?.state === 'ACTIVE');
      if (!pair.includes(sel.id)) pair = [...pair.slice(0, 1), sel.id];
      if (pair.length < 2) { const other = liveList.filter((x) => !pair.includes(x.id)).sort((a, b) => startedOf(a.id) - startedOf(b.id))[0]; if (other) pair = [...pair, other.id]; }
      pair = pair.slice(0, 2).sort((a, b) => startedOf(a) - startedOf(b));
      pairRef.current = pair; ids = pair;
    } else ids = [sel.id];
  }
  const pick = (id: string) => { store.dispatch({ type: 'select', id }); setView({ type: 'session', id }); setPanel('chat'); };
  const live = liveList.length;
  const conn = st.channel;
  const waiting = st.offers.length;
  useEffect(() => { document.title = `${st.presence} · Psychotherapy Advisor desk`; }, [st.presence]);

  return (
    <div id="app" data-panel={panel} data-pres={st.presence.toLowerCase()}>
      {st.link !== 'live' && <div className="linkbar">{st.link === 'connecting' ? 'Connecting to the platform…' : 'Connection to the platform lost. Reconnecting… what you write is kept.'}</div>}
      <aside id="side" aria-label="Chats">
        <div className="sh">
          <PresenceBar st={st} actions={actions} />
          <div className="r"><Brand /><span className="grow" />
            <button className="btn sm" onClick={() => setAiSet(true)} title="AI settings">AI</button><button className="btn sm" onClick={() => { sessionStorage.removeItem('advisor_token'); localStorage.removeItem('advisor_token'); location.reload(); }}>Sign out</button></div>
          <div className="stat" aria-label="Status">
            <div><span>You</span><b className={`sd ${st.presence.toLowerCase()}`}><i />{{ ONLINE: 'Online, receiving requests', OFFLINE: 'Offline', BUSY: 'Busy, in session', PAUSED: 'Paused' }[st.presence] ?? st.presence}</b></div>
            <div><span>Marketplace</span><b className={`sd mk-${conn.toLowerCase()}`} title="Connection to the marketplace"><i />{({ LIVE: 'Connected', RECOVERING: 'Reconnecting…', DOWN: 'Not connected' } as Record<string, string>)[conn.toUpperCase()] ?? conn}</b></div>
            <div><span>Platform</span><b className={`sd lk-${st.link}`}><i />{st.link === 'live' ? 'Live' : st.link === 'connecting' ? 'Connecting…' : 'Lost, retrying'}</b></div>
            <div><span>{st.me?.name ?? '…'}</span><b className="sd on"><i />{live} live{waiting > 0 ? ` · ${waiting} waiting` : ''}</b></div>
          </div>
          <input className="search" type="search" placeholder="Search clients" aria-label="Search clients" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <ChatList st={st} select={pick} q={q} view={view} goDash={() => { setView({ type: 'dash' }); setPanel('chat'); }} history={history} stats={stats} openHist={(c) => { setView({ type: 'history', cid: c }); setPanel('chat'); }} />
      </aside>
      <section id="center" aria-label="Main">
        {view.type === 'dash' && <Dashboard st={st} actions={actions} stats={stats} name={(st.me?.name ?? '').split(' ')[0]} />}
        {view.type === 'history' && (() => { const h = history.find((x) => x.client === view.cid); return h ? <div className="panes"><History h={h} advisorId={st.me?.id ?? 'me'} actions={actions} onBack={() => setPanel('queue')} /></div> : null; })()}
        {view.type === 'session' && (sel ? (
          <div className={`panes${ids.length > 1 ? ' duel' : ''}`}>
            {ids.map((id, i) => (
              <ChatPane key={id} st={st} s={st.sessions[id]} actions={actions} draft={drafts[id] ?? ''} setDraft={(v) => setDrafts((d) => ({ ...d, [id]: v }))} ai={ai}
                past={history.find((h) => h.client.toLowerCase() === st.sessions[id].clientName.toLowerCase())} openHist={() => { setView({ type: 'history', cid: st.sessions[id].clientName }); }} onBack={() => setPanel('queue')} duel={liveList.length >= 2 && i === 0 && sel.state === 'ACTIVE' ? { on: duel, toggle: () => setSingle(duel) } : undefined} />
            ))}
          </div>
        ) : null)}
      </section>
      <nav className="tabs" aria-label="Panels">
        <button data-p="queue" onClick={() => setPanel('queue')}>Chats{waiting > 0 && <span className="badge">{waiting}</span>}</button>
        <button data-p="chat" onClick={() => setPanel('chat')}>Open view</button>
      </nav>
      {aiSet && <AiSettings st={st} actions={actions} onClose={() => setAiSet(false)} />}
      <RequestAlert st={st} actions={actions} store={store} />
      <Toasts st={st} store={store} />
    </div>
  );
}
