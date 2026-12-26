import { Roll } from './Roll';
import { DashSkeleton, Sk } from './Skel';
import { useEffect, useRef, useState } from 'react';
import type { Actions } from '../actions';
import { aiCountToday } from '../net/backend';
import type { Stats } from '../net/backend';
import type { State } from '../state/types';
import { Av, mmss } from './avatar';
import { useNow } from './hooks';
import type { Sess } from '../state/types';

const DAYT = 257, RT = 60, WEEKT = 1800, CONVT = 35;
const OKI = <svg className="ki" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3.2 3L13 4.5" /></svg>;
const WARNI = <svg className="ki" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 2.5l6 10.5H2z" /><path d="M8 7v3M8 11.8v.1" /></svg>;
const W = 560, H = 240, PL = 44, PR = 84, PT = 22, PB = 30, PW = W - PL - PR, PH = H - PT - PB, BAND = PW / 7;

type Day = Stats['days'][number];

function Bar({ days, onTip }: { days: Day[]; onTip: (t: { x: number; y: number; html: string } | null) => void }) {
  const max = Math.max(300, Math.ceil(Math.max(...days.map((d) => d.min)) / 100) * 100);
  const y = (v: number) => PT + PH - (v / max) * PH, base = PT + PH, bw = 24;
  const hi = days.reduce((a, d, i) => (d.min > days[a].min ? i : a), 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Minutes worked per day, with a target of ${DAYT} minutes a day`}>
      {[0, 1, 2, 3].map((k) => { const t = (max / 3) * k; return <g key={k}><line className="gl" x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} /><text className="tx" x={PL - 8} y={y(t) + 4} textAnchor="end">{Math.round(t)}</text></g>; })}
      {days.map((d, i) => {
        const x = PL + BAND * i + (BAND - bw) / 2, t = y(d.min);
        return (
          <g key={i}>
            <path className="bar" style={{ animationDelay: `${250 + i * 60}ms` }} d={`M${x},${base} L${x},${t + 4} Q${x},${t} ${x + 4},${t} L${x + bw - 4},${t} Q${x + bw},${t} ${x + bw},${t + 4} L${x + bw},${base} Z`} />
            <text className="tx" x={x + bw / 2} y={H - 10} textAnchor="middle">{d.d}</text>
            {(i === hi || i === days.length - 1) && <text className="tx v" x={x + bw / 2} y={t - 6} textAnchor="middle">{d.min}</text>}
            <rect className="hit" x={PL + BAND * i} y={PT} width={BAND} height={PH + PB}
              onMouseMove={(e) => { const r = (e.currentTarget.closest('.chwrap') as HTMLElement).getBoundingClientRect(); const o = d.min - DAYT; onTip({ x: e.clientX - r.left + 12, y: e.clientY - r.top - 8, html: `<b>${d.d}</b> · ${d.min} min<br>${o >= 0 ? o + ' over' : -o + ' under'} the daily target` }); }}
              onMouseLeave={() => onTip(null)} />
          </g>
        );
      })}
      <line className="ref" x1={PL} x2={W - PR + 8} y1={y(DAYT)} y2={y(DAYT)} /><text className="tx" x={W - PR + 12} y={y(DAYT) + 4}>Target {DAYT}</text>
    </svg>
  );
}

function Line({ days, onTip }: { days: Day[]; onTip: (t: { x: number; y: number; html: string } | null) => void }) {
  const vals = days.map((d) => d.replySec).filter((v): v is number => v != null);
  const lo = Math.min(30, Math.floor(Math.min(...vals, 30) / 10) * 10), hi = Math.max(70, Math.ceil(Math.max(...vals, 70) / 10) * 10);
  const y = (v: number) => PT + PH - ((v - lo) / (hi - lo)) * PH, x = (i: number) => PL + BAND * (i + 0.5);
  const [h, setH] = useState<number | null>(null);
  const pts = days.map((d, i) => (d.replySec == null ? null : [i, d.replySec] as const)).filter((p): p is readonly [number, number] => p != null);
  const ticks: number[] = []; for (let t = lo; t <= hi; t += 10) ticks.push(t);
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Average response time per day in seconds, with a target of ${RT} seconds`}
      onMouseMove={(e) => {
        const b = e.currentTarget.getBoundingClientRect(), vx = ((e.clientX - b.left) / b.width) * W;
        const i = Math.max(0, Math.min(6, Math.round((vx - PL) / BAND - 0.5))); setH(i);
        const r = (e.currentTarget.closest('.chwrap') as HTMLElement).getBoundingClientRect(), v = days[i].replySec;
        onTip({ x: e.clientX - r.left + 12, y: e.clientY - r.top - 8, html: v == null ? `<b>${days[i].d}</b><br>No answered chats` : `<b>${days[i].d}</b> · ${v} s<br>${v <= RT ? RT - v + ' s under' : v - RT + ' s over'} the target` });
      }} onMouseLeave={() => { setH(null); onTip(null); }}>
      {ticks.map((t) => <g key={t}><line className="gl" x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} /><text className="tx" x={PL - 8} y={y(t) + 4} textAnchor="end">{t}s</text></g>)}
      {days.map((d, i) => <text key={i} className="tx" x={x(i)} y={H - 10} textAnchor="middle">{d.d}</text>)}
      <line className="ref" x1={PL} x2={W - PR + 8} y1={y(RT)} y2={y(RT)} /><text className="tx" x={W - PR + 12} y={y(RT) + 4}>Target {RT}s</text>
      {pts.length > 1 && <path className="ln" pathLength={1} d={pts.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ')} />}
      {last && <><circle className="dotm" cx={x(last[0])} cy={y(last[1])} r={5} /><text className="tx v" x={x(last[0]) + 12} y={y(last[1]) + 4}>{last[1]}s</text></>}
      <line className="xh" x1={h == null ? 0 : x(h)} x2={h == null ? 0 : x(h)} y1={PT} y2={PT + PH} opacity={h == null ? 0 : 1} />
      {h != null && days[h].replySec != null && <circle className="dotm" cx={x(h)} cy={y(days[h].replySec as number)} r={5} />}
    </svg>
  );
}

function Chart({ title, sub, kind, days }: { title: string; sub: string; kind: 'bar' | 'line'; days: Day[] }) {
  const [tbl, setTbl] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; html: string } | null>(null);
  return (
    <div className="dcard ch">
      <div className="chh"><h3>{title}</h3><button className="btn" onClick={() => setTbl(!tbl)}>{tbl ? 'Chart' : 'Table'}</button></div>
      <div className="small muted">{sub}</div>
      {!tbl ? (
        <div className="chwrap" data-kind={kind}>{kind === 'bar' ? <Bar days={days} onTip={setTip} /> : <Line days={days} onTip={setTip} />}
          {tip && <div className="tip" style={{ left: tip.x, top: tip.y }} dangerouslySetInnerHTML={{ __html: tip.html }} />}</div>
      ) : (
        <div className="tblwrap"><table className="tbl"><tbody>
          {kind === 'bar' ? <><tr><th>Day</th><th>Minutes</th><th>Daily target</th></tr>{days.map((d) => <tr key={d.d}><td>{d.d}</td><td>{d.min}</td><td>{DAYT}</td></tr>)}</>
            : <><tr><th>Day</th><th>Average response</th><th>Target</th></tr>{days.map((d) => <tr key={d.d}><td>{d.d}</td><td>{d.replySec == null ? 'no data' : d.replySec + ' s'}</td><td>{RT} s</td></tr>)}</>}
        </tbody></table></div>
      )}
    </div>
  );
}

const mss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function Dashboard({ st, actions, stats, name, live, open, toChats }: { st: State; actions: Actions; stats: Stats | null; name: string; live: Sess[]; open: (id: string) => void; toChats: () => void }) {
  const now = useNow(1000) + st.clockOffsetMs;
  const hr = new Date().getHours();
  const greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const on = st.presence === 'ONLINE' || st.presence === 'BUSY';
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.classList.add('anim'); }, []);
  const days = stats?.days ?? [];
  const rs = days.map((d) => d.replySec).filter((v): v is number => v != null);
  const avg = rs.length ? Math.round(rs.reduce((a, b) => a + b, 0) / rs.length) : null;
  const wm = stats?.weekMinutes ?? 0, pct = Math.min(100, Math.round((wm / WEEKT) * 100));
  const label = { OFFLINE: 'You are offline', ONLINE: 'You are online', BUSY: 'You are busy', PAUSED: 'You are paused' }[st.presence];
  const today = stats?.today;
  const [ai, setAi] = useState<{ available: boolean; model: string } | null>(null);
  useEffect(() => { void actions.backend.aiStatus().then(setAi).catch(() => setAi({ available: false, model: '' })); }, [actions]);
  const dot = st.presence === 'BUSY' ? 'busy' : st.presence === 'PAUSED' ? 'paused' : st.presence === 'ONLINE' ? 'online' : 'offline';
  return (
    <div className="page"><div className="in dash anim" ref={ref}>
      <div className="hello"><h1>{greet}, {name}</h1><p>{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
      <div className={`band ${dot}`}><i className={`dotp ${dot}`} /><div style={{ flex: 1 }}><h2>{label}</h2>
        <p>{on ? 'New paid sessions arrive as full-screen alerts. Stay on any screen.' : 'Go online to start receiving requests.'}</p>
        <p className={`small aistat ${ai?.available ? 'live' : 'script'}`}>{ai == null ? <Sk w="70%" h={12} /> : ai.available ? `AI live with Claude${ai.model ? ' · ' + ai.model : ''} · ${aiCountToday(0)} answers today` : 'AI: scripted fallback, Claude is not available right now'}</p></div>
        <button className={`btn ${on ? 'off' : 'accent'}`} onClick={() => void actions.setPresence(on ? 'OFFLINE' : 'ONLINE')}><Roll>{on ? 'Go offline' : 'Go online'}</Roll></button></div>
      {live.length > 0 && <><div className="sec"><h2>Waiting for you</h2><button onClick={toChats}>All chats</button></div>
        <div className="wcards">{live.map((s) => {
          const l = [...s.messages].reverse().find((m) => m.dir !== 'sys');
          const w = l?.dir === 'in' ? now - Date.parse(l.ts) : -1;
          return <button key={s.id} className="wc" onClick={() => open(s.id)}><Av name={s.clientName} size={50} mk={s.market} /><span><b>{s.clientName}</b><span className="sn">{l?.text ?? ''}</span></span>{w >= 0 ? <span className="pill wait">{mmss(w)}</span> : <span className="pill">Replied</span>}</button>;
        })}</div></>}
      <div className="sec"><h2>Today</h2></div>
      {stats === null ? <DashSkeleton /> : <>
      <div className="kpis">
        <div className="dcard kpi"><h3>Average response speed</h3><div className="v">{avg == null ? '–' : mss(avg)}</div>
          {avg != null && (avg <= RT ? <div className="st good">{OKI}{RT - avg} seconds under target</div> : <div className="st warn">{WARNI}{avg - RT} seconds over target</div>)}
          <div className="small muted">Last 7 days · target under 1:00</div></div>
        <div className="dcard kpi"><h3>Conversion rate</h3><div className="v"><span>{stats?.conversionPct ?? '–'}</span><small>{stats?.conversionPct != null ? '%' : ''}</small></div>
          {stats?.conversionPct != null && (stats.conversionPct >= CONVT ? <div className="st good">{OKI}{stats.conversionPct - CONVT} points above target</div> : <div className="st warn">{WARNI}{CONVT - stats.conversionPct} points below target</div>)}
          <div className="small muted">Chats that led to a repeat or longer session, last 30 days · target {CONVT}%</div></div>
        <div className="dcard kpi"><h3>Minutes worked, last 7 days</h3><div className="v"><span>{wm.toLocaleString()}</span><small> min</small></div>
          {wm >= WEEKT ? <div className="st good">{OKI}Target reached</div> : <div className="st warn">{WARNI}{(WEEKT - wm).toLocaleString()} min short of {WEEKT.toLocaleString()}</div>}
          <div className="small muted">{stats?.weekSessions ?? 0} sessions · {pct}% of target</div></div>
        <div className="dcard kpi"><h3>This week’s target</h3><div className="v"><span>{wm.toLocaleString()}</span><small> / {WEEKT.toLocaleString()} min</small></div>
          <div className="prog"><i style={{ width: `${pct}%` }} /></div><div className="small muted">{Math.max(0, WEEKT - wm).toLocaleString()} min to go</div></div>
      </div>
      <div className="charts">
        <Chart kind="bar" title="Minutes worked by day" sub={`Last 7 days · dashed line is the daily target of ${DAYT} min`} days={days} />
        <Chart kind="line" title="Average response speed by day" sub={`Last 7 days · lower is better · dashed line is the ${RT} s target`} days={days} />
      </div>
      <div className="today">
        <div className="dcard"><h3>Requests today</h3><div className="v">{stats?.requestsToday ?? 0}</div></div>
        <div className="dcard"><h3>Accepted today</h3><div className="v">{stats?.acceptedToday ?? 0}</div></div>
        <div className="dcard"><h3>Average first reply today</h3><div className="v">{today && today.avgReplySec !== '' ? mmss(today.avgReplySec * 1000) : 'none yet'}</div></div>
      </div>
      </>}
      <p className="small muted" style={{ margin: '14px 0 0' }}>Figures are computed from your finished sessions on the platform.</p>
    </div></div>
  );
}
