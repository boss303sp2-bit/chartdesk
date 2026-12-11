import { ReactNode, useEffect, useState } from 'react';
import { app, bump, CS_PRESETS, CSDEF, makeFeed, persistInds, saveCS, toast, useApp } from '../core/app';
import { addAlert } from '../core/alerts';
import { INFO } from '../core/feed';
import { IND, IndInst, LineStyle, OPTS, PL } from '../core/indicators';
import { cname } from '../core/options';
import { bidOf, meas, Mode, plAt, RCDEF, saveRC, T, UNIT, UNM, undPx, valid, levels } from '../core/trading';
import { f2, load, money, save, uid } from '../core/util';
import { Ic } from './Icons';
import { ColorBtn } from './ColorPicker';
import { switchSym } from './Panels';
import { EXT, FILL, TD, TXT } from '../chart/drawings';
import { ScriptSettings } from './ScriptEditor';
import { eachChart, saveLayoutAs } from '../core/charts';
import { addToChart, BUILTIN_IDS, newDoc, S as SL } from '../core/script';

const close = () => { app.ui.modal = null; bump(); };
function Shell({ title, children, foot, onSubmit, wide }: { title: ReactNode; children: ReactNode; foot?: ReactNode; onSubmit?: () => void; wide?: boolean }) {
  const body = <><div className="mh"><span>{title}</span><button type="button" className="ib sm" aria-label="Close" onClick={close}><Ic n="x" s={20} /></button></div><div className="mb">{children}</div>{foot && <div className="mf">{foot}</div>}</>;
  return <div className="modal" onClick={(e) => e.target === e.currentTarget && close()}>
    {onSubmit ? <form className={'mbox' + (wide ? ' wide' : '')} onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>{body}</form> : <div className={'mbox' + (wide ? ' wide' : '')}>{body}</div>}
  </div>;
}
const Foot = ({ ok = 'Ok', extra }: { ok?: string; extra?: ReactNode }) => <>{extra}<button type="button" className="btn" onClick={close}>Cancel</button><button className="btn pri">{ok}</button></>;

function Indicators() {
  const [q, setQ] = useState(''), [name, setName] = useState(''), [tpls, setTpls] = useState<Record<string, any>>(load('tpls', {})), [pick, setPick] = useState('');
  const e = app.engine; let lastCat = '';
  const list = Object.entries(IND).sort((a, b) => a[1].cat.localeCompare(b[1].cat)).filter(([, d]) => !q || (d.name + ' ' + (d.short || '')).toLowerCase().includes(q.toLowerCase()));
  const names = Object.keys(tpls), sel = pick || names[0] || '';
  return <Shell title="Indicators">
    <div className="ms"><input autoFocus={innerWidth > 899} placeholder="Search" value={q} onChange={(ev) => setQ(ev.target.value)} /></div>
    <div className="ms tpl"><span className="rks">Templates</span>
      <select className="fsel" aria-label="Indicator template" value={sel} onChange={(ev) => setPick(ev.target.value)}>{names.length ? names.map((n) => <option key={n}>{n}</option>) : <option value="">No templates yet</option>}</select>
      <button className="x" onClick={() => { const t = tpls[sel]; if (!t) return; e.setInds(t.inds.map((x: any) => ({ u: uid(), ...JSON.parse(JSON.stringify(x)) }))); close(); toast('Template applied'); }}>Apply</button>
      <button className="x" onClick={() => { if (!tpls[sel]) return; const t = { ...tpls }; delete t[sel]; setTpls(t); save('tpls', t); }}>Delete</button>
      <input placeholder="Name" maxLength={24} aria-label="Template name" value={name} onChange={(ev) => setName(ev.target.value)} />
      <button className="x" onClick={() => { const n = name.trim(); if (!n) return toast('Give the template a name.'); const t = { ...tpls, [n]: { inds: app.inds.map(({ id, p, c, hide }) => ({ id, p, c, hide })) } }; setTpls(t); save('tpls', t); setName(''); setPick(n); toast(`Template "${n}" saved`); }}>Save current</button>
    </div>
    {(() => { const sc = SL.lib.filter((d) => !q || d.name.toLowerCase().includes(q.toLowerCase())); if (!sc.length && q) return null;
      const edit = (id: string) => { app.ui.bpTab = 'ed' as any; app.ui.edId = id; if (app.ui.bpSize === 'min') app.ui.bpSize = 'normal'; close(); };
      return <div><div className="cat catrow">My scripts<button className="x" onClick={() => { const d = newDoc(); edit(d.id); }}>+ New script</button></div>
        {sc.map((d) => { const n = SL.on.filter((i) => i.sid === d.id).length;
          return <div key={d.id} className="lirow"><button className="li" onClick={() => { addToChart(d); toast(d.name + ' added'); bump(); }}><span>{d.name}</span><small>{BUILTIN_IDS.includes(d.id) ? 'Built-in script' : 'Script'}{n ? ` · ${n} added` : ''}</small></button><button className="x" onClick={() => edit(d.id)}>Edit</button></div>; })}</div>; })()}
    {list.map(([k, d]) => { const cat = d.cat !== lastCat ? (lastCat = d.cat) : null, n = app.inds.filter((i) => i.id === k).length;
      return <div key={k}>{cat && <div className="cat">{cat}</div>}<button className="li" onClick={() => { e.addInd(k); toast(d.name + ' added'); bump(); }}><span>{d.name}</span><small>{d.ov ? 'On chart' : 'Own pane'}{n ? ` · ${n} added` : ''}</small></button></div>; })}
    {!list.length && <p className="empty">No indicator matches.</p>}
  </Shell>;
}
// Indicator settings, TradingView style: Inputs and Style tabs (colour, width, line style and visibility per line, band fill).
function IndSettings({ inst }: { inst: IndInst }) {
  const d = IND[inst.id], [p, setP] = useState<Record<string, any>>({ ...d.p, ...inst.p }), [c, setC] = useState<Record<string, string>>({ ...inst.c });
  const [st, setSt] = useState<Record<string, LineStyle>>(JSON.parse(JSON.stringify(inst.st || {}))), [fill, setFill] = useState(inst.fill || ''), [tab, setTab] = useState(Object.keys(d.p).length ? 'in' : 'st');
  const lines = Object.entries(d.lines).filter(([, v]) => v[1] !== 'hist');
  const setL = (k: string, o: LineStyle) => setSt((x) => ({ ...x, [k]: { ...x[k], ...o } }));
  return <Shell wide title={d.name} onSubmit={() => {
    const np: Record<string, any> = {}; for (const [k, v] of Object.entries(p)) np[k] = OPTS[k] ? v : k === 'mult' ? Math.max(0.1, +v || d.p[k]) : Math.max(1, Math.round(+v) || d.p[k]);
    inst.p = np; inst.c = Object.fromEntries(Object.entries(c).filter(([k, v]) => v.toLowerCase() !== d.lines[k][1].toLowerCase())); inst.st = st; inst.fill = fill || undefined; app.engine.updateInd(inst); close();
  }} foot={<Foot extra={<button type="button" className="btn" style={{ marginRight: 'auto' }} onClick={() => { setP({ ...d.p }); setC({}); setSt({}); setFill(''); }}>Defaults</button>} />}>
    <div className="tvset">
      <nav>{Object.keys(d.p).length > 0 && <button type="button" aria-pressed={tab === 'in'} onClick={() => setTab('in')}>Inputs</button>}{lines.length > 0 && <button type="button" aria-pressed={tab === 'st'} onClick={() => setTab('st')}>Style</button>}</nav>
      <div className="rows">
        {tab === 'in' && Object.entries(p).map(([k, v]) => <div className="row" key={k}><span>{PL[k] || k}</span>{OPTS[k]
          ? <select aria-label={PL[k] || k} value={v} onChange={(e) => setP({ ...p, [k]: e.target.value })}>{OPTS[k].map((o) => <option key={o}>{o}</option>)}</select>
          : <input aria-label={PL[k] || k} type="number" step={k === 'mult' ? 0.1 : 1} inputMode="decimal" value={v} onChange={(e) => setP({ ...p, [k]: e.target.value })} />}</div>)}
        {tab === 'st' && <>
          {lines.map(([k, [l, col]]) => { const s = st[k] || {}; return <div className="row" key={k}>
            <span className="pair"><input type="checkbox" aria-label={`Show ${l}`} checked={s.v !== false} onChange={(e) => setL(k, { v: e.target.checked })} />{l}</span>
            <span className="pair"><ColorBtn label={`${l} colour`} value={c[k] || col} onChange={(x) => setC((o: Record<string, string>) => ({ ...o, [k]: x }))} />
              <select aria-label={`${l} width`} value={s.w ?? (k === 'v' && inst.id === 'vwap' ? 2 : 1.5)} onChange={(e) => setL(k, { w: +e.target.value })}>{[0.5, 1, 1.5, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}</select>
              <select aria-label={`${l} style`} value={s.s ?? (d.step ? 2 : 0)} onChange={(e) => setL(k, { s: +e.target.value })}><option value={0}>Solid</option><option value={2}>Dashed</option><option value={1}>Dotted</option></select></span>
          </div>; })}
          {d.fill && <div className="row"><span className="pair"><input type="checkbox" aria-label="Background fill" checked={fill !== 'none'} onChange={(e) => setFill(e.target.checked ? '' : 'none')} />Background between bands</span>
            {fill !== 'none' && <ColorBtn label="Fill colour" value={fill || d.fill[2]} onChange={(x) => setFill(x)} />}</div>}
        </>}
      </div>
    </div>
  </Shell>;
}
// TradingView-style symbol search: category chips, rich rows, live results from Schwab when connected.
type Hit = { symbol: string; description: string; type: string; exchange?: string };
const CATS: [string, string][] = [['all', 'All'], ['stock', 'Stocks'], ['fund', 'Funds'], ['future', 'Futures'], ['index', 'Indices']];
const catOf = (t0?: string | null) => { const t = String(t0 || '').toUpperCase(); return t.includes('FUTURE') ? 'future' : t.includes('INDEX') ? 'index' : /ETF|FUND|COLLECTIVE/.test(t) ? 'fund' : 'stock'; };
const LOCAL_TYPE: Record<string, string> = { SPX: 'INDEX', NDX: 'INDEX', VIX: 'INDEX', SPY: 'ETF', QQQ: 'ETF', IWM: 'ETF' };
const localHits = (): Hit[] => Object.keys(INFO).map((k) => ({ symbol: k, description: INFO[k][0], type: k.startsWith('/') ? 'FUTURE' : LOCAL_TYPE[k] || 'EQUITY', exchange: k.startsWith('/') ? 'CME' : k in LOCAL_TYPE && LOCAL_TYPE[k] === 'INDEX' ? 'Index' : 'US' }));
const AV = ['#2962ff', '#089981', '#f23645', '#ff9800', '#9c27b0', '#00bcd4'];
function SymbolSearch({ mode }: { mode: 'switch' | 'add' | 'cmp' }) {
  const [q, setQ] = useState(''), [cat, setCat] = useState('all'), [remote, setRemote] = useState<Hit[] | null>(null), [busy, setBusy] = useState(false);
  const Q = q.trim().toUpperCase();
  useEffect(() => {
    if (app.feed.kind !== 'schwab' || !Q) { setRemote(null); return; }
    setBusy(true); const id = setTimeout(() => fetch(`${app.CS.helper}/search?q=${encodeURIComponent(Q)}`).then((r) => r.json()).then((j) => setRemote(j.results || [])).catch(() => setRemote(null)).finally(() => setBusy(false)), 250);
    return () => clearTimeout(id);
  }, [Q]);
  const clean = (remote || []).filter((h) => h && h.symbol).map((h) => ({ ...h, symbol: String(h.symbol), description: String(h.description || ''), type: String(h.type || ''), exchange: h.exchange ? String(h.exchange) : '' }));
  const base = remote ? clean : localHits().filter((h) => !Q || h.symbol.includes(Q) || h.description.toUpperCase().includes(Q));
  const list = base.filter((h) => cat === 'all' || catOf(h.type) === cat);
  const pick = (s: string) => {
    app.feed.ensure(s);
    if (mode === 'add') { if (!app.watch.includes(s)) { app.watch.push(s); save('watch', app.watch); } toast(`${s} added to watchlist`); }
    else if (mode === 'cmp') app.engine.addCmp(s); else switchSym(s);
    close();
  };
  const badge = (t: string) => ({ future: 'FUTURES', index: 'INDEX', fund: 'FUND ETF', stock: 'STOCK' } as Record<string, string>)[catOf(t)];
  return <div className="modal" onClick={(e) => e.target === e.currentTarget && close()}><div className="mbox ssearch">
    <div className="ssq"><Ic n="search" s={22} /><input autoFocus placeholder={mode === 'add' ? 'Add symbol' : mode === 'cmp' ? 'Compare with…' : 'Symbol, e.g. SPY, AAPL, /ES'} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') pick(list[0]?.symbol || Q); }} />
      {q && <button type="button" className="x" onClick={() => setQ('')}>Clear</button>}<button type="button" className="ib sm" aria-label="Close" onClick={close}><Ic n="x" s={20} /></button></div>
    <div className="sscats">{CATS.map(([k, l]) => <button type="button" key={k} aria-pressed={cat === k} onClick={() => setCat(k)}>{l}</button>)}</div>
    <div className="mb">
      {list.map((h, i) => <button key={h.symbol + i} className="ssrow" onClick={() => pick(h.symbol)}>
        <span className="ssav" style={{ background: AV[h.symbol.charCodeAt(h.symbol.length > 1 && h.symbol[0] === '/' ? 1 : 0) % AV.length] }}>{h.symbol.replace(/^[/$]/, '')[0]}</span>
        <span className="ssmain"><b>{h.symbol}</b><small>{h.description} <i>{badge(h.type)}</i></small></span>
        <span className="ssex">{h.exchange || ''}</span>
      </button>)}
      {!list.length && <p className="empty">{busy ? 'Searching…' : Q ? (app.feed.kind === 'sim' ? `No match. Press Enter to use ${Q} with sample prices.` : 'No match on Schwab.') : 'Type a symbol or company name.'}</p>}
    </div>
  </div></div>;
}
function AlertDlg({ price, op, msg }: { price: number; op?: string; msg?: string }) {
  const [sym, setSym] = useState(app.cur), [o, setO] = useState(op || 'cross'), [px, setPx] = useState(f2(price)), [mode, setMode] = useState('once'), [m, setM] = useState(msg || '');
  return <Shell title="Create alert" onSubmit={() => { if (!(+px > 0)) return toast('Enter a price for the alert.'); addAlert({ sym, op: o as any, price: +px, mode: mode as any, msg: m.trim() }); close(); }} foot={<Foot ok="Create" />}>
    <div className="frm">
      <div><label htmlFor="aSym">Symbol</label><select id="aSym" value={sym} onChange={(e) => setSym(e.target.value)}>{[...new Set([...app.watch, app.cur])].map((s) => <option key={s}>{s}</option>)}</select></div>
      <div><label htmlFor="aOp">Condition</label><select id="aOp" value={o} onChange={(e) => setO(e.target.value)}><option value="cross">Crossing</option><option value="above">Crossing up</option><option value="below">Crossing down</option></select></div>
      <div><label htmlFor="aPx">Price</label><input id="aPx" type="number" step={0.01} inputMode="decimal" value={px} onChange={(e) => setPx(e.target.value)} /></div>
      <div><label htmlFor="aMode">Trigger</label><select id="aMode" value={mode} onChange={(e) => setMode(e.target.value)}><option value="once">Only once</option><option value="every">Once per minute</option></select></div>
      <div className="full"><label htmlFor="aMsg">Message</label><input id="aMsg" maxLength={80} placeholder="Optional, e.g. PDH sweep" value={m} onChange={(e) => setM(e.target.value)} /></div>
    </div>
  </Shell>;
}
function TextDlg({ id }: { id: string }) {
  const e = app.engine, d = e?.draws.find((x: any) => x.id === id), [t, setT] = useState(d?.text || '');
  return <Shell title="Text" onSubmit={() => { if (d) { d.text = t.trim() || 'Text'; e.persist(); } close(); }} foot={<Foot />}><div className="frm"><div className="full"><label htmlFor="tTxt">Text</label><input id="tTxt" autoFocus maxLength={120} value={t} onChange={(ev) => setT(ev.target.value)} /></div></div></Shell>;
}

// Drawing settings (right-click → Settings…): style, text and exact coordinates. Changes show live; Cancel puts it back.
function DrawSettings({ id }: { id: string }) {
  const e = app.engine, d = e?.draws.find((x: any) => x.id === id);
  const [snap] = useState(() => (d ? JSON.stringify(e.strip(d)) : '')), [tab, setTab] = useState('style'), [, re] = useState(0);
  if (!d) return null;
  const upd = (fn: (z: any) => void) => { fn(d); e.persist(); e.renderAvwaps(); re((x) => x + 1); };
  const cancel = () => { Object.assign(d, JSON.parse(snap)); e.persist(); e.renderAvwaps(); close(); };
  const txt = TXT.includes(d.type), tabs: [string, string][] = [['style', 'Style'], ...(txt ? [['text', 'Text'] as [string, string]] : []), ['coords', 'Coordinates'], ['vis', 'Visibility']];
  return <div className="modal" onClick={(ev) => ev.target === ev.currentTarget && cancel()}><form className="mbox wide" onSubmit={(ev) => { ev.preventDefault(); e.pushUndo(); close(); }}>
    <div className="mh"><span>{TD[d.type]?.[0] || 'Drawing'}</span><button type="button" className="ib sm" aria-label="Close" onClick={cancel}><Ic n="x" s={20} /></button></div>
    <div className="mb"><div className="tvset">
      <nav>{tabs.map(([k, l]) => <button type="button" key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</nav>
      <div className="rows">
        {tab === 'style' && <>
          <div className="row"><span>Line</span><span className="pair"><ColorBtn label="Line colour" value={d.color} onChange={(c) => upd((z) => (z.color = c))} />
            <select aria-label="Width" value={d.w || 1.5} onChange={(ev) => upd((z) => (z.w = +ev.target.value))}>{[0.5, 1, 1.5, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}</select>
            <select aria-label="Style" value={d.dash || 0} onChange={(ev) => upd((z) => (z.dash = +ev.target.value))}><option value={0}>Solid</option><option value={1}>Dashed</option><option value={2}>Dotted</option></select></span></div>
          {EXT.includes(d.type) && <div className="row"><span>Extend</span><select value={d.ext || 'none'} onChange={(ev) => upd((z) => (z.ext = ev.target.value))}><option value="none">No</option><option value="right">Right</option><option value="left">Left</option><option value="both">Both</option></select></div>}
          {FILL.includes(d.type) && <div className="row"><span>Background</span><span className="pair"><input type="checkbox" aria-label="Background" checked={d.fill !== false} onChange={(ev) => upd((z) => (z.fill = ev.target.checked))} /><ColorBtn label="Background colour" value={d.fillC || ''} fallback={d.color} onChange={(c) => upd((z) => { z.fillC = c; z.fill = true; })} /></span></div>}
          {!txt && ['fib', 'fibext', 'gann', 'xabcd', 'abcd', 'measure', 'daterange'].includes(d.type) && <div className="row"><span>Labels</span><ColorBtn label="Label colour" value={d.textC || ''} fallback={d.color} onChange={(c) => upd((z) => (z.textC = c))} /></div>}
          <div className="row"><span>Lock</span><input type="checkbox" aria-label="Lock" checked={!!d.lock} onChange={(ev) => upd((z) => (z.lock = ev.target.checked))} /></div>
        </>}
        {tab === 'text' && <>
          <div className="row"><span>Text colour</span><ColorBtn label="Text colour" value={d.textC || ''} fallback={d.color} onChange={(c) => upd((z) => (z.textC = c))} /></div>
          <div className="row col"><textarea aria-label="Text" rows={4} maxLength={300} value={d.text || ''} onChange={(ev) => upd((z) => (z.text = ev.target.value))} /></div>
        </>}
        {tab === 'coords' && d.pts.map((p: any, i: number) => <div className="row" key={i}><span>{d.pts.length > 1 ? `Point ${i + 1}` : 'Price'}</span>
          <span className="pair"><input type="number" step="0.01" aria-label={`Point ${i + 1} price`} value={Math.round(p.p * 100) / 100} onChange={(ev) => { const v = +ev.target.value; if (v > 0) upd(() => (p.p = v)); }} />
          {TD[d.type]?.[2] !== 1 || d.type === 'vline' ? <small className="mute">{new Date((p.t - (-new Date().getTimezoneOffset() * 60)) * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small> : null}</span></div>)}
        {tab === 'vis' && <div className="row"><span>Show on chart</span><input type="checkbox" aria-label="Show on chart" checked={!d.hide} onChange={(ev) => upd((z) => (z.hide = !ev.target.checked))} /></div>}
      </div>
    </div></div>
    <div className="mf"><button type="button" className="btn" onClick={cancel}>Cancel</button><button className="btn pri">Ok</button></div>
  </form></div>;
}

// TradingView-style settings: tabs on the left, rows of "label · control" on the right.
type Row = [string, string, 'bool' | 'color' | 'sel' | 'text' | 'num' | 'pair', any?];
const BGS: [string, string][] = [['', 'Theme'], ['#131722', 'Night'], ['#0b0e17', 'Deep navy'], ['#000000', 'Black'], ['#1e222d', 'Graphite'], ['#ffffff', 'White']];
const TABS: [string, string, Row[]][] = [
  ['symbol', 'Symbol', [['up', 'Body', 'pair', 'dn'], ['border', 'Borders', 'bool'], ['bUp', 'Border colours', 'pair', 'bDn'], ['wick', 'Wicks', 'bool'], ['wUp', 'Wick colours', 'pair', 'wDn'], ['pline', 'Last price line', 'bool'], ['countdown', 'Countdown to bar close', 'bool'], ['bs', 'Bar spacing', 'num', [2, 30]]]],
  ['status', 'Status line', [['ohlc', 'OHLC values', 'bool'], ['chg', 'Bar change', 'bool'], ['ivals', 'Indicator values', 'bool']]],
  ['scales', 'Scales and time', [['tzMode', 'Time zone', 'sel', [['local', 'Your time zone'], ['et', 'New York (exchange)'], ['utc', 'UTC']]], ['eth', 'Extended hours', 'bool'], ['sbreaks', 'Session breaks', 'bool'], ['fs', 'Text size', 'sel', [['10', '10'], ['11', '11'], ['12', '12'], ['13', '13'], ['14', '14']]]]],
  ['look', 'Appearance', [['bg', 'Background', 'color'], ['bg2', 'Gradient to (optional)', 'color'], ['grid', 'Horizontal grid lines', 'bool'], ['vgrid', 'Vertical grid lines', 'bool'], ['gridC', 'Grid colour', 'color'], ['textC', 'Scale text colour', 'color'],
    ['ch', 'Crosshair', 'sel', [['0', 'Normal'], ['1', 'Magnet']]], ['chStyle', 'Crosshair line', 'sel', [['0', 'Solid'], ['1', 'Dotted'], ['2', 'Dashed'], ['3', 'Large dashes']]], ['chC', 'Crosshair colour', 'color'], ['wm', 'Symbol watermark', 'bool']]],
  ['lines', 'Trading lines', [['execs', 'Buy/sell arrows on candles', 'bool'], ['enC', 'Entry line', 'color'], ['slC', 'Stop line', 'color'], ['tpC', 'Target line', 'color'], ['alC', 'Alert lines', 'color']]],
  ['data', 'Data and trading', [['src', 'Data source', 'sel', [['sim', 'Sample prices'], ['schwab', 'Schwab (through the helper)']]], ['helper', 'Helper address', 'text'], ['live', 'Send real orders to Schwab', 'bool']]],
];
function ChartSettings() {
  const [v, setV] = useState<any>({ ...app.CS }), [tab, setTab] = useState('symbol'), set = (k: string, x: any) => setV((o: any) => ({ ...o, [k]: x }));
  const rows = TABS.find((t) => t[0] === tab)![2];
  const color = (k: string, l = k) => <ColorBtn label={l} value={v[k] || ''} onChange={(x) => set(k, x)} />;
  return <Shell wide title="Settings" onSubmit={() => {
    const srcChanged = v.src !== app.CS.src || v.helper !== app.CS.helper;
    if (v.live && !app.CS.live) toast('Live orders are on. Every order asks you to confirm first.');
    Object.assign(app.CS, { ...v, ch: +v.ch, chStyle: +v.chStyle, fs: +v.fs, bs: Math.max(2, Math.min(30, +v.bs || 7)) }); saveCS();
    if (srcChanged) { makeFeed(); app.engine.reload(true); }
    eachChart((x: any) => x.applySettings()); close();
  }} foot={<Foot extra={<span className="preset"><label htmlFor="tpl">Template</label><select id="tpl" defaultValue="" onChange={(e) => { const p = CS_PRESETS[e.target.value]; if (p) setV((o: any) => ({ ...o, ...p })); }}>
    <option value="" disabled>Choose…</option>{Object.keys(CS_PRESETS).map((k) => <option key={k}>{k}</option>)}</select>
    <button type="button" className="btn" onClick={() => setV({ ...CSDEF, src: v.src, helper: v.helper, live: v.live })}>Defaults</button></span>} />}>
    <div className="tvset">
      <nav>{TABS.map(([k, l]) => <button type="button" key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</nav>
      <div className="rows">
        {tab === 'symbol' && <div className="prev" aria-hidden="true">{[[1, 30, 70, 20, 80], [0, 40, 75, 30, 85], [1, 45, 60, 35, 70], [1, 25, 50, 15, 58], [0, 30, 55, 22, 62], [1, 20, 40, 10, 48]].map(([up, o, c2, h, l], i) => {
          const top = Math.min(o, c2), ht = Math.abs(c2 - o); const body = up ? v.up : v.dn, bd = up ? v.bUp : v.bDn, wk = up ? v.wUp : v.wDn;
          return <span key={i} className="pc2"><i className="wk" style={{ top: h + '%', height: l - h + '%', background: v.wick ? wk : 'transparent' }} /><i className="bd" style={{ top: top + '%', height: ht + '%', background: app.ctype === 'hollow' && up ? 'transparent' : body, borderColor: v.border ? bd : body }} /></span>;
        })}</div>}
        {rows.map(([k, l, ty, op]) => <div className="row" key={k}>
          <span>{l}</span>
          {ty === 'bool' ? <input type="checkbox" aria-label={l} checked={!!v[k]} onChange={(e) => set(k, e.target.checked)} />
            : ty === 'pair' ? <span className="pair"><small>Up</small>{color(k, l + ' up')}<small>Down</small>{color(op, l + ' down')}</span>
            : ty === 'color' ? <span className="pair">{color(k, l)}{!['slC', 'tpC', 'enC', 'alC'].includes(k) && <button type="button" className="x" onClick={() => set(k, '')}>Theme</button>}</span>
            : ty === 'num' ? <input type="number" min={op[0]} max={op[1]} value={v[k]} onChange={(e) => set(k, e.target.value)} />
            : ty === 'text' ? <input value={v[k]} onChange={(e) => set(k, e.target.value)} />
            : <select value={String(v[k])} onChange={(e) => set(k, e.target.value)}>{op.map(([o, n]: [string, string]) => <option key={o} value={o}>{n}</option>)}</select>}
        </div>)}
        {tab === 'data' && <p className="rks">Live data needs the ChartDesk helper running on your PC. Real orders always ask you to confirm first.</p>}
      </div>
    </div>
  </Shell>;
}
function RiskSettings() {
  const RC = T.RC, [m, setM] = useState<Mode>(RC.mode), [d, setD] = useState({ ...RC.d }), [on, setOn] = useState(RC.on), [lim, setLim] = useState(String(RC.lim)), [mt, setMt] = useState(String(RC.mt)), [auto, setAuto] = useState(RC.auto || 'off'), [mx, setMx] = useState(String(RC.max));
  const u = UNIT[m], cur = d[m], setCur = (k: string, x: string) => setD({ ...d, [m]: { ...cur, [k]: Math.max(0, +x || 0) } });
  return <Shell title="Risk settings" onSubmit={() => {
    Object.assign(RC, { mode: m, d, on, auto, lim: Math.max(0, Math.round(+lim || 0)), mt: Math.max(0, Math.round(+mt || 0)), max: Math.max(1, Math.round(+mx) || 10) }); saveRC(); close(); toast('Risk settings saved');
  }} foot={<Foot extra={<button type="button" className="btn" style={{ marginRight: 'auto' }} onClick={() => { T.realized = 0; T.trades = 0; T.locked = false; close(); toast('Day reset: realized P/L and trade count cleared, orders unblocked. The journal keeps every trade.'); }}>Reset day</button>} />}>
    <div className="frm">
      <div className="full"><label htmlFor="cMode">Default stop type</label><select id="cMode" value={m} onChange={(e) => setM(e.target.value as Mode)}><option value="und">SPX level (points)</option><option value="spy">SPY level (points)</option><option value="prem">Option price (%)</option></select></div>
      <div><label htmlFor="cSl">Stop distance ({u})</label><input id="cSl" type="number" min={0} step={0.01} value={cur.sl} onChange={(e) => setCur('sl', e.target.value)} /></div>
      <div><label htmlFor="cTp">Target distance ({u})</label><input id="cTp" type="number" min={0} step={0.01} value={cur.tp} onChange={(e) => setCur('tp', e.target.value)} /></div>
      <div><label htmlFor="cTr">Trail ({u}, 0 = off)</label><input id="cTr" type="number" min={0} step={0.01} value={cur.tr} onChange={(e) => setCur('tr', e.target.value)} /></div>
      <div><label htmlFor="cOn">Attach to new orders</label><select id="cOn" value={on ? '1' : '0'} onChange={(e) => setOn(e.target.value === '1')}><option value="1">Yes</option><option value="0">No</option></select></div>
      <div className="full"><label htmlFor="cAuto">Auto-close at stop / target</label><select id="cAuto" value={auto} onChange={(e) => setAuto(e.target.value as any)}><option value="off">Off — show the lines and alert me, never sell</option><option value="today">Intraday positions only (opened today)</option><option value="all">All positions</option></select></div>
      <div className="full sh">Overtrading guard</div>
      <div><label htmlFor="cLim">Daily loss limit ($, 0 = off)</label><input id="cLim" type="number" min={0} step={1} value={lim} onChange={(e) => setLim(e.target.value)} /></div>
      <div><label htmlFor="cMt">Max trades per day (0 = off)</label><input id="cMt" type="number" min={0} step={1} value={mt} onChange={(e) => setMt(e.target.value)} /></div>
      <div><label htmlFor="cMax">Max contracts per order</label><input id="cMax" type="number" min={1} step={1} value={mx} onChange={(e) => setMx(e.target.value)} /></div>
      <p className="rks full">The daily loss limit counts only today's trades (swing positions held from earlier days are ignored). When it's reached, new orders are blocked until you reset the day, and today's positions are closed if auto-close allows it. These limits only apply to orders placed in ChartDesk.</p>
    </div>
  </Shell>;
}
function PositionDlg({ id }: { id: string }) {
  const p = T.pos.find((x) => x.id === id), [m, setM] = useState<Mode>(p?.r?.m || T.RC.mode), [sl, setSl] = useState(''), [tp, setTp] = useState(''), [tr, setTr] = useState('');
  useEffect(() => {
    if (!p) return;
    if (p.r && p.r.m === m) { setSl(p.r.sl != null ? f2(p.r.sl) : ''); setTp(p.r.tp != null ? f2(p.r.tp) : ''); setTr(p.r.tr ? String(p.r.tr) : ''); }
    else { const d = T.RC.d[m], lv = levels(m, p.cp, m === 'prem' ? p.px : 0, d.sl, d.tp); setSl(lv.sl != null ? f2(lv.sl) : ''); setTp(lv.tp != null ? f2(lv.tp) : ''); setTr(d.tr ? String(d.tr) : ''); }
  }, [m]);
  if (!p) return null;
  const t: any = { ...p, r: { m } }, now = m === 'prem' ? bidOf(p) : undPx(m), nm = UNM[m];
  return <Shell title={`${cname(p)} ×${p.q}`} onSubmit={() => {
    const s = sl === '' ? null : +sl, g = tp === '' ? null : +tp, trv = Math.max(0, +tr || 0);
    if (s != null && !valid(t, 'sl', s)) return toast(`That stop is on the wrong side of the current ${nm} price and would fire right away.`);
    if (g != null && !valid(t, 'tp', g)) return toast(`That target is on the wrong side of the current ${nm} price and would fire right away.`);
    p.r = s == null && g == null && !trv ? null : { m, sl: s, tp: g, tr: trv, best: meas(t) }; close(); toast('Stop and target updated');
  }} foot={<Foot ok="Save" />}>
    <div className="frm">
      <div className="full"><label>Trigger on</label><div className="seg3">{(['und', 'spy', 'prem'] as Mode[]).map((x) => <button type="button" key={x} aria-pressed={m === x} onClick={() => setM(x)}>{x === 'und' ? 'SPX level' : x === 'spy' ? 'SPY level' : 'Option price'}</button>)}</div></div>
      <div><label htmlFor="pSl">{m === 'prem' ? 'Stop (option price)' : `Stop (${nm} level)`}</label><input id="pSl" type="number" step={0.01} inputMode="decimal" placeholder="None" value={sl} onChange={(e) => setSl(e.target.value)} /></div>
      <div><label htmlFor="pTp">{m === 'prem' ? 'Target (option price)' : `Target (${nm} level)`}</label><input id="pTp" type="number" step={0.01} inputMode="decimal" placeholder="None" value={tp} onChange={(e) => setTp(e.target.value)} /></div>
      <div><label htmlFor="pTr">{m === 'prem' ? 'Trail (%)' : 'Trail (points)'}</label><input id="pTr" type="number" min={0} step={0.01} inputMode="decimal" placeholder="Off" value={tr} onChange={(e) => setTr(e.target.value)} /></div>
      <div style={{ display: 'flex', alignItems: 'flex-end' }}><button type="button" className="btn" style={{ width: '100%' }} onClick={() => setSl(f2(m === 'prem' ? p.px : p.u0[m]))}>Stop to break-even</button></div>
      <p className="rks full">{m === 'prem' ? 'Option bid' : nm} now {f2(now)}.{sl ? ` At stop: ${money(plAt(t, +sl))}.` : ''}{tp ? ` At target: ${money(plAt(t, +tp))}.` : ''} Break-even is {f2(m === 'prem' ? p.px : p.u0[m])}.</p>
    </div>
  </Shell>;
}
function ImageDlg({ id }: { id: string }) {
  const t = T.journal.find((x) => x.id === id); if (!t) return null;
  return <Shell wide title={`${t.name} ×${t.q} · ${money(t.pl)} · ${t.why}`}><img src={t.img!} alt="Chart snapshot at close" className="big" /></Shell>;
}
// First-time Schwab setup for the built-in helper: your developer app's key, secret and callback URL.
function LayoutName() {
  const [n, setN] = useState('');
  return <Shell title="Save layout" onSubmit={() => { const v = n.trim(); if (!v) return toast('Give the layout a name.'); saveLayoutAs(v); close(); toast(`Layout "${v}" saved`); }} foot={<Foot ok="Save" />}>
    <div className="frm"><div className="full"><label htmlFor="lyN">Name</label><input id="lyN" autoFocus maxLength={40} value={n} onChange={(e) => setN(e.target.value)} placeholder="e.g. SPX scalping" /></div>
    <p className="full pad0">Saves each chart's symbol, timeframe, chart type, indicators and scripts, and the split. Open it from the layout menu.</p></div>
  </Shell>;
}
function SchwabSetup() {
  const [k, setK] = useState(''), [s, setS] = useState(''), [cb, setCb] = useState('https://127.0.0.1:8182'), [busy, setBusy] = useState(false), [old, setOld] = useState<any>(null);
  useEffect(() => { fetch(`${app.CS.helper}/old`).then((r) => r.json()).then(setOld).catch(() => {}); }, []);
  const useOld = async () => { try { const j = await (await fetch(`${app.CS.helper}/import-old`, { method: 'POST' })).json(); if (!j.ok) return toast(j.error || 'Could not copy.'); if (app.CS.src !== 'schwab') { app.CS.src = 'schwab'; saveCS(); makeFeed(); } toast('Using your existing Schwab setup from ' + j.folder); close(); } catch { toast('The helper is not running.'); } };
  return <Shell title="Connect Schwab" onSubmit={async () => {
    if (!k.trim() || !s.trim()) return toast('Enter both the app key and the secret.');
    setBusy(true);
    try { const j = await (await fetch(`${app.CS.helper}/setup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app_key: k, app_secret: s, callback_url: cb }) })).json();
      if (!j.ok) { toast(j.error || 'Could not save.'); setBusy(false); return; }
      if (app.CS.src !== 'schwab') { app.CS.src = 'schwab'; saveCS(); makeFeed(); }
      toast('Saved. Schwab’s login page is opening in your browser.'); close();
    } catch { toast('The helper is not running. Restart ChartDesk.'); setBusy(false); }
  }} foot={<Foot ok={busy ? 'Saving…' : 'Save and log in'} />}>
    <div className="frm">
      {old?.found && <div className="full oldcfg"><b>Found your setup from the standalone helper</b><small>{old.folder}{old.token ? ' · with your saved login' : ''}</small><button type="button" className="btn pri" onClick={useOld}>Use it</button></div>}
      <p className="full pad0">Or enter it yourself, exactly as on developer.schwab.com (My Apps → your app). The callback URL must match the one registered there character for character. They stay on this PC in %APPDATA%\ChartDesk.</p>
      <div className="full"><label htmlFor="sk">App key</label><input id="sk" autoFocus autoComplete="off" value={k} onChange={(e) => setK(e.target.value)} /></div>
      <div className="full"><label htmlFor="ss">Secret</label><input id="ss" type="password" autoComplete="off" value={s} onChange={(e) => setS(e.target.value)} /></div>
      <div className="full"><label htmlFor="sc">Callback URL</label><input id="sc" value={cb} onChange={(e) => setCb(e.target.value)} /></div>
    </div>
  </Shell>;
}
function Confirm({ text, ok, title, okText }: { text: string; ok: () => void; title?: string; okText?: string }) {
  return <Shell title={title || 'Confirm order'} onSubmit={() => { close(); ok(); }} foot={<Foot ok={okText || 'Send order'} />}><p className="pad">{text}</p></Shell>;
}

export function Dialogs() {
  useApp(); const m = app.ui.modal; if (!m) return null;
  switch (m.type) {
    case 'indicators': return <Indicators />;
    case 'settings': return <IndSettings inst={m.inst} />;
    case 'symbol': return <SymbolSearch mode={m.mode} />;
    case 'alert': return <AlertDlg price={m.price} op={m.op} msg={m.msg} />;
    case 'text': return <TextDlg id={m.id} />;
    case 'draw': return <DrawSettings id={m.id} />;
    case 'chart': return <ChartSettings />;
    case 'risk': return <RiskSettings />;
    case 'position': return <PositionDlg id={m.id} />;
    case 'image': return <ImageDlg id={m.id} />;
    case 'confirm': return <Confirm text={m.text} ok={m.ok} title={m.title} okText={m.okText} />;
    case 'schwab': return <SchwabSetup />;
    case 'layoutName': return <LayoutName />;
    case 'script': return <ScriptSettings u={m.u} close={close} ColorBtn={ColorBtn} />;
  }
  return null;
}
export { RCDEF, persistInds };
