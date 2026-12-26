import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import type { AIProvider } from '../ai/provider';
import { riskOf } from '../ai/danger';
import type { Sess, State } from '../state/types';
import { Av, colOf, hhmm, mmss } from './avatar';
import { useNow } from './hooks';
import { createPortal } from 'react-dom';
import { ClientPanel } from './Drawer';
import type { PanelTab } from './Drawer';
import { Ic, MarkRing, useMedia } from './icons';
import { Sheet } from './Sheet';
import { Thread } from './Thread';
import { SessionSummary } from './Summary';
import { RecapBar, Suggestions, WrapUp } from './Support';
import { useCoach } from '../ai/useCoach';
import { STAGES } from '../ai/coach';
import type { WrapDraft } from '../ai/support';
import { emptyFile } from '../ai/clientfile';
import type { ClientFile } from '../ai/clientfile';
import type { HistClient } from '../net/backend';
import { CHIPS, DECK, EMO, TPL, fillTpl } from './templates';
import { draftWrap, tarotIdeas, useHint, useRecap } from '../ai/useSupport';
import { useAutopilot } from '../ai/useAutopilot';

const RT = 60, NUDGE_MS = 30_000;

export function ChatPane({ st, s, actions, draft, setDraft, ai, onBack, past, pcol, others, openOther }: {
  st: State; s: Sess; actions: Actions; draft: string; setDraft: (v: string) => void; ai: AIProvider; onBack: () => void;
  past?: HistClient; pcol: HTMLElement | null; others: Sess[]; openOther: (id: string) => void;
}) {
  const desktop = useMedia('(min-width: 900px)');
  const [tray, setTray] = useState<null | 'menu' | 'emoji' | 'tpl'>(null);
  const [aiOpen, setAiOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 900);
  const [sheet, setSheet] = useState(false);
  const now = useNow(250) + st.clockOffsetMs;
  const left = Date.parse(s.endAt) - now;
  const closed = s.state !== 'ACTIVE';
  const off = st.link !== 'live' || closed;
  const endRef = useRef<HTMLDivElement>(null);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ending, setEnding] = useState(false);
  const [closing, setClosing] = useState('');
  const [sendClosing, setSendClosing] = useState(true);
  const [note, setNote] = useState('');
  const [emoTab, setEmoTab] = useState('Suggested');
  const [queue, setQueue] = useState(0);
  const [noteMood, setNoteMood] = useState('');
  const stopRef = useRef({ stopped: false });
  const taRef = useRef<HTMLTextAreaElement>(null);
  const msgsRef = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(0);
  const atBottom = useRef(true);
  const [quietOff, setQuietOff] = useState(0);
  const name1 = s.clientName.split(' ')[0];
  const advisorId = st.me?.id ?? 'me';
  const [file, setFileState] = useState<ClientFile>(emptyFile);
  const saveT = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { void actions.backend.clientFile(s.clientName).then(setFileState).catch(() => {}); }, [actions, s.clientName]);
  const setFile = (f: ClientFile) => { setFileState(f); if (saveT.current) clearTimeout(saveT.current); saveT.current = setTimeout(() => void actions.backend.saveClientFile(s.clientName, f).catch(() => {}), 600); };
  const auto = useAutopilot(st, s, actions, file, draft);
  const mem = useRecap(actions, s.clientName);
  const draftRef = useRef('');
  draftRef.current = draft;
  const hint = useHint(st, s, actions, file, mem.recap, closed || auto.on, () => draftRef.current);
  const coach = useCoach(st, s, actions, ai, file, '');
  const [tab, setTab] = useState<PanelTab>('coach');
  const askRef = useRef<HTMLInputElement>(null);
  const [composerNote, setComposerNote] = useState('');
  const angleRef = useRef<string>('');
  const [pulled, setPulled] = useState('');
  const [cardIdeas, setCardIdeas] = useState<string[]>([]);
  const [guide, setGuide] = useState('');
  const [wrap, setWrap] = useState<WrapDraft | null>(null);
  const [wrapBusy, setWrapBusy] = useState(false);
  const [wrapVal, setWrapVal] = useState({ summary: '', facts: [] as boolean[], told: [] as boolean[], reminder: true });
  const [wrapConsent, setWrapConsent] = useState(false);
  const open = (t?: PanelTab) => { setTab(t ?? 'coach'); if (!desktop) setSheet(true); };
  const autoOk = s.channel === 'mock-nebula'; // automatic reply exists only on the simulated marketplace

  // scroll only the message list (never the page around it), so the layout stays still
  useLayoutEffect(() => { const t = taRef.current; if (!t) return; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, Math.round(window.innerHeight * 0.3)) + 'px'; }, [draft]);
  const toEnd = () => { const el = msgsRef.current; if (el) el.scrollTop = el.scrollHeight; };
  const lastOut = useRef(0);
  useLayoutEffect(() => {
    if (closed) return; // a closed chat has its own scroll (below)
    const last = s.messages[s.messages.length - 1];
    const mine = !!last && last.dir === 'out';
    if (mine && s.messages.length !== lastOut.current) atBottom.current = true; // what you send always brings you to the end
    lastOut.current = mine ? s.messages.length : lastOut.current;
    if (atBottom.current) { toEnd(); setAway(0); }
    else setAway((n) => n + 1);
  }, [s.messages.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (atBottom.current) toEnd(); }, [s.typing, queue, draft.length === 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // the list changes height when the reply box, the strips or the drawer open: stay at the end
    const el = msgsRef.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { if (atBottom.current) toEnd(); });
    const mo = new MutationObserver(() => { if (atBottom.current) toEnd(); }); // a tick, a reaction, a typing row: the end stays in view
    ro.observe(el); mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);
  useEffect(() => () => { if (idle.current) clearTimeout(idle.current); }, []);

  const onType = (v: string) => {
    setDraft(v);
    actions.typing(s.id, v.length > 0);
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => actions.typing(s.id, false), 2500);
  };
  const submit = async () => {
    const parts = draft.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length || off) return;
    if (angleRef.current) { actions.backend.aiLog({ sessionId: s.id, kind: 'ANGLE', outcome: draft.trim() === angleRef.current ? 'UNCHANGED' : 'EDITED' }); angleRef.current = ''; }
    setDraft(''); setComposerNote(''); hint.clearPick();
    actions.typing(s.id, false);
    atBottom.current = true; toEnd();
    await runLines(parts);
  };
  const runLines = async (lines: string[]) => {
    if (off || !lines.length) return;
    stopRef.current = { stopped: false };
    await actions.sendMany(s.id, lines, stopRef.current, setQueue);
  };

  const openEnd = () => { setClosing(fillTpl(TPL[6].t, name1)); setSendClosing(true); startWrap(); setEnding(true); };
  const startWrap = () => {
    setWrap(null); setWrapConsent(!!mem.recap?.consent); setNote(summary()); setWrapVal({ summary: summary(), facts: [], told: [], reminder: true });
    setWrapBusy(true);
    void draftWrap(st, s, actions, file).then((d) => {
      if (d) { setWrap(d); setNote(d.summary); setWrapVal({ summary: d.summary, facts: d.facts.map(() => true), told: d.told.map(() => true), reminder: true }); }
    }).catch(() => {}).finally(() => setWrapBusy(false));
  };
  /** The plain text shown if the AI cannot draft the notes. */
  const summary = () => `Talked with ${name1}.`;
  const finishing = useRef(false);
  const finish = async () => {
    if (finishing.current) return;   // one click, one closing message
    finishing.current = true;
    setEnding(false);
    if (!closed && sendClosing && closing.trim()) await actions.send(s.id, closing.trim());
    if (!closed) await actions.hangUp(s.id);
    const text = wrapVal.summary.trim() || note.trim();
    if (text) await actions.saveNote(s.id, text, noteMood);
    try {
      if (wrapConsent !== !!mem.recap?.consent) await actions.backend.setConsent(s.clientName, wrapConsent);
      if (wrapConsent && wrap) {
        await actions.backend.saveWrapup(s.clientName, {
          sessionId: s.id, facts: wrap.facts.filter((_, i) => wrapVal.facts[i]), told: wrap.told.filter((_, i) => wrapVal.told[i]),
          reminder: wrap.reminder && wrapVal.reminder ? { text: wrap.reminder.text, dueAt: new Date(Date.now() + wrap.reminder.days * 86400000).toISOString() } : null,
        });
      }
      mem.reload();
    } catch { /* the session note is saved; the extra notes can be written in the client card */ }
    finishing.current = false;
  };
  // a session the client or the clock closed asks for its note after a moment, like the prototype
  useEffect(() => {
    if (s.state !== 'OVER') return;
    const t = setTimeout(() => { startWrap(); setEnding(true); }, 1500);
    return () => clearTimeout(t);
  }, [s.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const thread = s.messages.filter((m) => m.dir !== 'sys');
  const items = s.messages;
  const histSess = past?.sessions.find((x) => x.id === s.id);
  // a closed chat opens at its end: the last messages, then the score and summary
  useLayoutEffect(() => { if (closed) { atBottom.current = false; toEnd(); } }, [closed, s.id, items.length, histSess?.mood, histSess?.note]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastTs = thread.length ? Date.parse(thread[thread.length - 1].ts) : Date.parse(s.startedAt);
  const durSec = Math.max(0, Math.round((Math.min(Date.parse(s.endAt), lastTs) - Date.parse(s.startedAt)) / 1000));

  const lastReal = [...s.messages].reverse().find((m) => m.dir !== 'sys');
  const waitingSince = !closed && lastReal?.dir === 'in' ? Date.parse(lastReal.ts) : 0;
  const waitMs = waitingSince ? Math.max(0, now - waitingSince) : 0;
  const pres = closed ? { k: 'off', t: s.state === 'OVER' ? 'Client left, note needed' : 'Session closed' } : s.typing ? { k: 'ty', t: 'Typing…' } : waitingSince ? { k: 'wait', t: `Waiting for you ${mmss(waitMs)}` } : { k: 'on', t: 'Your turn is done' };
  const lastIn = [...s.messages].reverse().find((m) => m.dir === 'in');
  const lvl = !waitingSince ? 'ok' : waitMs > RT * 1000 ? 'late' : waitMs > RT * 700 ? 'soon' : 'ok';
  const youTyping = !!draft.trim();
  const quietMs = lastReal?.dir === 'out' && !closed ? now - Date.parse(lastReal.ts) : 0;
  const nudge = !closed && !s.typing && lastReal?.dir === 'out' && quietMs > NUDGE_MS && quietOff !== Date.parse(lastReal.ts);
  const tplQ = /^\/(\w*)$/.exec(draft);
  const tplList = tplQ ? TPL.filter((t) => t.k.toLowerCase().replace(/\s/g, '').startsWith(tplQ[1].toLowerCase())) : [];
  const mood = '';
  const sug = /distress|crisis|despair|hopeless/i.test(mood) ? ['🤍', '🫂', '🕊️'] : /worr|anx|afraid|scared|sad|hurt|guilt|torn|heavy|nervous/i.test(mood) ? ['🤍', '🫂', '🌿', '🙏', '🕊️', '🌤️'] : /reliev|grate|happy|calm|hopeful|reassur/i.test(mood) ? ['😊', '🙏', '✨', '🌸', '💛', '🫶'] : ['🌙', '🤔', '🙂', '✨', '🌿', '🔮'];
  const emoList = emoTab === 'Suggested' ? sug : EMO[emoTab];
  const insert = (t: string) => {
    const ta = taRef.current; const a = ta?.selectionStart ?? draft.length, b = ta?.selectionEnd ?? draft.length;
    const v = draft.slice(0, a) + t + draft.slice(b); setDraft(v); onType(v);
    requestAnimationFrame(() => { ta?.focus(); ta?.setSelectionRange(a + t.length, a + t.length); });
  };
  const pullCard = () => { const c = DECK[Math.floor(Math.random() * DECK.length)]; setDraft(`I drew ${c[0]} for you: ${c[1]}.`); setPulled(c[0]); setCardIdeas([]); };
  const cardHelp = () => { void tarotIdeas(st, s, actions, pulled).then(setCardIdeas).catch(() => setCardIdeas([])); };
  const topic = '';
  const chips = CHIPS.filter((k) => k !== 'Welcome back' || !!past);
  const scrolled = () => { const el = msgsRef.current; if (!el) return; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; if (atBottom.current) setAway(0); };

  const goTool = (k: string) => {
    if (k === 'card') { pullCard(); setTray(null); }
    else if (k === 'emoji') setTray('emoji');
    else if (k === 'tpl') setTray('tpl');
    else if (k === 'ask') { setTray(null); setAiOpen(true); setTimeout(() => askRef.current?.focus(), 60); }
    else if (k === 'auto') auto.setOn(!auto.on);
    else if (k === 'file') { setTray(null); open('file'); }
    else if (k === 'coach') { setTray(null); open('coach'); }
    else if (k === 'report') { setTray(null); void actions.alertSupervisor(s.id, 'The advisor flagged this chat'); }
  };
  const tiles: [string, string, string][] = [['card', 'Pull a card', 'card'], ['emoji', 'Emoji', 'smile'], ['ask', 'Ask the AI', 'spark'], ['tpl', 'Templates', 'tpl'],
    ...(autoOk ? [['auto', auto.on ? 'Auto reply on' : 'Auto reply', 'bolt'] as [string, string, string]] : []), ['file', 'Client file', 'file'], ['coach', 'Coach', 'coach'], ['report', 'Tell supervisor', 'flag']];
  const showTpl = tray === 'tpl' || !!tplQ;
  const panel = (
    <ClientPanel s={s} left={left} advisorId={advisorId} file={file} setFile={setFile} coach={coach} setDraft={(v) => { setDraft(v); setSheet(false); }} tab={tab} setTab={setTab} past={past}
      recap={<RecapBar recap={mem.recap} name={name1} />}
      notes={{ consent: !!mem.recap?.consent, setConsent: (v) => void mem.setConsent(v), forget: () => void mem.forget() }} />
  );
  const clockCls = !closed && left < 30000 ? ' crit' : !closed && left < 60000 ? ' low' : '';

  return (
    <article className="chat" style={{ ['--cc' as string]: colOf(s.clientName) }}>
      <header className="chd">
        <button className="bk" onClick={onBack} aria-label="Back to chats"><Ic n="back" /></button>
        <MarkRing className="rg" left={closed ? 0 : left} total={s.packMs}><Av name={s.clientName} size={36} /></MarkRing>
        <span className="idb"><h2>{s.clientName}</h2><span className="cst"><i className={`dotp ${pres.k === 'off' ? 'offline' : 'online'}`} />{pres.t}</span></span>
        <span className={`clk${clockCls}`}><b>{closed ? 'Closed' : mmss(left)}</b><span>{closed ? 'session over' : 'left in pack'}</span></span>
        {!closed ? <button className="end" onClick={openEnd} aria-label={`End session with ${s.clientName}`}>End</button> : <span />}
      </header>

      <div className="cbd">
        <div className="ctop">
          {others.length > 0 && <div className="swc" role="group" aria-label="Open chats">{[s, ...others].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)).map((x) => {
            const l = [...x.messages].reverse().find((m) => m.dir !== 'sys');
            const w = x.state === 'ACTIVE' && l?.dir === 'in' ? Math.max(0, now - Date.parse(l.ts)) : -1;
            return <button key={x.id} aria-pressed={x.id === s.id} onClick={() => x.id !== s.id && openOther(x.id)}><Av name={x.clientName} size={26} />{x.clientName.split(' ')[0]}{w >= 0 && <span className="pill wait">{mmss(w)}</span>}</button>;
          })}</div>}
          <div className="ctxrow">
            {file.rel.slice(0, 2).map((r, i) => <button key={i} onClick={() => open('file')}>{r.name} · {r.rel.toLowerCase()}</button>)}
            <button className="f" onClick={() => open('file')}><Ic n="file" />Client file</button>
            <button className="f" onClick={() => open('coach')}><Ic n="coach" />Coach{coach.out ? ` · ${STAGES[coach.out.stage]}` : ''}</button>
            <button onClick={() => open('last')}><Ic n="hist" />Last session</button>
          </div>
          {auto.stopNote && <div className="crisis" role="alert"><strong>Auto reply is off</strong><span>{auto.stopNote}</span><div><button className="btn" onClick={auto.clearStop}>Got it</button></div></div>}
        </div>

        <div className="log" id="log" ref={msgsRef} onScroll={scrolled} role="log" aria-live="polite" tabIndex={0}>
          <div className="sys n">{closed ? `Session closed · ${hhmm(s.startedAt)}` : `New paid session · ${hhmm(s.startedAt)}`}</div>
          {closed && items.length === 0 && <p className="small muted histnote">No messages were kept for this session.</p>}
          <Thread items={items} name={s.clientName} />
          {closed && <SessionSummary name={name1} messages={thread} durSec={durSec} mood={noteMood || histSess?.mood || ''} note={histSess?.note || ''}
            facts={file.facts} told={(mem.recap?.told ?? []).map((t) => t.body)} reminder={mem.recap?.ask?.body ?? ''} />}
          <div className={`typrow${s.typing ? ' on' : ''}`}><div className="gr in"><Av name={s.clientName} size={30} /><div className="gs"><div className="m"><div className="dots" aria-label="Typing"><span /><span /><span /></div></div></div></div></div>
          <div ref={endRef} />
        </div>

        <div className="cw">
          <button className="newm" hidden={away === 0} onClick={() => { atBottom.current = true; toEnd(); setAway(0); }}>↓ {away} new</button>

          {auto.on && !closed && autoOk && (
            <div className="autobar" role="status">
              <div className="arow">
                <span className={`aph ${auto.phase}`}><i />{{
                  idle: `Auto reply is on · waiting for ${name1}`, waiting: `${name1} wrote · answering in a moment`, paused: 'Paused while you type', thinking: 'Thinking…',
                  typing: `Typing and sending${auto.left > 1 ? ` · ${auto.left} messages` : ''}`, off: '',
                }[auto.phase]}</span>
                <small className="muted">{auto.live === null ? '' : auto.live ? 'Claude' : 'scripted fallback'}</small>
                <span className="grow" />
                <button className="btn sm" onClick={() => auto.setOn(false)}>Take over</button>
              </div>
              {auto.steers.length > 0 && <div className="achips">{auto.steers.map((x, i) => <span key={i} className="achip">{x}<button aria-label="Remove this direction" onClick={() => auto.dropSteer(i)}>×</button></span>)}</div>}
              <form className="aguide" onSubmit={(e) => { e.preventDefault(); if (guide.trim()) { auto.steer(guide); setGuide(''); } }}>
                <input value={guide} onChange={(e) => setGuide(e.target.value)} placeholder="Guide it live: ask about his job, be warmer, wrap up…" aria-label="Guide the automatic reply" />
                <button className="btn brand sm" type="submit" disabled={!guide.trim()}>Guide</button>
              </form>
              <div className="aquick">{['Warmer', 'Shorter', 'Ask a question', 'Offer a tarot spread', 'Wrap up gently'].map((q) => <button key={q} type="button" className="mchip" onClick={() => auto.steer(q)}>{q}</button>)}</div>
            </div>
          )}
          {queue > 0 && <div className="oqb"><span>Typing and sending · <b>{queue} more message{queue > 1 ? 's' : ''}</b></span><button className="btn sm" onClick={() => { stopRef.current.stopped = true; }}>Stop</button></div>}

          {!closed && (waitingSince || youTyping) && (
            <div className={`wbar${lvl === 'late' ? ' late' : ''}`}>
              <span>{waitingSince ? `${name1} is waiting · ${mmss(waitMs)}` : `${name1} can see you typing`}</span>
              {waitingSince > 0 && <><i><b style={{ width: `${Math.min(100, waitMs / (RT * 10))}%` }} /></i><span>target {mmss(RT * 1000)}</span></>}
            </div>
          )}
          {nudge && <div className="slot"><span><b>{name1} has been quiet for {mmss(quietMs)}.</b> A short nudge can bring them back.</span>
            <button className="btn brand sm" onClick={() => setDraft(`${name1}, are you still with me? I am here when you are ready.`)}>Add a nudge</button>
            <button className="btn sm" onClick={() => setQuietOff(Date.parse(lastReal!.ts))}>Wait</button></div>}
          {st.channel !== 'LIVE' && !closed && <p className="offnote">The marketplace connection is {st.channel === 'DOWN' ? 'down' : 'unstable'}. What you write is held and sent in order when it is back.</p>}

          {closed ? (
            <div className="closedbar"><span><b>Session closed</b>{s.state === 'OVER' ? ' · write your note to finish' : ' · this chat is read-only'}</span>
              {s.state === 'OVER' && <button className="btn brand" onClick={() => { startWrap(); setEnding(true); }}>Write your note</button>}</div>
          ) : (
            <>
              {!auto.on && !tray && <Suggestions hint={hint.hint} name={name1} pick={hint.pick} onPick={(m, t, d) => { hint.choose(m, t); if (d) setDraft(d); setComposerNote(t); taRef.current?.focus(); }}
                auto={hint.auto} setAuto={hint.setAuto} busy={hint.busy} stale={hint.stale} error={hint.error} onGenerate={(a) => void hint.generate(a)} inputRef={askRef} open={aiOpen} setOpen={setAiOpen} />}
              {pulled && <div className="cardask"><button className="mchip" onClick={cardHelp}>Ideas for {pulled}</button>{cardIdeas.map((x) => <button key={x} className="mchip" onClick={() => { setDraft(x); setComposerNote('Is this about ' + name1 + ', and do you mean it?'); }}>{x}</button>)}</div>}
              {composerNote && <p className="cnote" role="status">{hint.pick ? <><b>{hint.pick}.</b> Edit it so it is yours, then send.</> : composerNote}</p>}
              {!tray && !showTpl && <div className="hints">{chips.map((k) => <button key={k} disabled={off} onClick={() => setDraft(fillTpl(TPL.find((t) => t.k === k)!.t, name1, topic || undefined))}>{k}</button>)}<button disabled={off} onClick={pullCard}>Pull a card</button></div>}
              {tray === 'menu' && <div className="tray">{tiles.map(([k, l, i]) => <button key={k} className="tl" disabled={off && k !== 'file' && k !== 'coach'} aria-pressed={k === 'auto' ? auto.on : undefined} onClick={() => goTool(k)}><Ic n={i} />{l}</button>)}</div>}
              {tray === 'emoji' && <div className="tray"><div className="wide">
                <div className="ect">{['Suggested', ...Object.keys(EMO)].map((t) => <button key={t} className={t === emoTab ? 'on' : ''} onClick={() => setEmoTab(t)}>{t}</button>)}</div>
                <div className="emo">{emoList.map((e) => <button key={e} aria-label={`Insert ${e}`} onClick={() => insert(e)}>{e}</button>)}</div></div></div>}
              {showTpl && <div className="tray"><div className="wide"><div className="tp">{(tplQ ? tplList : TPL).map((t) => <button key={t.k} onClick={() => { setDraft(fillTpl(t.t, name1)); setTray(null); taRef.current?.focus(); }}><b>{t.k}</b> · {fillTpl(t.t, name1).slice(0, 56)}…</button>)}{tplQ && !tplList.length && <button disabled>No template matches</button>}</div></div></div>}
              <form id="say" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
                <button type="button" className="cxi" aria-expanded={!!tray} aria-label="More: card, emoji, AI, templates" onClick={() => setTray(tray ? null : 'menu')}><Ic n="plus" /></button>
                <textarea ref={taRef} value={draft} rows={1} disabled={off} aria-label={`Reply to ${s.clientName}`}
                  onChange={(e) => onType(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') { setTray(null); if (tplQ) setDraft(''); } if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
                  placeholder={`Reply to ${name1}`} />
                <button type="submit" className="cxi s" disabled={!draft.trim() || off} aria-label="Send"><Ic n="up" /></button>
              </form>
            </>
          )}
        </div>
      </div>

      {desktop && pcol ? createPortal(panel, pcol) : null}
      {!desktop && sheet && <Sheet title={s.clientName} onClose={() => setSheet(false)} tall label="Client panel">{panel}</Sheet>}

      {ending && (
        <div className="alertbg" role="dialog" aria-modal="true" aria-labelledby="end-h">
          <div className="ecard" style={{ ['--cc' as string]: colOf(s.clientName) }}>
            <header className="ehead">
              <Av name={s.clientName} size={40} />
              <div>
                <h2 id="end-h">{s.state === 'OVER' ? (left <= 0 ? 'Time is up' : `${name1} hung up`) : `End session with ${name1}?`}</h2>
                <p className="muted">{mmss(Math.min(s.packMs, Math.max(0, now - Date.parse(s.startedAt))))} of {mmss(s.packMs)} · {thread.length} messages</p>
              </div>
            </header>
            <div className="ebody endf">
              {!closed && <section className="fld"><label htmlFor="endmsg">Closing message</label><textarea id="endmsg" rows={2} value={closing} onChange={(e) => setClosing(e.target.value)} />
                <label className="chk"><input type="checkbox" checked={sendClosing} onChange={(e) => setSendClosing(e.target.checked)} /> Send it before ending</label></section>}
              <WrapUp name={name1} draft={wrap} loading={wrapBusy} consent={wrapConsent} setConsent={setWrapConsent} value={wrapVal} onChange={setWrapVal} />
              <section className="fld"><label>How did {name1} leave?</label>
                <div className="moods" role="group" aria-label="How did the client leave?">{['Relieved', 'Hopeful', 'Unsure', 'Worried', 'Upset'].map((m) => <button key={m} type="button" className={`mchip${noteMood === m ? ' on' : ''}`} aria-pressed={noteMood === m} onClick={() => setNoteMood(noteMood === m ? '' : m)}>{m}</button>)}</div></section>
            </div>
            <footer className="efoot">
              {!closed && <button className="btn" onClick={() => setEnding(false)}>Keep chatting</button>}
              <button className={`btn ${closed ? 'brand' : 'accent'}`} onClick={() => void finish()}>{closed ? 'Save note and finish' : 'End session'}</button>
            </footer>
          </div>
        </div>
      )}
    </article>
  );
}
