import { useEffect, useRef, useState } from 'react';
import { app, bump, toast, useApp } from '../core/app';
import { parseTf, tz } from '../core/bars';
import { expShort, exps, quote } from '../core/options';
import { atBuy, flatten, scalp, scalpStrike, sellLast, T, undPx } from '../core/trading';
import { f2, save } from '../core/util';
import { ChartEngine } from '../chart/engine';
import { ColorBtn } from './ColorPicker';
import { EXT, FILL, PRICEL, TXT } from '../chart/drawings';
import { Ic } from './Icons';
import { FavBar } from './LeftToolbar';
import { activate, CH, cxFor, register, unregister, withCx } from '../core/charts';
import { closeMenu, openMenuAt } from './Menu';
import { IND } from '../core/indicators';
import { S as SCR, docOf } from '../core/script';
import { setTf } from './TopBar';

export function ChartView({ idx = 0 }: { idx?: number }) {
  useApp(); const eng = useRef<any>(null);
  const wrap = useRef<HTMLDivElement>(null), chart = useRef<HTMLDivElement>(null), ov = useRef<HTMLCanvasElement>(null), panes = useRef<HTMLDivElement>(null), legend = useRef<HTMLDivElement>(null), col = useRef<HTMLDivElement>(null);
  const [tfq, setTfq] = useState<string | null>(null);
  useEffect(() => {
    const cx = cxFor(idx);
    const e = withCx(CH.cur ? cx : undefined, () => new ChartEngine({ chart: chart.current!, ov: ov.current!, wrap: wrap.current!, panes: panes.current!, legend: legend.current!, col: col.current! }));
    eng.current = e; register(idx, e, cx); if (idx === 0 || !app.engine) app.engine = e;
    e.onContext = chartMenu; withCx(cx, () => { e.makeMain(); e.reload(true); e.applyWm(); e.setScale(app.ui.sc.mode, app.ui.sc.auto); }); bump();
    const theme = () => e.applySettings(); const mq = matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener('change', theme);
    const mo = new MutationObserver(theme); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    e.openTfq = (k: string) => setTfq(k); if (idx === 0) (window as any).__openTfq = (k: string) => app.engine?.openTfq?.(k);
    return () => { mq.removeEventListener('change', theme); mo.disconnect(); e.destroy(); unregister(idx); if (app.engine === e) app.engine = CH.list.find(Boolean)?.e ?? null; bump(); };
  }, []);
  // legend buttons (indicator hide/settings/remove, compare remove) are plain HTML written by the engine
  const onLegend = (ev: React.MouseEvent) => {
    const b = (ev.target as HTMLElement).closest('.lb [data-a]') as HTMLElement | null; if (!b) return; const e = app.engine, a = b.dataset.a!, u = b.dataset.u!;
    if (a === 'cmpdel') return e.removeCmp(u);
    if (a[0] === 's' && a !== 'set') { const si = SCR.on.find((x) => x.u === u); if (!si) return; if (a === 'shide') e.toggleScript(si); if (a === 'sdel') e.removeScript(si); if (a === 'sset') { app.ui.modal = { type: 'script', u }; bump(); } return; }
    const inst = app.inds.find((x) => x.u === u); if (!inst) return;
    if (a === 'hide') e.toggleInd(inst); if (a === 'del') e.removeInd(inst); if (a === 'set') { app.ui.modal = { type: 'settings', inst }; bump(); }
  };
  const act = !!eng.current && eng.current === app.engine, multi = CH.list.filter(Boolean).length > 1;
  const e = act ? app.engine : null, sel = e?.sel, ui = app.ui, k = Math.round(undPx('spy'));
  return <section className={'chartcol' + (multi && act ? ' active' : '')} ref={col} onClick={onLegend} onPointerDownCapture={() => { if (eng.current && !act) activate(eng.current); }}>
    <div className="mainwrap" ref={wrap}>
      <div className="chart" ref={chart} />
      <canvas className="ov" ref={ov} />
      <div className="legend" ref={legend} />
      {act && <FavBar />}
      {idx === 0 && app.feed.kind === 'schwab' && T.stream?.auth && T.stream.auth !== 'ok' && <SchwabBanner />}
      {idx === 0 && app.feed.kind === 'schwab' && !(T.stream?.auth && T.stream.auth !== 'ok') && /offline|Connecting/i.test(app.feed.status) && <div className="banner">{/Connecting/i.test(app.feed.status) ? 'Connecting to ChartDesk-Helper…' : 'ChartDesk-Helper isn’t responding. Start ChartDesk-Helper.exe (or check its window for an error). The app reconnects on its own.'}</div>}
      {ui.hint && (e?.tool !== 'cursor' || ui.replay.pick) && <div className="hint">{ui.hint}</div>}
      {act && <div className="qbar">
        <select className="qsel" aria-label="Hotkey expiry" title="Expiry for Call / Put buttons and Shift+C / Shift+P" value={T.sx.ex} onChange={(ev) => { T.sx.ex = +ev.target.value; save('scalp', T.sx); bump(); }}>
          {exps.map((x, i) => <option key={x.iso} value={i}>{expShort(i)}</option>)}</select>
        <select className="qsel" aria-label="Strikes out of the money" title="How far out of the money" value={T.sx.otm} onChange={(ev) => { T.sx.otm = +ev.target.value; save('scalp', T.sx); bump(); }}>
          {[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n ? `${n} OTM` : 'ATM'}</option>)}</select>
        <button className="qb" aria-label="Fewer contracts" onClick={() => { T.qq = Math.max(1, T.qq - 1); save('qq', T.qq); bump(); }}>−</button>
        <span className="num qq" title="Contracts">{T.qq}</span>
        <button className="qb" aria-label="More contracts" onClick={() => { T.qq = Math.min(T.RC.max, T.qq + 1); save('qq', T.qq); bump(); }}>+</button>
        <button className="qbuy c" title={`Buy ${T.qq} SPY ${scalpStrike('C')}C ${expShort(T.sx.ex)} at the ask (Shift+C)`} onClick={() => scalp('C')}>{scalpStrike('C')}C <span className="num">{k ? f2(quote(scalpStrike('C'), true, T.sx.ex).ask) : ''}</span></button>
        <button className="qbuy p" title={`Buy ${T.qq} SPY ${scalpStrike('P')}P ${expShort(T.sx.ex)} at the ask (Shift+P)`} onClick={() => scalp('P')}>{scalpStrike('P')}P <span className="num">{k ? f2(quote(scalpStrike('P'), false, T.sx.ex).ask) : ''}</span></button>
        <button className="qb" title="Sell the latest position at the bid (Shift+S)" onClick={sellLast}>Sell</button>
        <button className="qb" title="Close all positions (Shift+X)" onClick={flatten}>Flat</button>
      </div>}
      {act && tfq !== null && <form className="tfq" onSubmit={(ev) => { ev.preventDefault(); const n = parseTf(tfq); setTfq(null); if (n) setTf(n); else toast('Type an interval like 7, 7m, 2h or 1d.'); }}>
        <span>Interval</span><input autoFocus value={tfq} maxLength={5} aria-label="Type an interval" onChange={(ev) => setTfq(ev.target.value)} onBlur={() => setTfq(null)} onKeyDown={(ev) => ev.key === 'Escape' && setTfq(null)} />
      </form>}
      {sel && e && <div className="float">
        <ColorBtn label="Line colour" value={sel.color} onChange={(c) => { e.color = c; e.editSel((d) => (d.color = c)); }} />
        {FILL.includes(sel.type) && <ColorBtn label="Background colour" value={sel.fillC || ''} fallback={sel.color} onChange={(c) => e.editSel((d) => { d.fillC = c; d.fill = true; })} />}
        {(TXT.includes(sel.type) || ['fib', 'fibext', 'gann', 'xabcd', 'abcd', 'measure', 'daterange'].includes(sel.type)) && <ColorBtn label="Text colour" value={sel.textC || ''} fallback={sel.color} onChange={(c) => e.editSel((d) => (d.textC = c))} />}
        <span className="fsep" />
        <select className="fsel" aria-label="Line width" value={sel.w || 1.5} onChange={(ev) => e.editSel((d) => (d.w = +ev.target.value))}>{[0.5, 1, 1.5, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}</select>
        <select className="fsel" aria-label="Line style" value={sel.dash || 0} onChange={(ev) => e.editSel((d) => (d.dash = +ev.target.value))}><option value={0}>Solid</option><option value={1}>Dashed</option><option value={2}>Dotted</option></select>
        {EXT.includes(sel.type) && <select className="fsel" aria-label="Extend" value={sel.ext || 'none'} onChange={(ev) => e.editSel((d) => (d.ext = ev.target.value))}><option value="none">No extend</option><option value="right">Extend right</option><option value="left">Extend left</option><option value="both">Extend both</option></select>}
        {FILL.includes(sel.type) && <button className="fb" aria-pressed={sel.fill !== false} onClick={() => e.editSel((d) => (d.fill = d.fill === false))}>Fill</button>}
        {TXT.includes(sel.type) && <button className="fb" onClick={() => { ui.modal = { type: 'text', id: sel.id }; bump(); }}>Edit text</button>}
        {PRICEL.includes(sel.type) && <button className="fb" onClick={() => { const p = sel.pts[0].p; ui.modal = { type: 'alert', price: p, op: p > (app.feed.S[app.cur]?.px || 0) ? 'above' : 'below', msg: 'Line at ' + f2(p) }; bump(); }}>Add alert</button>}
        <button className="ib sm" title="Settings" aria-label="Drawing settings" onClick={() => { ui.modal = { type: 'draw', id: sel.id }; bump(); }}><Ic n="gear" s={18} /></button>
        <button className="ib sm" title="Clone (or Ctrl+drag)" aria-label="Clone drawing" onClick={() => e.dupe(sel)}><Ic n="copy" s={18} /></button>
        <button className="ib sm" title="Lock" aria-label="Lock drawing" aria-pressed={!!sel.lock} onClick={() => e.editSel((d) => (d.lock = !d.lock))}><Ic n="lock" s={18} /></button>
        <button className="ib sm" title="Delete" aria-label="Delete drawing" onClick={() => e.delSel()}><Ic n="trash" s={20} /></button>
      </div>}
    </div>
    <div className="panes" ref={panes} />
    <BottomBar />
  </section>;
}

const RANGES: [string, number, number][] = [['1D', 1, 1], ['2D', 2, 3], ['5D', 5, 15], ['All', 0, 30]];
function BottomBar() {
  useApp(); const e = app.engine, sc = app.ui.sc, CS = app.CS;
  const z = CS.tzMode === 'et' ? 'America/New_York' : CS.tzMode === 'utc' ? 'UTC' : undefined;
  const lbl = CS.tzMode === 'et' ? 'New York' : CS.tzMode === 'utc' ? 'UTC' : 'UTC' + (tz >= 0 ? '+' : '') + tz / 3600;
  const setSc = (m: number, a: boolean) => { sc.mode = m; sc.auto = a; e?.setScale(m, a); bump(); };
  return <div className="bbar">
    {RANGES.map(([l, d, n]) => <button key={l} className="bt" onClick={() => { if (app.tf !== n) setTf(n); setTimeout(() => e?.showRange(d), 0); }}>{l}</button>)}
    <button className="bt" onClick={() => e?.scrollLive()}>Go to live</button>
    <span className="sp" />
    <span className="num clock">{new Date().toLocaleTimeString([], { timeZone: z, hour: '2-digit', minute: '2-digit', second: '2-digit' })} {lbl}</span>
    <span className="vs" />
    <button className="bt" aria-pressed={sc.mode === 2} title="Percent scale" onClick={() => setSc(sc.mode === 2 ? 0 : 2, sc.auto)}>%</button>
    <button className="bt" aria-pressed={sc.mode === 1} title="Log scale" onClick={() => setSc(sc.mode === 1 ? 0 : 1, sc.auto)}>log</button>
    <button className="bt" aria-pressed={sc.auto} title="Auto-fit prices" onClick={() => setSc(sc.mode, !sc.auto)}>auto</button>
  </div>;
}

// Right-click menus, like TradingView: on a drawing, on an indicator (line, pane or legend row), or on empty chart
function chartMenu(t: any, x: number, y: number) {
  const e = app.engine, it = (label: string, fn: () => void, icon?: string, danger = false) => <button key={label} className={danger ? 'dng' : ''} onClick={() => { closeMenu(); fn(); }}>{icon ? <Ic n={icon} s={18} /> : <span style={{ width: 18 }} />}{label}</button>;
  const sep = (k: string) => <hr key={k} className="msep" />;
  if (t.kind === 'draw') {
    const d = t.d, pl = PRICEL.includes(d.type);
    return openMenuAt(x, y, () => [
      it('Settings…', () => { app.ui.modal = { type: 'draw', id: d.id }; bump(); }, 'gear'),
      sep('a'),
      it('Clone', () => e.dupe(d), 'copy'),
      it(d.lock ? 'Unlock' : 'Lock', () => e.editSel((z: any) => (z.lock = !z.lock)), 'lock'),
      it('Hide', () => e.editSel((z: any) => { z.hide = true; e.setSel(null); }), 'eye'),
      ...(pl ? [it('Add alert on this line', () => { const p = d.pts[0].p; app.ui.modal = { type: 'alert', price: p, op: p > (app.feed.S[app.cur]?.px || 0) ? 'above' : 'below', msg: 'Line at ' + f2(p) }; bump(); }, 'alarm')] : []),
      sep('b'),
      it('Remove', () => e.delSel(), 'trash', true),
    ]);
  }
  if (t.kind === 'script') {
    const si = t.inst;
    return openMenuAt(x, y, () => [
      <div key="h" className="mhd">{docOf(si)?.name || 'Script'}</div>,
      it('Settings…', () => { app.ui.modal = { type: 'script', u: si.u }; bump(); }, 'gear'),
      it('Edit source', () => { app.ui.bpTab = 'ed' as any; app.ui.edId = si.sid; if (app.ui.bpSize === 'min') app.ui.bpSize = 'normal'; bump(); }, 'fx'),
      it(si.hide ? 'Show' : 'Hide', () => e.toggleScript(si), 'eye'),
      sep('a'),
      it('Remove', () => e.removeScript(si), 'trash', true),
    ]);
  }
  if (t.kind === 'ind') {
    const inst = t.inst;
    return openMenuAt(x, y, () => [
      <div key="h" className="mhd">{IND[inst.id]?.name || inst.id}</div>,
      it('Settings…', () => { app.ui.modal = { type: 'settings', inst }; bump(); }, 'gear'),
      it(inst.hide ? 'Show' : 'Hide', () => e.toggleInd(inst), 'eye'),
      sep('a'),
      it('Remove', () => e.removeInd(inst), 'trash', true),
    ]);
  }
  const p = t.price as number | null;
  openMenuAt(x, y, () => [
    ...(p != null && (app.cur === 'SPX' || app.cur === 'SPY') ? (['C', 'P'] as const).map((cp) => { const o = { k: scalpStrike(cp), cp, ex: Math.min(T.sx.ex, exps.length - 1) }, px = e.optAt(o, p); return it(`Buy ${T.qq} ${o.k}${cp} limit @ ${f2(px)} (when ${app.cur} ≈ ${f2(p)})`, () => atBuy(o, T.qq, px), 'plus'); }).concat([sep('o')]) : []),
    ...(p != null ? [it(`Add alert at ${f2(p)}`, () => { app.ui.modal = { type: 'alert', price: Math.round(p * 100) / 100, op: p > (app.feed.S[app.cur]?.px || 0) ? 'above' : 'below' }; bump(); }, 'alarm'), sep('a')] : []),
    it('Indicators…', () => { app.ui.modal = { type: 'indicators' }; bump(); }, 'fx'),
    it('Chart settings…', () => { app.ui.modal = { type: 'chart' }; bump(); }, 'gear'),
    sep('b'),
    it('Reset chart view', () => e.reload(true), 'full'),
    ...(e.draws.length ? [it(`Remove ${e.draws.length} drawing${e.draws.length > 1 ? 's' : ''}`, () => e.clearAll(), 'trash', true)] : []),
    ...(app.inds.length ? [it('Remove all indicators', () => { for (const i of app.inds.slice()) e.removeInd(i); }, 'trash', true)] : []),
  ]);
}

// Schwab login state from the built-in helper: first-time setup, browser login, or a failed login.
function SchwabBanner() {
  const st = T.stream || {}, H = app.CS.helper, login = () => fetch(`${H}/login`, { method: 'POST' }).then(() => toast('Opening the Schwab login page in your browser…')).catch(() => toast('The helper is not responding.'));
  if (st.auth === 'setup') return <div className="banner info">Connect your Schwab account to get live data. <button onClick={() => { app.ui.modal = { type: 'schwab' }; bump(); }}>Connect Schwab</button></div>;
  if (st.auth === 'login') return <div className="banner info">Log in to Schwab in the browser window that just opened (if your browser warns about the 127.0.0.1 page, choose Advanced → Continue). If Schwab shows “invalid_client”, the app key or callback URL doesn’t match your Schwab app. <button onClick={login}>Open it again</button> <button onClick={() => { app.ui.modal = { type: 'schwab' }; bump(); }}>Fix app key</button></div>;
  if (st.auth === 'error') return <div className="banner">Schwab login didn’t finish{st.auth_error ? `: ${String(st.auth_error).slice(0, 120)}` : ''}. <button onClick={login}>Log in again</button> <button onClick={() => { app.ui.modal = { type: 'schwab' }; bump(); }}>Change app key</button></div>;
  return <div className="banner info">Connecting to Schwab…</div>;
}
