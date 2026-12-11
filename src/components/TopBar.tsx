import { BUILD, installUpdate, UP } from '../core/update';
import { CH, deleteLayout, Layout, loadLayout, savedLayouts, setLayout } from '../core/charts';
import { app, bump, toast, useApp } from '../core/app';
import { BASE_TFS, parseTf, tfLabel } from '../core/bars';
import { f2, save } from '../core/util';
import { live, T } from '../core/trading';
const ago = (iso: string) => { const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000)); return s < 60 ? s + 's ago' : s < 3600 ? Math.floor(s / 60) + 'm ago' : Math.floor(s / 3600) + 'h ago'; };
import { Ic } from './Icons';
import { closeMenu, openMenu } from './Menu';

const TYPES: [string, string, string][] = [['candles', 'Candles', 'candles'], ['hollow', 'Hollow candles', 'candles'], ['bars', 'Bars', 'bars'], ['line', 'Line', 'line'], ['area', 'Area', 'area'], ['ha', 'Heikin Ashi', 'candles']];
export const allTfs = () => [...new Set([...BASE_TFS, ...app.ctfs])].sort((a, b) => a - b);
export function setTf(n: number) { app.tf = n; save('tf' + ((app as any).sfx || ''), n); if (app.engine?.rp.on) app.engine.exitReplay(); app.engine?.reload(true); bump(); }

function TfMenu() {
  useApp();
  const toggleFav = (n: number) => { app.favs = app.favs.includes(n) ? app.favs.filter((x) => x !== n) : [...app.favs, n]; save('favs', app.favs); bump(); };
  const rm = (n: number) => { app.ctfs = app.ctfs.filter((x) => x !== n); app.favs = app.favs.filter((x) => x !== n); save('ctfs', app.ctfs); save('favs', app.favs); bump(); };
  return <>
    {allTfs().map((n) => <div className="mrow" key={n}>
      <button aria-pressed={n === app.tf} onClick={() => { closeMenu(); setTf(n); }}>{tfLabel(n)}</button>
      {app.ctfs.includes(n) && <button className="star" aria-label={`Remove ${tfLabel(n)}`} onClick={() => rm(n)}><Ic n="x" s={16} /></button>}
      <button className="star" aria-pressed={app.favs.includes(n)} aria-label={`Favorite ${tfLabel(n)}`} onClick={() => toggleFav(n)}><Ic n="star" s={18} fill={app.favs.includes(n)} /></button>
    </div>)}
    <form className="madd" onSubmit={(e) => { e.preventDefault(); const n = parseTf((e.currentTarget.elements[0] as HTMLInputElement).value); if (!n) return toast('Type an interval like 7, 7m, 2h or 1d (up to 1 day).'); if (!app.ctfs.includes(n)) { app.ctfs.push(n); save('ctfs', app.ctfs); } closeMenu(); setTf(n); }}>
      <input placeholder="Custom: 7m, 2h" maxLength={5} aria-label="Custom interval" /><button>Add</button>
    </form>
  </>;
}

export function TopBar() {
  useApp();
  const s = app.feed.S[app.cur], c = s ? s.px - s.prev : 0, ui = app.ui, e = app.engine;
  const isFav = app.favs.includes(app.tf);
  return <header className="top">
    <button className="tb pen" aria-pressed={ui.penOpen} aria-label="Drawing tools" onClick={() => { ui.penOpen = !ui.penOpen; bump(); }}><Ic n="pen" /></button>
    <button className="tb" onClick={() => { ui.modal = { type: 'symbol', mode: 'switch' }; bump(); }}><b>{app.cur}</b></button>
    <button className="tb" aria-label="Compare symbol" title="Compare symbol" onClick={() => { ui.modal = { type: 'symbol', mode: 'cmp' }; bump(); }}><Ic n="plus" s={20} /></button>
    <span className="vs" />
    <span className="favs">{app.favs.slice().sort((a, b) => a - b).map((n) => <button key={n} className="tb" aria-pressed={n === app.tf} onClick={() => setTf(n)}>{tfLabel(n)}</button>)}</span>
    <button className="tb" data-menubtn aria-label="Interval" onClick={(ev) => openMenu(ev.currentTarget, () => <TfMenu />)}><span className={'tfl' + (isFav ? ' isfav' : '')}>{tfLabel(app.tf)}</span><Ic n="down" s={16} /></button>
    <button className="tb" data-menubtn aria-label="Chart type" onClick={(ev) => openMenu(ev.currentTarget, () => TYPES.map(([k, l, i]) => <button key={k} aria-pressed={k === app.ctype} onClick={() => { closeMenu(); app.ctype = k; save('ctype' + ((app as any).sfx || ''), k); e?.makeMain(); e?.reload(); bump(); }}><Ic n={i} s={20} />{l}</button>))}><Ic n={TYPES.find((t) => t[0] === app.ctype)?.[2] || 'candles'} /></button>
    <span className="vs" />
    <button className="tb" aria-label="Indicators" onClick={() => { ui.modal = { type: 'indicators' }; bump(); }}><Ic n="fx" s={20} /><span className="lbl">Indicators</span></button>
    <button className="tb" aria-label="Create alert" onClick={() => { ui.modal = { type: 'alert', price: s?.px || 0 }; bump(); }}><Ic n="alarm" s={20} /><span className="lbl">Alert</span></button>
    <button className="tb" aria-label="Bar replay" aria-pressed={ui.replay.on || ui.replay.pick} onClick={() => { if (!e) return; if (e.rp.on || e.rp.pick) e.exitReplay(); else { ui.view = 'chart'; e.pickReplay(); } }}><Ic n="replay" s={20} /><span className="lbl">Replay</span></button>
    {UP.avail && <button className="tb upd" title={`Build ${UP.avail.n} is available (you have ${BUILD})`} disabled={UP.busy} onClick={installUpdate}>{UP.busy ? 'Updating…' : 'Update ready — restart'}</button>}
    <button className="tb desk" data-menubtn aria-label="Layout" title="Layout: charts side by side, saved layouts" onClick={(ev) => openMenu(ev.currentTarget, () => {
      const L = CH.layout, saved = Object.keys(savedLayouts());
      const opt = (l: Layout, label: string) => <button key={label} aria-pressed={L.n === l.n && (l.n === 1 || L.dir === l.dir)} onClick={() => { closeMenu(); setLayout(l); }}><Ic n="layout" s={18} />{label}</button>;
      return [opt({ n: 1, dir: 'h' }, '1 chart'), opt({ n: 2, dir: 'h' }, '2 charts side by side'), opt({ n: 2, dir: 'v' }, '2 charts stacked'),
        <hr key="s1" className="msep" />,
        ...saved.map((nm) => <div key={nm} className="mrow"><button onClick={() => { closeMenu(); loadLayout(nm); }}><Ic n="grid" s={18} />{nm}</button><button className="star" aria-label={`Delete layout ${nm}`} title="Delete" onClick={(x) => { x.stopPropagation(); deleteLayout(nm); }}>×</button></div>),
        <button key="sv" onClick={() => { closeMenu(); ui.modal = { type: 'layoutName' } as any; bump(); }}><Ic n="plus" s={18} />Save layout as…</button>];
    })}><Ic n="layout" s={20} /></button>
    <button className="tb" aria-label="Chart settings" title="Chart settings" onClick={() => { ui.modal = { type: 'chart' }; bump(); }}><Ic n="gear" s={20} /></button>
    <button className="tb" aria-label="Fullscreen chart" title="Fullscreen chart (Shift+F)" onClick={() => setFocus(!ui.focus)}><Ic n={ui.focus ? 'unfull' : 'full'} s={20} /></button>
    <span className="qt"><span className="p num">{s ? f2(s.px) : '—'}</span><span className={'num ' + (c >= 0 ? 'up' : 'dn')}>{s && s.prev ? `${c >= 0 ? '+' : ''}${f2(c)} (${f2((c / s.prev) * 100)}%)` : ''}</span><span className="pill" title={T.stream ? `Quotes received: ${T.stream.quotes}${T.stream.error ? ' · ' + T.stream.error : ''}` : ''}>{app.feed.status}{app.feed.kind === 'schwab' && T.stream ? (T.stream.last ? ` · last tick ${ago(T.stream.last)}` : ' · no ticks yet') : ''}{live() ? ' · LIVE ORDERS' : ''}</span></span>
  </header>;
}

export function setFocus(on: boolean) {
  app.ui.focus = on; bump();
  try { if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); } catch { /* not allowed */ }
}

export function ReplayBar() {
  useApp(); const r = app.ui.replay, e = app.engine; if (!r.on) return null;
  return <div className="rpbar">
    <b>Replay</b>
    <button className="tb" aria-label={r.play ? 'Pause' : 'Play'} onClick={() => (r.play ? e.rpPause() : e.rpPlay())}><Ic n={r.play ? 'pause' : 'play'} s={20} /></button>
    <button className="tb" aria-label="Step forward" onClick={() => { e.rpPause(); e.rpStep(); }}><Ic n="step" s={20} /></button>
    <select value={r.speed} aria-label="Speed" onChange={(ev) => { r.speed = +ev.target.value; if (r.play) e.rpPlay(); else bump(); }}><option value={1}>1 bar/s</option><option value={3}>3 bars/s</option><option value={10}>10 bars/s</option></select>
    <span className="num rks">{r.info}</span>
    <button className="tb" style={{ marginLeft: 'auto' }} onClick={() => e.exitReplay()}>Exit replay</button>
  </div>;
}
