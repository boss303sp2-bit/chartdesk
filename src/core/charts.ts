// Several charts side by side. Each chart has its own symbol, timeframe, chart type, indicators and scripts.
// The app-wide values (app.cur, app.tf, app.ctype, app.inds, scripts on chart) always belong to the ACTIVE chart;
// work for another chart runs inside withCx(), which swaps that chart's values in for the duration.
import { app, bump } from './app';
import { IndInst } from './indicators';
import { S as SCR, ScriptInst } from './script';
import { load, save, uid } from './util';

export interface Cx { sfx: string; cur: string; tf: number; ctype: string; inds: IndInst[]; scripts: ScriptInst[] }
export interface Layout { n: 1 | 2; dir: 'h' | 'v' }
export const CH = { list: [] as ({ e: any; cx: Cx } | undefined)[], layout: load('layout', { n: 1, dir: 'h' }) as Layout, cur: null as Cx | null };

const strip = (l: IndInst[]) => l.map(({ u, id, p, c, st, fill, hide }) => ({ u, id, p, c, st, fill, hide }));
export function cxFor(i: number): Cx {
  if (i === 0) return { sfx: '', cur: app.cur, tf: app.tf, ctype: app.ctype, inds: app.inds, scripts: SCR.on };
  const sfx = '.' + (i + 1);
  return { sfx, cur: load('cur' + sfx, app.cur === 'SPX' ? 'SPY' : 'SPX'), tf: load('tf' + sfx, 15), ctype: load('ctype' + sfx, app.ctype),
    inds: load('inds' + sfx, strip(app.inds).map((x) => ({ ...JSON.parse(JSON.stringify(x)), u: uid() }))), scripts: load('sinst' + sfx, []) };
}
const read = (cx: Cx) => { cx.cur = app.cur; cx.tf = app.tf; cx.ctype = app.ctype; cx.inds = app.inds; cx.scripts = SCR.on; };
const put = (cx: Cx) => { app.cur = cx.cur; app.tf = cx.tf; app.ctype = cx.ctype; app.inds = cx.inds; SCR.on = cx.scripts; (app as any).sfx = cx.sfx; };

// run fn with chart cx's values in the app-wide slots
export function withCx<T>(cx: Cx | undefined, fn: () => T): T {
  if (!cx || !CH.cur || cx === CH.cur) return fn();
  const prev = CH.cur; read(prev); put(cx); CH.cur = cx;
  try { return fn(); } finally { read(cx); put(prev); CH.cur = prev; }
}
export function register(i: number, e: any, cx: Cx) { CH.list[i] = { e, cx }; e.cx = cx; if (!CH.cur) { CH.cur = cx; put(cx); } }
export function unregister(i: number) { const c = CH.list[i]; CH.list[i] = undefined; if (c && CH.cur === c.cx) { const first = CH.list.find(Boolean); if (first) activate(first.e); } }
export function activate(e: any) {
  const c = CH.list.find((x) => x?.e === e); if (!c || CH.cur === c.cx) { app.engine = e; return; }
  if (CH.cur) read(CH.cur); put(c.cx); CH.cur = c.cx; app.engine = e; bump();
}
export const eachChart = (fn: (e: any) => void) => { for (const c of CH.list) if (c) withCx(c.cx, () => fn(c.e)); };
export function setLayout(l: Layout) { CH.layout = l; save('layout', l); bump(); }

// Saved layouts: every chart's symbol, timeframe, type, indicators and scripts, plus the split.
export const savedLayouts = () => load('layouts', {}) as Record<string, any>;
export function saveLayoutAs(name: string) {
  if (CH.cur) read(CH.cur);
  const charts = CH.list.filter(Boolean).map((c) => ({ cur: c!.cx.cur, tf: c!.cx.tf, ctype: c!.cx.ctype, inds: strip(c!.cx.inds), scripts: c!.cx.scripts.map(({ u, sid, p, hide }) => ({ u, sid, p, hide })) }));
  const all = savedLayouts(); all[name] = { layout: CH.layout, charts }; save('layouts', all);
}
export function loadLayout(name: string) {
  const L = savedLayouts()[name]; if (!L) return;
  L.charts.forEach((c: any, i: number) => { const sfx = i ? '.' + (i + 1) : ''; save('cur' + sfx, c.cur); save('tf' + sfx, c.tf); save('ctype' + sfx, c.ctype); save('inds' + sfx, c.inds); save('sinst' + sfx, c.scripts); });
  save('layout', L.layout); location.reload();
}
export function deleteLayout(name: string) { const all = savedLayouts(); delete all[name]; save('layouts', all); bump(); }
