import { BUILD, checkUpdate } from '../core/update';
import { eachChart } from '../core/charts';
import { useEffect, useRef, useState } from 'react';
import { app, bump, persistUi, toast, useApp } from '../core/app';
import { A, opTxt, saveAlerts } from '../core/alerts';
import { RATIO } from '../core/feed';
import { cname, exps, greeks, levelFor, quote, refreshChain } from '../core/options';
import { bidOf, cancelOrder, cmp, live, plAt, Position, syncJournal, T, toBE, totals, Trade, UNM } from '../core/trading';
import { f2, money, save } from '../core/util';
import { TD } from '../chart/drawings';
import { Ic } from './Icons';
import { ActiveTrader, PosList, setAt } from './ActiveTrader';
import { ScriptEditor } from './ScriptEditor';
import { ColorBtn } from './ColorPicker';
import { SLOTS, saveTheme, TH, THEME_DEF, THEME_PRESETS } from '../core/theme';
import { CS_PRESETS, saveCS } from '../core/app';

export const openTicket = (k: number, cp: 'C' | 'P', ex: number, side: 'b' | 's', lim: string, qty = 1) => { setAt({ k, cp, ex }); app.ui.ticket = { k, cp, ex, side, lim, qty }; bump(); };
export function switchSym(sym: string) { app.feed.ensure(sym); app.engine?.setSymbol(sym); if (innerWidth < 900) app.ui.view = 'chart'; bump(); }

// ---------------- right side ----------------
function Watchlist() {
  return <div className="pv"><div className="ph">Watchlist<button className="ib sm" aria-label="Add symbol" onClick={() => { app.ui.modal = { type: 'symbol', mode: 'add' }; bump(); }}><Ic n="plus" s={20} /></button></div>
    <div className="wh"><span>Symbol</span><span>Last</span><span>Chg</span><span>Chg%</span><span /></div>
    <div className="pb">{app.watch.length ? app.watch.map((sym) => {
      const s = app.feed.S[sym] || app.feed.ensure(sym), c = s.px - s.prev, k = c >= 0 ? 'up' : 'dn';
      return <div key={sym} className={'wr' + (sym === app.cur ? ' cur' : '')} onClick={() => switchSym(sym)}>
        <span><b>{sym}</b></span><span className="num">{f2(s.px)}</span><span className={'num ' + k}>{f2(c)}</span><span className={'num ' + k}>{s.prev ? f2((c / s.prev) * 100) : '0.00'}%</span>
        <button className="rm ib sm" aria-label={`Remove ${sym}`} onClick={(e) => { e.stopPropagation(); app.watch = app.watch.filter((x) => x !== sym); save('watch', app.watch); bump(); }}><Ic n="x" s={16} /></button>
      </div>;
    }) : <p className="empty">Tap + to add symbols.</p>}</div><PosList /></div>;
}
// Appearance: light / dark / follow Windows, presets, and your own colour for every part of the platform.
function Appearance() {
  const upd = (fn: () => void) => { fn(); saveTheme(); eachChart((x: any) => x.applySettings()); bump(); };
  const chartFollows = () => { Object.assign(app.CS, { bg: '', bg2: '', gridC: '', textC: '' }); saveCS(); eachChart((x: any) => x.applySettings()); bump(); };
  return <div className="pv"><div className="ph">Appearance</div>
    <div className="pb look">
      <div className="lk-h">Theme</div>
      <div className="seg wide" role="group" aria-label="Theme">{(['light', 'dark', 'system'] as const).map((m) => <button key={m} aria-pressed={TH.mode === m} onClick={() => upd(() => { TH.mode = m; })}>{m === 'system' ? 'Auto' : m[0].toUpperCase() + m.slice(1)}</button>)}</div>
      <div className="lk-h">Presets</div>
      <div className="lk-pre">{Object.entries(THEME_PRESETS).map(([n, p]) => <button key={n} onClick={() => upd(() => { Object.assign(TH, THEME_DEF, p); })}><i style={{ background: p.bg || (p.mode === 'dark' ? '#131722' : '#ffffff') }}><b style={{ background: p.acc || '#2962ff' }} /></i>{n}</button>)}</div>
      <div className="lk-h">Platform colours</div>
      {SLOTS.map(([k, l]) => <div className="lk-row" key={k}><span>{l}</span><span className="pair"><ColorBtn label={l} value={(TH[k] as string) || ''} fallback={getComputedStyle(document.documentElement).getPropertyValue(SLOTS.find((x) => x[0] === k)![2]).trim() || '#787b86'} onChange={(c) => upd(() => { (TH as any)[k] = c; })} />{TH[k] && <button className="x" onClick={() => upd(() => { (TH as any)[k] = ''; })}>Reset</button>}</span></div>)}
      <div className="lk-h">Chart</div>
      <div className="lk-row"><span>Chart background</span><span className="pair"><ColorBtn label="Chart background" value={app.CS.bg || ''} fallback={getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#ffffff'} onChange={(c) => { app.CS.bg = c; saveCS(); eachChart((x: any) => x.applySettings()); bump(); }} />{app.CS.bg && <button className="x" onClick={() => { app.CS.bg = ''; saveCS(); eachChart((x: any) => x.applySettings()); bump(); }}>Theme</button>}</span></div>
      <div className="lk-row"><span>Candle colours</span><select aria-label="Candle colours" defaultValue="" onChange={(e) => { const p = CS_PRESETS[e.target.value]; if (p) { Object.assign(app.CS, p); saveCS(); eachChart((x: any) => x.applySettings()); bump(); } e.target.value = ''; }}><option value="" disabled>Choose…</option>{Object.keys(CS_PRESETS).map((k) => <option key={k}>{k}</option>)}</select></div>
      <button className="btn" onClick={chartFollows}>Make the chart follow the theme</button>
      <button className="btn" onClick={() => upd(() => { Object.assign(TH, THEME_DEF); })}>Reset all platform colours</button>
      <p className="rks">More chart options (grid, crosshair, scales) are in Chart settings.</p>
      <div className="lk-h">App</div>
      <button className="btn" onClick={() => checkUpdate(true)}>Check for updates{BUILD ? ` (you have build ${BUILD})` : ''}</button>
    </div></div>;
}
function Alerts() {
  return <div className="pv"><div className="ph">Alerts<button className="ib sm" aria-label="Create alert" onClick={() => { app.ui.modal = { type: 'alert', price: app.feed.S[app.cur]?.px || 0 }; bump(); }}><Ic n="plus" s={20} /></button></div>
    <div className="pb">{A.list.length ? A.list.map((a) => <div key={a.id} className={'al' + (a.on ? '' : ' off')}>
      <span><b>{a.sym}</b> {opTxt[a.op]} <span className="num">{f2(a.price)}</span><small>{a.on ? (a.mode === 'once' ? 'Only once' : 'Once per minute') : 'Triggered · stopped'}{a.msg ? ' · ' + a.msg : ''}</small></span>
      <span className="acts0">{!a.on && <button className="x" onClick={() => { a.on = true; saveAlerts(); app.engine?.refreshAlertLines(); bump(); }}>Restart</button>}
        <button className="x" onClick={() => { A.list = A.list.filter((x) => x !== a); saveAlerts(); app.engine?.refreshAlertLines(); bump(); }}>Remove</button></span>
    </div>) : <p className="empty">No alerts. Tap + or select a horizontal line on the chart.</p>}</div></div>;
}
function ObjectTree() {
  const e = app.engine; if (!e) return null;
  const upd = (fn: () => void) => { e.pushUndo(); fn(); e.persist(); e.renderAvwaps(); };
  return <div className="pv"><div className="ph">Object tree<span className="rks">This symbol</span></div>
    <div className="pb">{e.draws.length ? e.draws.slice().reverse().map((d) => <div key={d.id} className={'wr tr' + (d === e.sel ? ' cur' : '')} onClick={() => { if (!d.hide) { e.setSel(d); if (innerWidth < 900) { app.ui.view = 'chart'; bump(); } } }}>
      <span className="trn"><i className="dot" style={{ background: d.color }} />{TD[d.type]?.[0] || d.type}{d.text ? ' · ' + d.text : ''}</span>
      <button className="ib sm" aria-label={d.hide ? 'Show' : 'Hide'} aria-pressed={!!d.hide} onClick={(ev) => { ev.stopPropagation(); upd(() => { d.hide = !d.hide; if (d === e.sel) e.setSel(null); }); }}><Ic n="eye" s={16} /></button>
      <button className="ib sm" aria-label={d.lock ? 'Unlock' : 'Lock'} aria-pressed={!!d.lock} onClick={(ev) => { ev.stopPropagation(); upd(() => { d.lock = !d.lock; }); }}><Ic n="lock" s={16} /></button>
      <button className="ib sm" aria-label="Delete" onClick={(ev) => { ev.stopPropagation(); upd(() => { e.draws = e.draws.filter((x: any) => x !== d); if (d === e.sel) e.setSel(null); }); }}><Ic n="trash" s={16} /></button>
    </div>) : <p className="empty">No drawings on this symbol yet. Pick a tool on the left.</p>}</div></div>;
}
const VIEWS: [string, string, string][] = [['wl', 'Watchlist', 'list'], ['at', 'Active Trader', 'ladder'], ['look', 'Appearance', 'palette'], ['alerts', 'Alerts', 'alarm'], ['tree', 'Object tree', 'tree']];
export function RightPanel() {
  useApp(); const p = app.ui.panel;
  return <aside className="panel">{p === 'wl' ? <Watchlist /> : p === 'at' ? <ActiveTrader /> : p === 'look' ? <Appearance /> : p === 'alerts' ? <Alerts /> : <ObjectTree />}</aside>;
}
export function RightStrip() {
  useApp(); const ui = app.ui;
  return <nav className="rs" aria-label="Panels">{VIEWS.map(([k, l, i]) => <button key={k} className="ib" title={l} aria-label={l} aria-pressed={ui.panelOpen && ui.panel === k}
    onClick={() => { if (ui.panel === k && ui.panelOpen) ui.panelOpen = false; else { ui.panel = k as any; ui.panelOpen = true; } persistUi(); bump(); }}><Ic n={i} /></button>)}</nav>;
}

// ---------------- bottom panel ----------------
const BTABS: [string, string][] = [['pos', 'Positions'], ['orders', 'Orders'], ['chain', 'SPY options'], ['graph', 'Risk graph'], ['jr', 'Journal'], ['log', 'Alert log'], ['ed', 'Script editor']];
function riskTxt(p: Position) {
  const r = p.r; if (!r) return <>No stop or target</>; const nm = UNM[r.m];
  return <>{r.sl != null && <span className="sl">{r.tr > 0 ? 'Trail' : 'SL'} {nm} {cmp(p, 'sl')} {f2(r.sl)} → <b>{money(plAt(p, r.sl))}</b></span>}
    {r.sl != null && r.tp != null && ' · '}{r.tp != null && <span className="tp">TP {nm} {cmp(p, 'tp')} {f2(r.tp)} → <b>{money(plAt(p, r.tp))}</b></span>}
    {r.tr > 0 && ` · trail ${r.tr}${r.m === 'prem' ? '%' : ' pts'}`}</>;
}
function Positions() {
  const t = totals(), day = T.realized + t.open, RC = T.RC;
  return <div className="bv"><div className="ph">Positions<span className="acts0"><span className="pill">{live() ? 'Live account' : 'Practice'}</span><button className="x" onClick={() => { app.ui.modal = { type: 'risk' }; bump(); }}>Risk settings</button></span></div>
    <div className="pb">
      {T.acct && <div className="acct num">{[['Account value', T.acct.liq], ['Cash', T.acct.cash], ['Available to trade', T.acct.available], ['Buying power', T.acct.buyingPower]].filter(([, v]) => v != null).map(([l, v]) => <span key={l as string}><small>{l}</small><b>{money(v as number)}</b></span>)}</div>}
      {app.feed.kind === 'schwab' && !live() && <p className="rks bar1">Practice mode: these positions are simulated. Turn on "Send real orders to Schwab" in Settings to trade and see your real positions.</p>}
      <div className="tot"><span>Open <span className={'num ' + (t.open >= 0 ? 'up' : 'dn')}>{money(t.open)}</span></span><span>Realized <span className={'num ' + (T.realized >= 0 ? 'up' : 'dn')}>{money(T.realized)}</span></span></div>
      {T.pos.length > 0 && <p className="rks bar1">Net Δ <b className="num">{money(t.nd)}</b> per SPX point · Θ <b className="num">{money(t.nt)}</b>/day · risk at stops <b className="num dn">{money(t.risk)}</b></p>}
      {(RC.lim > 0 || RC.mt > 0) && <p className="rks bar1">{[RC.lim > 0 && `Loss limit ${money(Math.max(0, RC.lim + Math.min(0, day)))} left of ${money(RC.lim)}`, RC.mt > 0 && `${Math.max(0, RC.mt - T.trades)} of ${RC.mt} trades left`].filter(Boolean).join(' · ')}</p>}
      {T.locked && <p className="empty dn">Daily loss limit reached. New orders are blocked.</p>}
      {T.pos.length ? T.pos.map((p) => {
        const b = bidOf(p), pl = (b - p.px) * 100 * p.q, g = greeks(p.k, p.cp === 'C', p.ex);
        return <div key={p.id} className="pr">
          <div className="l1"><span><b>{cname(p)}</b> ×{p.q}{p.tag && <span className="tg">{p.tag}</span>}<small className="num">avg {f2(p.px)} · bid {f2(b)}</small></span><span className={'num ' + (pl >= 0 ? 'up' : 'dn')}>{money(pl)}</span></div>
          <div className="rkline num">{riskTxt(p)}</div>
          <div className="rkline num">Δ {g.d.toFixed(2)} ({money((g.d * 100 * p.q) / RATIO)}/SPX pt) · Γ {g.g.toFixed(3)} · Θ {money(g.th * 100 * p.q)}/day · Vega {money(g.vg * 100 * p.q)} · IV {(g.iv * 100).toFixed(1)}%</div>
          <div className="acts"><button className="x" onClick={() => toBE(p)}>Break-even</button><button className="x" onClick={() => { app.ui.modal = { type: 'position', id: p.id }; bump(); }}>Stop / target</button><button className="x" onClick={() => openTicket(p.k, p.cp, p.ex, 's', f2(b), p.q)}>Close</button></div>
        </div>;
      }) : <p className="empty">No open positions. Use Call / Put on the chart, or open SPY options and tap a bid or ask.</p>}
    </div></div>;
}
function Chain() {
  const ex = app.ui.ex, Sp = app.feed.S.SPY?.px || 0, atm = Math.round(Sp); refreshChain(ex);
  const rows = []; for (let K = atm + 8; K >= atm - 8; K--) rows.push(K);
  const cell = (K: number, c: boolean, side: 'b' | 's', itm: boolean) => { const q = quote(K, c, ex), v = side === 'b' ? q.ask : q.bid; return <td className={itm ? 'itm' : ''}><button className="q num" onClick={() => openTicket(K, c ? 'C' : 'P', ex, side, f2(v))}>{f2(v)}</button></td>; };
  return <div className="bv chain"><div className="ph">SPY options<span className="num rks">SPY {f2(Sp)}</span></div>
    <div className="chips">{exps.map((e, i) => <button key={e.iso} className="chip num" aria-pressed={i === ex} onClick={() => { app.ui.ex = i; bump(); }}>{e.lbl}</button>)}</div>
    <div className="pb"><table><thead><tr><th>Call bid</th><th>Ask</th><th className="k">Strike</th><th>Put bid</th><th>Ask</th></tr></thead>
      <tbody>{rows.map((K) => <tr key={K}>{cell(K, true, 's', K < Sp)}{cell(K, true, 'b', K < Sp)}<td className={'k num' + (K === atm ? ' atm' : '')}>{K}</td>{cell(K, false, 's', K > Sp)}{cell(K, false, 'b', K > Sp)}</tr>)}</tbody></table></div></div>;
}
function RiskGraph() {
  const ref = useRef<SVGSVGElement>(null), [hx, setHx] = useState<number | null>(null), [size, setSize] = useState({ W: 0, H: 0 });
  useEffect(() => { const el = ref.current!; const ro = new ResizeObserver(() => setSize({ W: el.clientWidth, H: el.clientHeight })); ro.observe(el); return () => ro.disconnect(); }, []);
  const { W, H } = size, x0 = app.feed.S.SPX?.px || 0;
  let info = 'Open a position to see its P/L across SPX prices.', body = null;
  if (T.pos.length && W && H) {
    const marks: { x: number; k: string }[] = [];
    for (const p of T.pos) if (p.r) for (const k of ['sl', 'tp'] as const) { const v = p.r[k]; if (v == null) continue; const s = p.r.m === 'prem' ? levelFor(p.k, p.cp === 'C', p.ex, v) : p.r.m === 'und' ? v / RATIO : v; if (s) marks.push({ x: s * RATIO, k }); }
    let lo = x0 * 0.988, hi = x0 * 1.012; for (const m of marks) { lo = Math.min(lo, m.x - 5); hi = Math.max(hi, m.x + 5); }
    const N = 90, xs = [...Array(N + 1)].map((_, i) => lo + ((hi - lo) * i) / N);
    const now = (x: number) => T.pos.reduce((a, p) => a + (quote(p.k, p.cp === 'C', p.ex, x / RATIO).mid - p.px) * 100 * p.q, 0);
    const exp = (x: number) => T.pos.reduce((a, p) => a + (Math.max(0, p.cp === 'C' ? x / RATIO - p.k : p.k - x / RATIO) - p.px) * 100 * p.q, 0);
    const yn = xs.map(now), ye = xs.map(exp); let ymin = Math.min(0, ...yn, ...ye), ymax = Math.max(0, ...yn, ...ye); const pad = (ymax - ymin) * 0.08 || 10; ymin -= pad; ymax += pad;
    const L = 8, R = W - 64, Tp = 10, B = H - 22, sx = (x: number) => L + ((x - lo) / (hi - lo)) * (R - L), sy = (y: number) => Tp + ((ymax - y) / (ymax - ymin)) * (B - Tp);
    const path = (a: number[]) => a.map((y, i) => (i ? 'L' : 'M') + sx(xs[i]).toFixed(1) + ',' + sy(y).toFixed(1)).join('');
    const h = hx ?? x0; info = `SPX ${f2(h)}: now ${money(now(h))} · at expiry ${money(exp(h))}`;
    body = <>
      <line x1={L} x2={R} y1={sy(0)} y2={sy(0)} stroke="var(--mute)" />
      {[0, 1, 2, 3, 4].map((i) => { const y = ymin + ((ymax - ymin) * i) / 4; return <text key={'y' + i} x={R + 6} y={sy(y) + 4} fontSize="11" fill="var(--mute)">{money(y).replace('.00', '')}</text>; })}
      {[0, 1, 2, 3, 4].map((i) => { const x = lo + ((hi - lo) * i) / 4; return <text key={'x' + i} x={sx(x)} y={H - 6} fontSize="11" fill="var(--mute)" textAnchor={i ? (i === 4 ? 'end' : 'middle') : 'start'}>{x.toFixed(0)}</text>; })}
      <path d={path(ye)} fill="none" stroke="var(--mute)" strokeWidth="1.5" strokeDasharray="5 4" /><path d={path(yn)} fill="none" stroke="#2962ff" strokeWidth="2" />
      {marks.map((m, i) => <g key={i}><line x1={sx(m.x)} x2={sx(m.x)} y1={Tp} y2={B} stroke={m.k === 'sl' ? 'var(--dn)' : 'var(--up)'} strokeDasharray="4 4" /><text x={sx(m.x) + 3} y={Tp + 10} fontSize="11" fill={m.k === 'sl' ? 'var(--dn)' : 'var(--up)'}>{m.k === 'sl' ? 'Stop' : 'Target'}</text></g>)}
      <line x1={sx(x0)} x2={sx(x0)} y1={Tp} y2={B} stroke="#ff9800" /><circle cx={sx(x0)} cy={sy(now(x0))} r="4" fill="#ff9800" />
      {hx != null && <line x1={sx(hx)} x2={sx(hx)} y1={Tp} y2={B} stroke="var(--ink)" strokeWidth=".7" />}
    </>;
    (ref.current as any)._map = { lo, hi, L, R };
  }
  return <div className="bv"><div className="ph" style={{ fontWeight: 400 }}><b>Risk graph</b><span className="num rks">{info}</span></div>
    <div className="rgw"><svg ref={ref} className="rgs" onPointerMove={(e) => { const m = (ref.current as any)._map; if (!m) return; const r = ref.current!.getBoundingClientRect(), x = e.clientX - r.left; setHx(m.lo + ((Math.max(m.L, Math.min(m.R, x)) - m.L) / (m.R - m.L)) * (m.hi - m.lo)); }} onPointerLeave={() => setHx(null)}>{body}</svg></div>
    <p className="rks bar0">Blue: P/L now. Dashed: at expiry. Orange: SPX now. Red and green: your stops and targets.</p></div>;
}
const dur = (ms: number) => { const s = Math.round(ms / 1000); return s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm ' + (s % 60) + 's' : Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm'; };
function Journal() {
  const [jf, setJf] = useState<'today' | 'all'>('today'), today = new Date().toDateString();
  const list = jf === 'today' ? T.journal.filter((t) => new Date(t.tout).toDateString() === today) : T.journal;
  const copy = () => {
    const rows = [['closed', 'contract', 'qty', 'entry', 'exit', 'pnl', 'exit_reason', 'setup', 'held_seconds'], ...T.journal.map((t) => [new Date(t.tout).toISOString(), t.name, t.q, f2(t.entry), f2(t.exit), f2(t.pl), t.why, t.tag, Math.round((t.tout - t.tin) / 1000)])];
    navigator.clipboard.writeText(rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')).then(() => toast('Journal copied as CSV. Paste it into a spreadsheet.'), () => toast('Copy was blocked.'));
  };
  const W = list.filter((t) => t.pl > 0), Ls = list.filter((t) => t.pl <= 0), sw = W.reduce((a, t) => a + t.pl, 0), sl = Ls.reduce((a, t) => a + t.pl, 0), net = sw + sl;
  const by: Record<string, Trade[]> = {}; for (const t of list) (by[t.tag || 'No tag'] = by[t.tag || 'No tag'] || []).push(t);
  const card = (l: string, v: string, c = '') => <div><small>{l}</small><b className={'num ' + c}>{v}</b></div>;
  return <div className="bv"><div className="pb">
    <div className="chips"><button className="chip" aria-pressed={jf === 'today'} onClick={() => setJf('today')}>Today</button><button className="chip" aria-pressed={jf === 'all'} onClick={() => setJf('all')}>All time</button><span className="sp" />{app.feed.kind === 'schwab' && <button className="chip" onClick={() => { syncJournal(true); toast('Syncing trades from Schwab…'); }}>Sync from Schwab</button>}<button className="chip" onClick={copy}>Copy CSV</button></div>
    {!list.length ? <p className="empty">No closed trades yet. Every close is logged here with a chart snapshot. With Schwab connected, trades from thinkorswim and the Schwab app are imported too.</p> : <>
      <div className="stats">{card('Trades', String(list.length))}{card('Win rate', Math.round((W.length / list.length) * 100) + '%')}{card('Net P/L', money(net), net >= 0 ? 'up' : 'dn')}{card('Profit factor', sl ? (sw / -sl).toFixed(2) : '—')}
        {card('Avg win', W.length ? money(sw / W.length) : '—', 'up')}{card('Avg loss', Ls.length ? money(sl / Ls.length) : '—', 'dn')}{card('Best', money(Math.max(...list.map((t) => t.pl))), 'up')}{card('Worst', money(Math.min(...list.map((t) => t.pl))), 'dn')}</div>
      <table className="jt"><thead><tr><th>Setup</th><th>Trades</th><th>Win %</th><th>Net</th></tr></thead><tbody>{Object.entries(by).map(([k, a]) => [k, a, a.reduce((s, t) => s + t.pl, 0)] as [string, Trade[], number]).sort((a, b) => b[2] - a[2]).map(([k, a, n]) =>
        <tr key={k}><td>{k}</td><td className="num">{a.length}</td><td className="num">{Math.round((a.filter((t) => t.pl > 0).length / a.length) * 100)}%</td><td className={'num ' + (n >= 0 ? 'up' : 'dn')}>{money(n)}</td></tr>)}</tbody></table>
      {list.slice(0, 100).map((t) => <div key={t.id} className="jr">{t.img ? <img className="thumb" src={t.img} alt="Chart at close" onClick={() => { app.ui.modal = { type: 'image', id: t.id }; bump(); }} /> : <span className="thumb" />}
        <div className="b"><div className="l1"><span>{t.name} ×{t.q}{t.tag && <span className="tg">{t.tag}</span>}</span><span className={'num ' + (t.pl >= 0 ? 'up' : 'dn')}>{money(t.pl)}</span></div>
          <small className="num">{f2(t.entry)} → {f2(t.exit)} · {t.why} · {new Date(t.tin).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} for {dur(t.tout - t.tin)}{jf === 'all' ? ' · ' + new Date(t.tout).toLocaleDateString() : ''}</small></div></div>)}
    </>}</div></div>;
}
function Orders() {
  if (app.feed.kind !== 'schwab') return <div className="bv"><p className="empty">Orders from your Schwab account show here once the data source is Schwab (Settings → Data and trading).</p></div>;
  const cls = (s: string) => (s === 'FILLED' ? 'up' : s === 'REJECTED' || s === 'CANCELED' || s === 'EXPIRED' ? 'dn' : '');
  return <div className="bv"><div className="pb">{T.orders.length ? T.orders.map((o) => <div key={o.id} className="pr">
    <div className="l1"><span><b>{(o.instruction || '').replace(/_/g, ' ').toLowerCase()} {o.qty}</b> {o.symbol}<small className="num">{o.type?.toLowerCase()} {o.price ? '@ ' + f2(o.price) : ''} · {o.time ? new Date(o.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}{o.filled ? ` · filled ${o.filled}` : ''}</small></span>
      <span className={'num ' + cls(o.status)}>{(o.status || '').replace(/_/g, ' ').toLowerCase()}</span></div>
    {o.reason && <div className="rkline dn">{o.reason}</div>}
    {o.cancelable && <div className="acts"><button className="x" onClick={() => cancelOrder(o.id)}>Cancel order</button></div>}
  </div>) : <p className="empty">No orders today.</p>}</div></div>;
}
function AlertLog() { return <div className="bv"><div className="pb">{A.log.length ? A.log.slice(0, 50).map((l, i) => <div key={i} className="al"><span>{l.text}<small className="num">{l.time}</small></span></div>) : <p className="empty">Triggered alerts show here.</p>}</div></div>; }

export function BottomPanel() {
  useApp(); const ui = app.ui, t = ui.bpTab, sz = innerWidth < 900 ? 'normal' : ui.bpSize;
  const setSz = (z: typeof ui.bpSize) => { ui.bpSize = z; persistUi(); bump(); };
  // drag the top edge to resize, like TradingView's bottom panel
  const startDrag = (e: React.PointerEvent) => {
    if (innerWidth < 900) return; e.preventDefault(); const el = e.currentTarget as HTMLElement, y0 = e.clientY, h0 = sz === 'min' ? 38 : ui.bpH; el.classList.add('on'); el.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => { const room = (el.closest('.center') as HTMLElement).clientHeight - 220 - (document.querySelector('.panes') as HTMLElement).offsetHeight, h = Math.max(38, Math.min(room, h0 - (ev.clientY - y0))); if (h < 80) { if (ui.bpSize !== 'min') { ui.bpSize = 'min'; bump(); } } else { ui.bpH = h; if (ui.bpSize !== 'normal') ui.bpSize = 'normal'; bump(); } };
    const up = () => { el.classList.remove('on'); el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); persistUi(); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
  };
  return <div className={'bp ' + sz} style={sz === 'normal' && innerWidth >= 900 ? { height: ui.bpH } : undefined}>
    <div className="bpdrag" role="separator" aria-orientation="horizontal" aria-label="Resize panel" onPointerDown={startDrag} />
    <div className="bptabs">{BTABS.map(([k, l]) => <button key={k} className="bpt" aria-selected={t === k} onClick={() => { if (t === k && sz !== 'min' && innerWidth >= 900) return setSz('min'); if (sz === 'min') setSz('normal'); ui.bpTab = k as any; persistUi(); bump(); }}>{l}</button>)}
      <span className="sp" /><button className="ib sm desk" aria-label={sz === 'min' ? 'Open panel' : 'Minimize panel'} onClick={() => setSz(sz === 'min' ? 'normal' : 'min')}><Ic n={sz === 'min' ? 'up' : 'down'} s={18} /></button>
      <button className="ib sm desk" aria-label={sz === 'max' ? 'Restore panel' : 'Maximize panel'} onClick={() => setSz(sz === 'max' ? 'normal' : 'max')}><Ic n={sz === 'max' ? 'restore' : 'max'} s={18} /></button></div>
    {sz !== 'min' && <div className="bpb">{t === 'pos' ? <Positions /> : t === 'orders' ? <Orders /> : t === 'chain' ? <Chain /> : t === 'graph' ? <RiskGraph /> : t === 'jr' ? <Journal /> : t === 'ed' ? <ScriptEditor /> : <AlertLog />}</div>}
  </div>;
}

export function MobileNav() {
  useApp(); const ui = app.ui;
  const items: [string, string, string][] = [['chart', 'Chart', 'chart'], ['wl', 'Watchlist', 'list'], ['at', 'Trade', 'ladder'], ['chain', 'Options', 'grid'], ['pos', 'Positions', 'brief']];
  return <nav className="bn" aria-label="Views">{items.map(([k, l, i]) => <button key={k} aria-selected={ui.view === k} onClick={() => {
    ui.view = k; if (k === 'wl' || k === 'alerts' || k === 'at') ui.panel = k as any; if (k === 'chain' || k === 'pos') ui.bpTab = k as any; bump();
  }}><Ic n={i} s={22} /><span>{l}</span></button>)}</nav>;
}
