// ChartDesk Script: indicators written in JavaScript with a small TradingView-like API.
// A script runs over all bars each time the chart updates and returns plots, lines, boxes, labels and a table.
import { app, bump, toast } from './app';
import { agg, Bar, rthOnly, tz } from './bars';
import { beep, load, save, uid } from './util';
import { BUILTINS } from './builtins';

export interface InputDef { key: string; type: 'int' | 'float' | 'bool' | 'color' | 'text' | 'choice'; def: any; label?: string; group?: string; options?: string[]; min?: number; max?: number; step?: number; area?: boolean }
export interface SLine { kind: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; width: number; style: string; extend: string; hidden?: boolean }
export interface SBox { kind: 'box'; x1: number; top: number; x2: number; bottom: number; fill: string; border: string; borderWidth: number; extend: string; hidden?: boolean }
export interface SLabel { kind: 'label'; x: number; y: number; text: string; color: string; bg: string; size: number; style: string; hidden?: boolean }
export interface SHline { kind: 'hline'; y: number; color: string; width: number; style: string; title: string; axis: boolean; hidden?: boolean }
export interface SPlot { name: string; values: (number | null)[]; color: string; width: number; style: string; pane: boolean }
export interface STable { pos: string; rows: string[][]; color: string; bg: string; border: string; colors?: (string | null)[][] }
export interface Out { plots: SPlot[]; objs: (SLine | SBox | SLabel | SHline)[]; table: STable | null; ms: number }

export interface ScriptDoc { id: string; name: string; src: string; builtin?: boolean }
export interface ScriptInst { u: string; sid: string; p: Record<string, any>; hide?: boolean; defs?: InputDef[]; out?: Out; err?: string; _s?: Record<string, any>; _pane?: any; _ran?: number; _key?: string; _alerts?: Record<string, number> }

// ---- library (saved scripts) and the scripts on the chart ----
const saved: ScriptDoc[] = load('scripts', []);
for (const b of BUILTINS) if (!saved.some((s) => s.id === b.id)) saved.push({ ...b, builtin: true });
export const S = { lib: saved, on: load('sinst', []) as ScriptInst[] };
export const saveLib = () => save('scripts', S.lib);
export const saveOn = () => save('sinst' + ((app as any).sfx || ''), S.on.map(({ u, sid, p, hide }) => ({ u, sid, p, hide })));
export const docOf = (i: ScriptInst) => S.lib.find((d) => d.id === i.sid);
export const nameOf = (src: string) => (/^\s*\/\/\s*@name\s+(.+)$/m.exec(src)?.[1] || 'Untitled').trim();
export function newDoc(src = TEMPLATE): ScriptDoc { const d = { id: uid(), name: nameOf(src), src }; S.lib.push(d); saveLib(); return d; }
export function addToChart(d: ScriptDoc) { const i: ScriptInst = { u: uid(), sid: d.id, p: {} }; S.on.push(i); saveOn(); app.engine?.renderScripts(true); bump(); return i; }
export const BUILTIN_IDS = BUILTINS.map((b) => b.id);
export const restoreBuiltin = (d: ScriptDoc) => { const b = BUILTINS.find((x) => x.id === d.id); if (b) { d.src = b.src; d.name = b.name; saveLib(); } };

export const TEMPLATE = `// @name My script
// Runs over every bar each time the chart updates. Arrays: open, high, low, close, volume, time.
const len = input.int('len', 20, { label: 'Length', min: 1 });
const col = input.color('col', '#2962ff', { label: 'Colour' });

plot('MA', ta.sma(close, len), { color: col, width: 2 });

// Lines, boxes and labels use bar times (time[i]) and prices:
// hline(close[n - 1], { color: '#f23645', title: 'Last' });
// box(time[n - 20], high[n - 1], time[n - 1], low[n - 1], { fill: 'rgba(41,98,255,.1)' });
// label(time[n - 1], high[n - 1], 'Hi', { style: 'down' });
`;

// ---- helpers available to scripts ----
type A = (number | null)[];
const num = (v: any) => (v == null || Number.isNaN(v) ? null : v);
const ta = {
  sma(a: A, n: number): A { const o: A = []; let s = 0, c = 0; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v != null) { s += v; c++; } const w = i - n >= 0 ? a[i - n] : null; if (i >= n && w != null) { s -= w; c--; } o.push(i >= n - 1 && c === n ? s / n : null); } return o; },
  ema(a: A, n: number): A { const k = 2 / (n + 1), o: A = []; let e: number | null = null, s = 0, c = 0; for (const v of a) { if (v == null) { o.push(e); continue; } if (e == null) { s += v; c++; if (c === n) e = s / n; o.push(e); } else { e = v * k + e * (1 - k); o.push(e); } } return o; },
  rma(a: A, n: number): A { const o: A = []; let e: number | null = null, s = 0, c = 0; for (const v of a) { if (v == null) { o.push(e); continue; } if (e == null) { s += v; c++; if (c === n) e = s / n; } else e = (e * (n - 1) + v) / n; o.push(e); } return o; },
  highest(a: A, n: number): A { return a.map((_, i) => { let m = -Infinity; for (let j = Math.max(0, i - n + 1); j <= i; j++) if (a[j] != null && (a[j] as number) > m) m = a[j] as number; return m === -Infinity ? null : m; }); },
  lowest(a: A, n: number): A { return a.map((_, i) => { let m = Infinity; for (let j = Math.max(0, i - n + 1); j <= i; j++) if (a[j] != null && (a[j] as number) < m) m = a[j] as number; return m === Infinity ? null : m; }); },
  stdev(a: A, n: number): A { const m = ta.sma(a, n); return a.map((_, i) => { if (m[i] == null) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += ((a[j] as number) - (m[i] as number)) ** 2; return Math.sqrt(s / n); }); },
  tr(h: A, l: A, c: A): A { return h.map((x, i) => (x == null || l[i] == null ? null : i && c[i - 1] != null ? Math.max((x as number) - (l[i] as number), Math.abs((x as number) - (c[i - 1] as number)), Math.abs((l[i] as number) - (c[i - 1] as number))) : (x as number) - (l[i] as number))); },
  atr(h: A, l: A, c: A, n: number): A { return ta.rma(ta.tr(h, l, c), n); },
  crossover: (a: A, b: A | number, i: number) => { const bv = (k: number) => (typeof b === 'number' ? b : b[k]); return i > 0 && a[i - 1] != null && a[i] != null && bv(i - 1) != null && (a[i - 1] as number) <= (bv(i - 1) as number) && (a[i] as number) > (bv(i) as number); },
  crossunder: (a: A, b: A | number, i: number) => { const bv = (k: number) => (typeof b === 'number' ? b : b[k]); return i > 0 && a[i - 1] != null && a[i] != null && bv(i - 1) != null && (a[i - 1] as number) >= (bv(i - 1) as number) && (a[i] as number) < (bv(i) as number); },
};
const color = { rgba: (r: number, g: number, b: number, a = 1) => `rgba(${r},${g},${b},${a})`, alpha: (c: string, a: number) => { const m = /^#([0-9a-f]{6})/i.exec(c); if (!m) return c; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; } };

// New York clock for a chart time (chart times are your local wall-clock seconds). Pure arithmetic, cached DST per year: fast enough for every bar.
const dstCache = new Map<number, [number, number]>();
function nyOff(utc: number) {
  const y = 1970 + Math.floor(utc / 31556952); let r = dstCache.get(y);
  if (!r) { const mar1 = Date.UTC(y, 2, 1) / 1000, nov1 = Date.UTC(y, 10, 1) / 1000, dow = (s: number) => (Math.floor(s / 86400) + 4) % 7;
    r = [mar1 + ((7 - dow(mar1)) % 7 + 7) * 86400 + 7 * 3600, nov1 + ((7 - dow(nov1)) % 7) * 86400 + 6 * 3600]; dstCache.set(y, r); }
  return utc >= r[0] && utc < r[1] ? -4 * 3600 : -5 * 3600;
}
const utcOf = (t: number) => t - tz;
function nyTime(t: number) { const u = utcOf(t), off = nyOff(u), s = u + off, day = Math.floor(s / 86400), sod = s - day * 86400; return { h: Math.floor(sod / 3600), m: Math.floor((sod % 3600) / 60), dow: (day + 4) % 7, day, off, utc: u }; }

// Daily bars for the symbol: Schwab daily history plus days built from the minute bars
function dailyBars(sym: string): Bar[] {
  const s = app.feed.ensure(sym); app.feed.deep?.(sym, 'day');
  const recent = agg(app.CS.eth ? s.m1 : s.m1.filter(rthOnly), 1440), cut = recent.length ? recent[0].time : Infinity;
  return [...(s.d1 || []).filter((b) => b.time < cut), ...recent];
}

const compiled = new Map<string, Function>();
export function run(inst: ScriptInst, bars: Bar[], sym: string, tfMin: number) {
  const d = docOf(inst); if (!d) { inst.err = 'Script was deleted.'; return; }
  const out: Out = { plots: [], objs: [], table: null, ms: 0 }, defs: InputDef[] = [], t0 = performance.now();
  const val = (def: InputDef) => { defs.push(def); const v = inst.p[def.key]; return v === undefined ? def.def : v; };
  const input = {
    int: (key: string, def: number, o: any = {}) => Math.round(+val({ key, type: 'int', def, ...o })),
    float: (key: string, def: number, o: any = {}) => +val({ key, type: 'float', def, ...o }),
    bool: (key: string, def: boolean, o: any = {}) => !!val({ key, type: 'bool', def, ...o }),
    color: (key: string, def: string, o: any = {}) => String(val({ key, type: 'color', def, ...o })),
    text: (key: string, def: string, o: any = {}) => String(val({ key, type: 'text', def, ...o })),
    choice: (key: string, options: string[], def: string, o: any = {}) => { const v = val({ key, type: 'choice', def, options, ...o }); return options.includes(v) ? v : def; },
  };
  const tf = tfMin * 60, last = bars[bars.length - 1];
  const api: Record<string, any> = {
    bars, n: bars.length, tf, symbol: sym,
    time: bars.map((b) => b.time), open: bars.map((b) => b.open), high: bars.map((b) => b.high), low: bars.map((b) => b.low), close: bars.map((b) => b.close), volume: bars.map((b) => b.volume),
    get daily() { return dailyBars(sym); },
    input, ta, color, nyTime, utc: utcOf, na: null, isNa: (v: any) => num(v) == null,
    future: (k: number) => (last ? last.time + k * tf : 0),
    plot: (name: string, values: A, o: any = {}) => { out.plots.push({ name, values: values.map(num), color: o.color ?? '#2962ff', width: o.width || 1, style: o.style || 'line', pane: !!o.pane }); },
    line: (x1: number, y1: number, x2: number, y2: number, o: any = {}) => { const l: SLine = { kind: 'line', x1, y1, x2, y2, color: o.color ?? '#2962ff', width: o.width ?? 1, style: o.style || 'solid', extend: o.extend || 'none' }; out.objs.push(l); return l; },
    hline: (y: number, o: any = {}) => { const l: SHline = { kind: 'hline', y, color: o.color ?? '#2962ff', width: o.width ?? 1, style: o.style || 'solid', title: o.title || '', axis: o.axis !== false }; out.objs.push(l); return l; },
    box: (x1: number, top: number, x2: number, bottom: number, o: any = {}) => { const b: SBox = { kind: 'box', x1, top, x2, bottom, fill: o.fill ?? 'rgba(41,98,255,.15)', border: o.border === undefined ? 'none' : o.border, borderWidth: o.borderWidth ?? 1, extend: o.extend || 'none' }; out.objs.push(b); return b; },
    label: (x: number, y: number, text: string, o: any = {}) => { const l: SLabel = { kind: 'label', x, y, text: String(text), color: o.color ?? '#787b86', bg: o.bg || '', size: o.size || 11, style: o.style || 'none' }; out.objs.push(l); return l; },
    table: (rows: string[][], o: any = {}) => { out.table = { pos: o.pos || 'top_right', rows, color: o.color ?? '', bg: o.bg ?? '', border: o.border ?? '', colors: o.colors }; },
    alert: (key: string, msg: string) => { if (!last) return; inst._alerts = inst._alerts || {}; if (inst._alerts[key] === last.time) return; const first = inst._alerts[key] === undefined && !inst._ran; inst._alerts[key] = last.time; if (!first) { toast(`${d.name}: ${msg}`); beep(); } },
  };
  try {
    let fn = compiled.get(d.src);
    if (!fn) { const names = Object.keys(api); fn = new Function('__api', `"use strict"; const {${names.join(',')}} = __api;\n${d.src}`); compiled.set(d.src, fn); if (compiled.size > 30) compiled.delete(compiled.keys().next().value as string); }
    fn(api); inst.err = undefined;
  } catch (e: any) { inst.err = String(e?.message || e); }
  out.ms = performance.now() - t0; inst.out = out; inst.defs = defs; inst._ran = Date.now();
}
