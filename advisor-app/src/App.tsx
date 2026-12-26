import { useEffect, useMemo, useRef, useState } from 'react';
import { Actions } from './actions';
import { ScriptedProvider } from './ai/scripted';
import { Backend } from './net/backend';
import { Store, useAppState } from './state/store';
import type { HistClient, Stats } from './net/backend';
import { HistList, LiveList } from './ui/ChatList';
import { Ic, useMedia } from './ui/icons';
import { Me } from './ui/Me';
import { Sheet } from './ui/Sheet';
import { Av, mmss } from './ui/avatar';
import { useNow } from './ui/hooks';
import { Dashboard } from './ui/Dashboard';
import { History } from './ui/History';
import { ranked } from './state/reducer';
import { ChatPane } from './ui/ChatPane';
import { Login } from './ui/Login';
import { RequestAlert } from './ui/RequestAlert';
import { Toasts } from './ui/Toasts';
import { BottomTabs, HINT, TopBar } from './ui/TopBar';
import type { Tab } from './ui/TopBar';
import { AiSettings } from './ui/AiSettings';
import { SkillsDialog } from './ui/SkillsDialog';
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

  const desktop = useMedia('(min-width: 900px)');
  const [tab, setTab] = useState<Tab>('home');
  const [openId, setOpenId] = useState<string | null>(null);
  const [histCid, setHistCid] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [history, setHistory] = useState<HistClient[]>([]);
  const [histReady, setHistReady] = useState(false);
  const [q, setQ] = useState('');
  const [sheet, setSheet] = useState<null | 'avail' | 'ai' | 'skills'>(null);
  const [pcol, setPcol] = useState<HTMLElement | null>(null);
  const liveList = ranked(st).filter((x) => x.state === 'ACTIVE');
  const ended = Object.values(st.sessions).filter((x) => x.state === 'ENDED').length;
  const now = useNow(1000) + st.clockOffsetMs;

  const reload = () => { backend.stats().then(setStats).catch(() => {}); backend.history().then((h) => { setHistory(h); setHistReady(true); }).catch(() => setHistReady(true)); };
  useEffect(() => { if (st.me) reload(); }, [st.me, ended]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (tab !== 'home') return; const t = setInterval(reload, 30_000); return () => clearInterval(t); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  // a session you just accepted opens by itself (not the one the platform restored at sign-in); a chat that is gone closes
  const lastSel = useRef<string | null>(null);
  const mounted = useRef(Date.now());
  useEffect(() => {
    if (st.selected && st.selected !== lastSel.current && st.sessions[st.selected] && Date.now() - mounted.current > 2500) { setOpenId(st.selected); setTab('chats'); }
    lastSel.current = st.selected;
  }, [st.selected, st.sessions]);
  useEffect(() => { if (openId && !st.sessions[openId]) setOpenId(null); }, [openId, st.sessions]);
  // on a computer the conversation column is never empty while somebody is waiting
  useEffect(() => { if (desktop && tab === 'chats' && !openId && liveList[0]) setOpenId(liveList[0].id); }, [desktop, tab, openId, liveList.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const sel = openId ? st.sessions[openId] : undefined;
  const pick = (id: string) => { store.dispatch({ type: 'select', id }); setOpenId(id); setTab('chats'); };
  const go = (t: Tab) => { setTab(t); if (t === 'history') setHistCid(null); };
  const signOut = () => { sessionStorage.removeItem('advisor_token'); localStorage.removeItem('advisor_token'); location.reload(); };
  const waiting = st.offers.length + liveList.filter((x) => { const l = [...x.messages].reverse().find((m) => m.dir !== 'sys'); return l?.dir === 'in'; }).length;
  const on = st.presence === 'ONLINE' || st.presence === 'BUSY';
  useEffect(() => { document.title = `${st.presence} · VEYORA Advisor desk`; }, [st.presence]);
  const chatOpen = tab === 'chats' && !!sel;
  const hist = histCid ? history.find((x) => x.client === histCid) : undefined;
  const mini = !chatOpen && tab !== 'me' ? liveList.filter((x) => x.id !== openId).map((x) => ({ x, l: [...x.messages].reverse().find((m) => m.dir !== 'sys') })).find((e) => e.l?.dir === 'in') : undefined;

  return (
    <div id="rd" data-pres={st.presence.toLowerCase()} data-tab={tab} data-chat={chatOpen}>
      <TopBar st={st} actions={actions} tab={tab} go={go} waiting={waiting} onAvail={() => setSheet('avail')} />
      <main className="main" aria-label="Main">
        {tab === 'home' && <Dashboard st={st} actions={actions} stats={stats} name={(st.me?.name ?? '').split(' ')[0]} live={liveList} open={pick} toChats={() => go('chats')} />}
        {tab === 'chats' && (
          <div className="ws" data-chat={!!sel}>
            <div className="lcol"><LiveList st={st} openId={openId} select={pick} q={q} setQ={setQ} /></div>
            <div className="ccol">
              {sel ? (
                <ChatPane key={sel.id} st={st} s={sel} actions={actions} draft={drafts[sel.id] ?? ''} setDraft={(v) => setDrafts((d) => ({ ...d, [sel.id]: v }))} ai={ai}
                  past={history.find((h) => h.client.toLowerCase() === sel.clientName.toLowerCase())} onBack={() => setOpenId(null)} pcol={pcol}
                  others={liveList.filter((x) => x.id !== sel.id)} openOther={pick} />
              ) : <div className="empty" style={{ alignSelf: 'center' }}><Ic n="chat" /><h3>Pick a chat</h3><p>Waiting clients are on the left.</p></div>}
            </div>
            <div className="pcol" ref={setPcol} />
          </div>
        )}
        {tab === 'history' && (hist
          ? <History h={hist} advisorId={st.me?.id ?? 'me'} actions={actions} onBack={() => setHistCid(null)} />
          : <div className="page"><div className="in" style={{ maxWidth: 720 }}><h1 style={{ marginBottom: 8 }}>History</h1><HistList loading={!histReady} history={history} q={q} setQ={setQ} openHist={setHistCid} cid={histCid} /></div></div>)}
        {tab === 'me' && <Me st={st} onAi={() => setSheet('ai')} onSkills={() => setSheet('skills')} onAvail={() => setSheet('avail')} toHistory={() => go('history')} onSignOut={signOut} />}
      </main>
      {mini && mini.l && <div className="mini"><Av name={mini.x.clientName} size={46} /><div><b>{mini.x.clientName} is waiting</b><span>{mmss(now - Date.parse(mini.l.ts))}</span></div><button onClick={() => pick(mini.x.id)}>Reply</button></div>}
      {!(chatOpen && !desktop) && <BottomTabs st={st} tab={tab} go={go} waiting={waiting} toggle={() => void actions.setPresence(on ? 'OFFLINE' : 'ONLINE')} />}
      {sheet === 'skills' && <SkillsDialog onClose={() => setSheet(null)} />}
      {sheet === 'ai' && <AiSettings st={st} actions={actions} onClose={() => setSheet(null)} />}
      {sheet === 'avail' && (
        <Sheet title="Availability" onClose={() => setSheet(null)}>
          <div className="opts">{([['ONLINE', 'online', 'Online'], ['PAUSED', 'paused', 'Pause'], ['OFFLINE', 'offline', 'Offline']] as const).map(([p, d, l]) => {
            const cur = st.presence === p || (st.presence === 'BUSY' && p === 'ONLINE');
            return <button key={p} className="op" aria-pressed={cur} onClick={() => { void actions.setPresence(p); setSheet(null); }}><i className={`dotp ${d}`} /><span><b>{l}</b><span>{HINT[p]}</span></span></button>;
          })}</div>
        </Sheet>
      )}
      <RequestAlert st={st} actions={actions} store={store} />
      <Toasts st={st} store={store} />
    </div>
  );
}
