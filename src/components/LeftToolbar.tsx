import { app, bump, useApp } from '../core/app';
import { load, save } from '../core/util';
import { GROUPS, TD } from '../chart/drawings';
import { Ic } from './Icons';
import { closeMenu, openMenu } from './Menu';

const gsel: Record<string, string> = load('gsel', {});
for (const [g, , ks] of GROUPS) if (!gsel[g]) gsel[g] = ks[0];
// Favorite drawing tools: star them in any tool menu; they appear in a floating bar on the chart, like TradingView
export const fav = { list: load('favs', ['trend', 'hline', 'rect', 'fib', 'text']) as string[], show: load('favShow', true) as boolean, x: load('favX', 430), y: load('favY', 50) };
const saveFav = () => { save('favs', fav.list); save('favShow', fav.show); save('favX', fav.x); save('favY', fav.y); };
const toggleFav = (t: string) => { fav.list = fav.list.includes(t) ? fav.list.filter((x) => x !== t) : [...fav.list, t]; if (fav.list.length) fav.show = true; saveFav(); bump(); };

export function FavBar() {
  useApp(); const e = app.engine; if (!e || !fav.show || !fav.list.length || innerWidth < 900) return null;
  const drag = (ev: React.PointerEvent) => {
    const el = (ev.currentTarget as HTMLElement).parentElement!, box = el.parentElement!.getBoundingClientRect(), x0 = ev.clientX - fav.x, y0 = ev.clientY - fav.y;
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    const mv = (m: PointerEvent) => { fav.x = Math.max(0, Math.min(box.width - el.offsetWidth, m.clientX - x0)); fav.y = Math.max(0, Math.min(box.height - el.offsetHeight, m.clientY - y0)); el.style.left = fav.x + 'px'; el.style.top = fav.y + 'px'; };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); saveFav(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  return <div className="favbar" style={{ left: fav.x, top: fav.y }} role="toolbar" aria-label="Favorite drawing tools">
    <span className="favgrip" onPointerDown={drag} title="Drag" aria-hidden="true">⋮⋮</span>
    {fav.list.filter((t) => TD[t]).map((t) => <button key={t} className="ib sm" title={TD[t][0]} aria-label={TD[t][0]} aria-pressed={e.tool === t} onClick={() => e.setTool(e.tool === t ? 'cursor' : t)}><Ic n={TD[t][1]} s={20} /></button>)}
  </div>;
}

export function LeftToolbar() {
  useApp(); const e = app.engine; if (!e) return <nav className={'lt' + (app.ui.penOpen ? ' show' : '')} />;
  const pick = (k: string) => { e.setTool(k); if (innerWidth < 900) { app.ui.penOpen = false; bump(); } };
  return <nav className={'lt' + (app.ui.penOpen ? ' show' : '')} aria-label="Drawing tools">
    <button className="ib" title="Cross" aria-label="Cross" aria-pressed={e.tool === 'cursor'} onClick={() => e.setTool('cursor')}><Ic n="cursor" /></button>
    {GROUPS.map(([g, l, ks]) => {
      const active = ks.includes(e.tool), k = active ? e.tool : gsel[g];
      return <button key={g} className="ib grp" data-menubtn title={l} aria-label={l} aria-pressed={active}
        onClick={(ev) => { if (active) { e.setTool('cursor'); return; } openMenu(ev.currentTarget, () => ks.map((t) => <div key={t} className="mrow"><button aria-pressed={t === e.tool} onClick={() => { gsel[g] = t; save('gsel', gsel); closeMenu(); pick(t); }}><Ic n={TD[t][1]} s={20} />{TD[t][0]}</button><button className={'star' + (fav.list.includes(t) ? ' on' : '')} aria-label={(fav.list.includes(t) ? 'Remove from' : 'Add to') + ' favorites'} title="Favorite" onClick={(x) => { x.stopPropagation(); toggleFav(t); x.currentTarget.classList.toggle('on'); }}>★</button></div>), true); }}>
        <Ic n={TD[k][1]} /><i />
      </button>;
    })}
    <span className="hs" />
    <button className="ib" title="Show favorite tools bar" aria-label="Favorites bar" aria-pressed={fav.show} onClick={() => { fav.show = !fav.show; saveFav(); bump(); }}><span className="favic">★</span></button>
    <button className="ib" title="Magnet: snap to OHLC" aria-label="Magnet" aria-pressed={e.magnet} onClick={() => { e.magnet = !e.magnet; bump(); }}><Ic n="magnet" /></button>
    <button className="ib" title="Lock all drawings" aria-label="Lock all drawings" aria-pressed={e.lockD} onClick={() => { e.lockD = !e.lockD; bump(); }}><Ic n="lock" /></button>
    <button className="ib" title="Hide all drawings" aria-label="Hide all drawings" aria-pressed={e.hideD} onClick={() => { e.hideD = !e.hideD; e.setSel(null); e.renderAvwaps(); bump(); }}><Ic n="eye" /></button>
    <button className="ib" title="Object tree" aria-label="Object tree" onClick={() => { app.ui.panel = 'tree'; app.ui.panelOpen = true; app.ui.penOpen = false; if (innerWidth < 900) app.ui.view = 'tree'; bump(); }}><Ic n="tree" /></button>
    <button className="ib" title="Undo (Ctrl+Z)" aria-label="Undo" onClick={() => e.undo()}><Ic n="undo" /></button>
    <button className="ib" title="Remove all drawings" aria-label="Remove all drawings" onClick={() => e.clearAll()}><Ic n="trash" /></button>
  </nav>;
}
