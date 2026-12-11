// Central app state. Components read from `app` and re-render when `bump()` is called.
import { CH, withCx } from './charts';
import { useSyncExternalStore } from 'react';
import { Feed, SimFeed, SchwabFeed } from './feed';
import { IndInst } from './indicators';
import { load, save, uid } from './util';

const subs = new Set<() => void>();
let ver = 0;
export const bump = () => { ver++; subs.forEach((f) => f()); };
export const useApp = () => { useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => ver); return app; };

export const CSDEF = {
  // candles: body / border / wick colours for up and down bars
  up: '#089981', dn: '#f23645', bUp: '#089981', bDn: '#f23645', wUp: '#089981', wDn: '#f23645', border: true, wick: true,
  pline: true, execs: true, countdown: true, ohlc: true, chg: true, ivals: true,
  tzMode: 'local' as 'local' | 'et' | 'utc', eth: true, sbreaks: false,
  bg: '', bg2: '', gridC: '', textC: '', fs: 12, grid: true, vgrid: true, ch: 0, chStyle: 2, chC: '', wm: false, bs: 11,
  slC: '#f23645', tpC: '#089981', enC: '#2962ff', alC: '#ff9800', // stop, target, entry and alert lines
  src: 'sim' as 'sim' | 'schwab', helper: 'http://localhost:8787', live: false,
};
// Colour presets for the Settings dialog ("Template")
export const CS_PRESETS: Record<string, Partial<typeof CSDEF>> = {
  'TradingView': { up: '#089981', dn: '#f23645', bUp: '#089981', bDn: '#f23645', wUp: '#089981', wDn: '#f23645', bg: '', bg2: '', gridC: '', textC: '', border: true, wick: true },
  'Classic teal/red': { up: '#26a69a', dn: '#ef5350', bUp: '#26a69a', bDn: '#ef5350', wUp: '#26a69a', wDn: '#ef5350', bg: '', bg2: '', gridC: '', textC: '' },
  'Midnight': { up: '#2962ff', dn: '#e91e63', bUp: '#2962ff', bDn: '#e91e63', wUp: '#5b7cff', wDn: '#f06292', bg: '#0b0e17', bg2: '#131a2e', gridC: '#1c2233', textC: '#9aa4bf' },
  'Monochrome': { up: '#d1d4dc', dn: '#2a2e39', bUp: '#d1d4dc', bDn: '#787b86', wUp: '#d1d4dc', wDn: '#787b86', bg: '#000000', bg2: '', gridC: '#16181d', textC: '#9598a1' },
  'Light': { up: '#089981', dn: '#f23645', bUp: '#089981', bDn: '#f23645', wUp: '#089981', wDn: '#f23645', bg: '#ffffff', bg2: '', gridC: '#f0f3fa', textC: '#131722' },
};
export type ChartSettings = typeof CSDEF;

export type Modal =
  | null
  | { type: 'indicators' } | { type: 'settings'; inst: IndInst } | { type: 'symbol'; mode: 'switch' | 'add' | 'cmp' }
  | { type: 'alert'; price: number; op?: string; msg?: string } | { type: 'text'; id: string } | { type: 'chart' }
  | { type: 'risk' } | { type: 'position'; id: string } | { type: 'image'; id: string } | { type: 'confirm'; text: string; ok: () => void };

export interface Toast { id: string; text: string }

export const app = {
  feed: null as unknown as Feed,
  cur: load('cur', 'SPX'),
  tf: load('tf', 5),
  ctype: load('ctype', 'candles') as string,
  watch: load('watch', ['SPX', 'SPY', 'QQQ', 'NDX', 'IWM', 'VIX', 'NVDA', 'AAPL', 'TSLA']),
  favs: load('favs', [1, 5, 15, 60]) as number[],
  ctfs: load('ctfs', []) as number[],
  inds: load('inds', [
    { u: uid(), id: 'vol', p: { ma: 20 }, c: {} }, { u: uid(), id: 'vwap', p: { mult: 1, bands: 'off' }, c: {} },
    { u: uid(), id: 'ema', p: { len: 9, src: 'close' }, c: {} }, { u: uid(), id: 'keys', p: { orm: 15 }, c: {} },
    { u: uid(), id: 'rsi', p: { len: 14, ob: 70, os: 30 }, c: {} },
  ]) as IndInst[],
  CS: (() => { const c = { ...CSDEF, ...load('cs', {}) }; if (c.bs === 7) c.bs = 11; return c; })() as ChartSettings,
  ui: {
    panel: load('panel', 'wl') as 'wl' | 'alerts' | 'tree' | 'at', panelOpen: load('panelOpen', true),
    bpTab: load('bpTab', 'pos') as 'pos' | 'chain' | 'graph' | 'jr' | 'log' | 'orders' | 'ed', edId: load('edId', '') as string, bpSize: load('bpSize', 'normal') as 'min' | 'normal' | 'max', bpH: Math.min(load('bpH', 220), Math.round(innerHeight * 0.3)),
    view: 'chart' as string, focus: false, penOpen: false, modal: null as Modal, ex: 0,
    ticket: null as null | { k: number; cp: 'C' | 'P'; ex: number; side: 'b' | 's'; lim: string; qty: number },
    toasts: [] as Toast[], hint: '', replay: { pick: false, on: false, play: false, speed: 1, info: '' },
    sc: { mode: 0, auto: true },
  },
  engine: null as any,
};

export const persistUi = () => { const u = app.ui; save('panel', u.panel); save('panelOpen', u.panelOpen); save('bpTab', u.bpTab); save('bpSize', u.bpSize); save('bpH', u.bpH); };
export const saveCS = () => save('cs', app.CS);
export const persistInds = () => save('inds' + ((app as any).sfx || ''), app.inds.map(({ u, id, p, c, st, fill, hide }) => ({ u, id, p, c, st, fill, hide })));

export function toast(text: string) {
  const t = { id: uid(), text }; app.ui.toasts = [...app.ui.toasts.slice(-2), t]; bump();
  setTimeout(() => { app.ui.toasts = app.ui.toasts.filter((x) => x !== t); bump(); }, 2800);
}

export function makeFeed() {
  app.feed?.close();
  app.feed = app.CS.src === 'schwab' ? new SchwabFeed(app.CS.helper.replace(/\/$/, ''), (fit?: boolean, sym?: string) => { for (const c of CH.list) if (c) withCx(c.cx, () => { if (!sym || c.e.uses(sym)) c.e.reload(!!fit && sym === app.cur); }); bump(); }) : new SimFeed();
  for (const s of new Set([...app.watch, app.cur, 'SPX', 'SPY'])) app.feed.ensure(s);
}
