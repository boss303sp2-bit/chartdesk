// Indicator library. Each calc returns arrays aligned to the bars (null where there is no value).
import { Bar, et, sid } from './bars';

type Arr = (number | null)[];
export const sma = (a: number[], n: number): Arr => { let s = 0; return a.map((v, i) => { s += v; if (i >= n) s -= a[i - n]; return i >= n - 1 ? s / n : null; }); };
export const ema = (a: Arr, n: number): Arr => { const k = 2 / (n + 1); let e: number | null = null; return a.map((v) => (v == null ? null : (e = e == null ? v : v * k + e * (1 - k)))); };
const rma = (a: number[], n: number): Arr => { let r: number | null = null, s = 0, c = 0; return a.map((v) => { if (r == null) { s += v; c++; if (c === n) r = s / n; return r; } r = (r * (n - 1) + v) / n; return r; }); };
const stdev = (a: number[], n: number, m: Arr): Arr => a.map((_, i) => { if (i < n - 1) return null; let q = 0; for (let j = i - n + 1; j <= i; j++) q += (a[j] - (m[i] as number)) ** 2; return Math.sqrt(q / n); });

interface Day { h: number | null; l: number | null; c: number | null }
export function dayLevels(b: Bar[]): (Day | null)[] {
  const out: (Day | null)[] = []; let cd: number | null = null, cur: Day | null = null, prev: Day | null = null;
  for (const x of b) {
    const e = et(x.time);
    if (e.d !== cd) { if (cur && cur.h != null) prev = cur; cd = e.d; cur = { h: null, l: null, c: null }; }
    if (e.m >= 570 && e.m < 960) { cur!.h = cur!.h == null ? x.high : Math.max(cur!.h, x.high); cur!.l = cur!.l == null ? x.low : Math.min(cur!.l, x.low); cur!.c = x.close; }
    out.push(prev);
  }
  return out;
}

export interface IndDef {
  name: string; short?: string; cat: string; ov?: boolean; step?: boolean; vol?: boolean; titles?: boolean; canvas?: boolean;
  p: Record<string, any>; lines: Record<string, [string, string]>; fill?: [string, string, string]; levels?: (p: any) => number[];
  calc: (b: Bar[], p: any) => Record<string, Arr>;
}
export interface LineStyle { w?: number; s?: number; v?: boolean }
export interface IndInst { u: string; id: string; p: Record<string, any>; c: Record<string, string>; st?: Record<string, LineStyle>; fill?: string; hide?: boolean; _s?: any; _pane?: any; _d?: Record<string, Arr> }

export const IND: Record<string, IndDef> = {
  sma: { name: 'Moving Average', short: 'MA', cat: 'Trend', ov: true, p: { len: 20, src: 'close' }, lines: { ma: ['MA', '#2962ff'] }, calc: (b, p) => ({ ma: sma(b.map((x) => x[p.src]), p.len) }) },
  ema: { name: 'Moving Average Exponential', short: 'EMA', cat: 'Trend', ov: true, p: { len: 9, src: 'close' }, lines: { ma: ['EMA', '#ff9800'] }, calc: (b, p) => ({ ma: ema(b.map((x) => x[p.src]), p.len) }) },
  vwap: { name: 'VWAP', cat: 'Volume', ov: true, p: { anchor: 'Session', vsrc: 'hlc3', bands: 'off', mult: 1 }, lines: { v: ['VWAP', '#2962ff'], u: ['Upper band', '#4caf50'], l: ['Lower band', '#4caf50'] }, fill: ['u', 'l', 'rgba(76,175,80,0.1)'], calc: (b, p) => {
    let s: number | null = null, pv = 0, v = 0, q = 0; const o = { v: [] as Arr, u: [] as Arr, l: [] as Arr };
    const per = (t: number) => { const id = sid(t); if (p.anchor === 'Week') return Math.floor((id + 3) / 7); if (p.anchor === 'Month') { const d = new Date(id * 86400000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); } return id; };
    for (const x of b) {
      const id = per(x.time); if (id !== s) { s = id; pv = v = q = 0; }
      const tp = p.vsrc === 'close' ? x.close : p.vsrc === 'hl2' ? (x.high + x.low) / 2 : p.vsrc === 'ohlc4' ? (x.open + x.high + x.low + x.close) / 4 : (x.high + x.low + x.close) / 3; pv += tp * x.volume; v += x.volume; q += tp * tp * x.volume;
      const w = v ? pv / v : tp, sd = Math.sqrt(Math.max(0, (v ? q / v : 0) - w * w));
      o.v.push(w); o.u.push(p.bands === 'on' ? w + sd * p.mult : null); o.l.push(p.bands === 'on' ? w - sd * p.mult : null);
    }
    return o;
  } },
  bb: { name: 'Bollinger Bands', short: 'BB', cat: 'Volatility', ov: true, p: { len: 20, mult: 2 }, lines: { m: ['Basis', '#ff6d00'], u: ['Upper', '#2962ff'], l: ['Lower', '#2962ff'] }, fill: ['u', 'l', 'rgba(41,98,255,0.06)'], calc: (b, p) => {
    const c = b.map((x) => x.close), m = sma(c, p.len), sd = stdev(c, p.len, m);
    return { m, u: m.map((v, i) => (v == null ? null : v + p.mult * (sd[i] as number))), l: m.map((v, i) => (v == null ? null : v - p.mult * (sd[i] as number))) };
  } },
  keys: { name: 'Key levels: PDH/PDL, overnight high/low, opening range', short: 'Key levels', cat: 'Levels', ov: true, step: true, titles: true, p: { orm: 15 },
    lines: { pdh: ['PDH', '#089981'], pdl: ['PDL', '#f23645'], onh: ['ONH', '#2962ff'], onl: ['ONL', '#2962ff'], orh: ['ORH', '#ff9800'], orl: ['ORL', '#ff9800'] }, calc: (b, p) => {
      const dl = dayLevels(b), o: Record<string, Arr> = { pdh: [], pdl: [], onh: [], onl: [], orh: [], orl: [] };
      let on = { d: null as number | null, h: null as number | null, l: null as number | null }, or = { ...on };
      b.forEach((x, i) => {
        const e = et(x.time), rth = e.m >= 570 && e.m < 960;
        if (e.m >= 960 || e.m < 570) { const d = e.m >= 960 ? e.d + 1 : e.d; if (on.d !== d) on = { d, h: null, l: null }; on.h = on.h == null ? x.high : Math.max(on.h, x.high); on.l = on.l == null ? x.low : Math.min(on.l, x.low); }
        if (e.m >= 570 && e.m < 570 + p.orm) { if (or.d !== e.d) or = { d: e.d, h: null, l: null }; or.h = or.h == null ? x.high : Math.max(or.h, x.high); or.l = or.l == null ? x.low : Math.min(or.l, x.low); }
        o.pdh.push(dl[i]?.h ?? null); o.pdl.push(dl[i]?.l ?? null);
        o.onh.push(rth && on.d === e.d ? on.h : null); o.onl.push(rth && on.d === e.d ? on.l : null);
        const ok = rth && e.m >= 570 + p.orm && or.d === e.d; o.orh.push(ok ? or.h : null); o.orl.push(ok ? or.l : null);
      });
      return o;
    } },
  piv: { name: 'Pivot Points Standard', short: 'Pivots', cat: 'Levels', ov: true, step: true, p: {}, lines: { p: ['P', '#ff9800'], r1: ['R1', '#f23645'], r2: ['R2', '#f23645'], s1: ['S1', '#089981'], s2: ['S2', '#089981'] }, calc: (b) => {
    const d = dayLevels(b), o: Record<string, Arr> = { p: [], r1: [], r2: [], s1: [], s2: [] };
    for (const x of d) { if (!x) { for (const k in o) o[k].push(null); continue; } const P = (x.h! + x.l! + x.c!) / 3, r = x.h! - x.l!; o.p.push(P); o.r1.push(2 * P - x.l!); o.s1.push(2 * P - x.h!); o.r2.push(P + r); o.s2.push(P - r); }
    return o;
  } },
  vol: { name: 'Volume', short: 'Vol', cat: 'Volume', ov: true, vol: true, p: { ma: 20 }, lines: { v: ['Volume', 'hist'], m: ['Volume MA', '#2962ff'] }, calc: (b, p) => { const v = b.map((x) => x.volume); return { v, m: sma(v, p.ma) }; } },
  vpvr: { name: 'Volume profile, visible range', short: 'VPVR', cat: 'Volume', ov: true, canvas: true, p: { rows: 24, va: 70, width: 25 }, lines: {}, calc: () => ({}) },
  rsi: { name: 'Relative Strength Index', short: 'RSI', cat: 'Momentum', p: { len: 14, ob: 70, os: 30 }, lines: { r: ['RSI', '#7e57c2'] }, levels: (p) => [p.ob, 50, p.os], calc: (b, p) => {
    const g = [0], d = [0];
    for (let i = 1; i < b.length; i++) { const c = b[i].close - b[i - 1].close; g.push(Math.max(c, 0)); d.push(Math.max(-c, 0)); }
    const ag = rma(g, p.len), ad = rma(d, p.len);
    return { r: ag.map((x, i) => (x == null ? null : ad[i] === 0 ? 100 : 100 - 100 / (1 + x / (ad[i] as number)))) };
  } },
  macd: { name: 'MACD', cat: 'Momentum', p: { fast: 12, slow: 26, sig: 9 }, lines: { h: ['Histogram', 'hist'], m: ['MACD', '#2962ff'], s: ['Signal', '#ff6d00'] }, levels: () => [0], calc: (b, p) => {
    const c = b.map((x) => x.close), f = ema(c, p.fast), s = ema(c, p.slow), m = f.map((v, i) => (v as number) - (s[i] as number)), sg = ema(m, p.sig);
    return { m, s: sg, h: m.map((v, i) => (v as number) - (sg[i] as number)) };
  } },
  atr: { name: 'Average True Range', short: 'ATR', cat: 'Volatility', p: { len: 14 }, lines: { a: ['ATR', '#e91e63'] }, calc: (b, p) => ({
    a: rma(b.map((x, i) => (i ? Math.max(x.high - x.low, Math.abs(x.high - b[i - 1].close), Math.abs(x.low - b[i - 1].close)) : x.high - x.low)), p.len),
  }) },
  stoch: { name: 'Stochastic', short: 'Stoch', cat: 'Momentum', p: { k: 14, d: 3, smooth: 3 }, lines: { k: ['%K', '#2962ff'], d: ['%D', '#ff6d00'] }, levels: () => [80, 20], calc: (b, p) => {
    const raw: Arr = b.map((x, i) => { if (i < p.k - 1) return null; let h = -1e18, l = 1e18; for (let j = i - p.k + 1; j <= i; j++) { h = Math.max(h, b[j].high); l = Math.min(l, b[j].low); } return h === l ? 50 : (100 * (x.close - l)) / (h - l); });
    const sm = (a: Arr, n: number): Arr => a.map((_, i) => { if (i < n - 1) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) { if (a[j] == null) return null; s += a[j] as number; } return s / n; });
    const k = sm(raw, p.smooth); return { k, d: sm(k, p.d) };
  } },
};
export const PL: Record<string, string> = { rows: 'Rows', va: 'Value area %', width: 'Width % of chart', orm: 'Opening range minutes', len: 'Length', src: 'Source', mult: 'Band multiplier', bands: 'Bands', anchor: 'Anchor period', vsrc: 'Source',
  ma: 'MA length', ob: 'Overbought', os: 'Oversold', fast: 'Fast length', slow: 'Slow length', sig: 'Signal length', k: '%K length', d: '%D smoothing', smooth: '%K smoothing' };
export const OPTS: Record<string, string[]> = { src: ['close', 'open', 'high', 'low'], bands: ['on', 'off'], anchor: ['Session', 'Week', 'Month'], vsrc: ['hlc3', 'close', 'hl2', 'ohlc4'] };
export const shortName = (i: IndInst) => { const d = IND[i.id], ps = Object.entries(i.p).filter(([k]) => !['bands', 'vsrc', 'mult'].includes(k) || (k === 'mult' && i.id !== 'vwap')).map(([, v]) => v); return (d.short || d.name) + (ps.length ? ' ' + ps.join(' ') : ''); };
