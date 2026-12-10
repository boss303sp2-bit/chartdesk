import { app, bump, useApp } from '../core/app';
import { load, save } from '../core/util';
import { GROUPS, TD } from '../chart/drawings';
import { Ic } from './Icons';
import { closeMenu, openMenu } from './Menu';

const gsel: Record<string, string> = load('gsel', {});
for (const [g, , ks] of GROUPS) if (!gsel[g]) gsel[g] = ks[0];

export function LeftToolbar() {
  useApp(); const e = app.engine; if (!e) return <nav className={'lt' + (app.ui.penOpen ? ' show' : '')} />;
  const pick = (k: string) => { e.setTool(k); if (innerWidth < 900) { app.ui.penOpen = false; bump(); } };
  return <nav className={'lt' + (app.ui.penOpen ? ' show' : '')} aria-label="Drawing tools">
    <button className="ib" title="Cross" aria-label="Cross" aria-pressed={e.tool === 'cursor'} onClick={() => e.setTool('cursor')}><Ic n="cursor" /></button>
    {GROUPS.map(([g, l, ks]) => {
      const active = ks.includes(e.tool), k = active ? e.tool : gsel[g];
      return <button key={g} className="ib grp" data-menubtn title={l} aria-label={l} aria-pressed={active}
        onClick={(ev) => { if (active) { e.setTool('cursor'); return; } openMenu(ev.currentTarget, () => ks.map((t) => <button key={t} aria-pressed={t === e.tool} onClick={() => { gsel[g] = t; save('gsel', gsel); closeMenu(); pick(t); }}><Ic n={TD[t][1]} s={20} />{TD[t][0]}</button>), true); }}>
        <Ic n={TD[k][1]} /><i />
      </button>;
    })}
    <span className="hs" />
    <button className="ib" title="Magnet: snap to OHLC" aria-label="Magnet" aria-pressed={e.magnet} onClick={() => { e.magnet = !e.magnet; bump(); }}><Ic n="magnet" /></button>
    <button className="ib" title="Lock all drawings" aria-label="Lock all drawings" aria-pressed={e.lockD} onClick={() => { e.lockD = !e.lockD; bump(); }}><Ic n="lock" /></button>
    <button className="ib" title="Hide all drawings" aria-label="Hide all drawings" aria-pressed={e.hideD} onClick={() => { e.hideD = !e.hideD; e.setSel(null); e.renderAvwaps(); bump(); }}><Ic n="eye" /></button>
    <button className="ib" title="Object tree" aria-label="Object tree" onClick={() => { app.ui.panel = 'tree'; app.ui.panelOpen = true; app.ui.penOpen = false; if (innerWidth < 900) app.ui.view = 'tree'; bump(); }}><Ic n="tree" /></button>
    <button className="ib" title="Undo (Ctrl+Z)" aria-label="Undo" onClick={() => e.undo()}><Ic n="undo" /></button>
    <button className="ib" title="Remove all drawings" aria-label="Remove all drawings" onClick={() => e.clearAll()}><Ic n="trash" /></button>
  </nav>;
}
