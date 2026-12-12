import { startUpdateChecks } from './core/update';
import { startBotFeedPolling } from './core/botfeed';
import { CH, eachChart } from './core/charts';
import { Guard } from './components/Guard';
import { useEffect } from 'react';
import { app, bump, toast, useApp } from './core/app';
import { checkAlerts } from './core/alerts';
import { refreshChain } from './core/options';
import { flatten, riskTick, scalp, sellLast, syncAccount, syncJournal, T } from './core/trading';
import { TD } from './chart/drawings';
import { ChartView } from './components/ChartView';
import { Dialogs } from './components/Dialogs';
import { LeftToolbar } from './components/LeftToolbar';
import { closeMenu, MenuHost, menuOpen } from './components/Menu';
import { BottomPanel, MobileNav, RightPanel, RightStrip } from './components/Panels';
import { ReplayBar, setFocus, TopBar } from './components/TopBar';
import { Ticket } from './components/Ticket';

function Charts() {
  useApp(); const L = CH.layout, n = typeof innerWidth !== 'undefined' && innerWidth < 900 ? 1 : L.n;
  return <div className={'charts ' + (L.dir === 'v' ? 'v' : 'h')}>{Array.from({ length: n }, (_, i) => <ChartView key={i} idx={i} />)}</div>;
}
export default function App() {
  useApp();
  useEffect(() => {
    // one heartbeat a second: prices, chart, stops/targets, alerts, UI
    const id = setInterval(() => {
      app.feed.step(); eachChart((e) => e.tick()); riskTick(app.engine?.draggingPos); checkAlerts();
      if (app.ui.bpTab === 'chain') refreshChain(app.ui.ex);
      syncJournal(); syncAccount();
      // keep real option quotes fresh for the hotkey expiry and every open position
      if (app.feed.kind === 'schwab') { refreshChain(T.sx.ex); if (T.at) refreshChain(T.at.ex); for (const p of T.pos) refreshChain(p.ex); }
      bump();
    }, 1000);
    startUpdateChecks();
    startBotFeedPolling();
    const onFs = () => { if (!document.fullscreenElement && app.ui.focus) setFocus(false); };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('keydown', onKey);
    return () => { clearInterval(id); document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('keydown', onKey); };
  }, []);
  const ui = app.ui, narrow = typeof innerWidth !== 'undefined' && innerWidth < 900;
  return <div className={'app' + (ui.focus ? ' focus' : '')} data-view={ui.view}>
    <TopBar />
    <ReplayBar />
    <div className={'body' + (ui.panelOpen ? '' : ' nopanel')}>
      <LeftToolbar />
      <div className="center">
        <Charts />
        <Guard name="Bottom panel"><BottomPanel /></Guard>
      </div>
      {(!narrow || ui.view === 'wl' || ui.view === 'alerts' || ui.view === 'tree' || ui.view === 'at') && (ui.panelOpen || narrow) && !ui.focus && <Guard name="Side panel"><RightPanel /></Guard>}
      {!narrow && !ui.focus && <RightStrip />}
    </div>
    <MobileNav />
    <Guard name="Order ticket"><Ticket /></Guard>
    <Guard key={ui.modal?.type || 'none'} name="This window" modal><Dialogs /></Guard>
    <Guard name="Menu"><MenuHost /></Guard>
    <div className="toasts" role="status">{ui.toasts.map((t) => <div key={t.id} className="toast">{t.text}</div>)}</div>
  </div>;
}

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement; if (t.matches('input,select,textarea')) return;
  const k = e.key.toLowerCase(), en = app.engine, ui = app.ui, modal = !!ui.modal || !!ui.ticket;
  if (e.key === 'Escape' && menuOpen) { closeMenu(); return; }
  if (e.key === 'Escape') { closeMenu(); if (ui.focus) setFocus(false); ui.modal = null; ui.ticket = null; en?.setTool('cursor'); en?.setSel(null); bump(); return; }
  if (modal || !en) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && en.sel) { e.preventDefault(); en.delSel(); }
  if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); en.undo(); }
  if ((e.metaKey || e.ctrlKey) && k === 'c' && en.sel) { en.clip = JSON.parse(JSON.stringify(en.sel)); toast('Drawing copied. Ctrl+V pastes it.'); }
  if ((e.metaKey || e.ctrlKey) && k === 'v' && en.clip) { e.preventDefault(); en.dupe(en.clip); }
  if (e.key === 'Enter' && en.tool !== 'cursor' && TD[en.tool][2] === -1) { e.preventDefault(); en.finish(); }
  if (e.altKey) {
    const m: Record<string, string> = { t: 'trend', h: 'hline', j: 'ray', v: 'vline', f: 'fib', c: 'cross', p: 'path' }; const tool = m[e.code.replace('Key', '').toLowerCase()];
    if (tool) { e.preventDefault(); en.setTool(tool); }
    if (e.code === 'KeyR') { e.preventDefault(); en.reset(); }
    if (e.code === 'KeyA') { e.preventDefault(); ui.modal = { type: 'alert', price: app.feed.S[app.cur]?.px || 0 }; bump(); }
  }
  if (e.key === '/') { e.preventDefault(); ui.modal = { type: 'indicators' }; bump(); }
  if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) { if (k === 'c') { e.preventDefault(); scalp('C'); } if (k === 'p') { e.preventDefault(); scalp('P'); } if (k === 'x') { e.preventDefault(); flatten(); } if (k === 's') { e.preventDefault(); sellLast(); } if (k === 'f') { e.preventDefault(); setFocus(!ui.focus); } }
  if (/^[0-9]$/.test(e.key) && !e.altKey && !e.metaKey && !e.ctrlKey) { e.preventDefault(); (window as any).__openTfq?.(e.key); }
}
