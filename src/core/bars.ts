// Bars, timeframes and US market sessions.
// Bar times are seconds shifted to the viewer's wall clock (Lightweight Charts shows times as UTC).
export interface Bar { time: number; open: number; high: number; low: number; close: number; volume: number }

export const tz = -new Date().getTimezoneOffset() * 60;
export const toChartTime = (epochMs: number) => Math.floor(epochMs / 1000) + tz;
export const nowMinute = () => Math.floor(Date.now() / 60000) * 60 + tz;

export function agg(m1: Bar[], n: number): Bar[] {
  const out: Bar[] = [];
  for (const b of m1) {
    const t = Math.floor(b.time / (n * 60)) * n * 60, l = out[out.length - 1];
    if (l && l.time === t) { l.high = Math.max(l.high, b.high); l.low = Math.min(l.low, b.low); l.close = b.close; l.volume += b.volume; }
    else out.push({ time: t, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume });
  }
  return out;
}

export function heikin(a: Bar[]): Bar[] {
  let po: number | undefined, pc = 0;
  return a.map((b) => {
    const c = (b.open + b.high + b.low + b.close) / 4, o = po === undefined ? (b.open + b.close) / 2 : (po + pc) / 2;
    po = o; pc = c;
    return { time: b.time, open: o, high: Math.max(b.high, o, c), low: Math.min(b.low, o, c), close: c, volume: b.volume };
  });
}

// New York session helpers (standard time). d = day number, m = minutes since midnight.
export const et = (t: number) => { const s = t - tz - 5 * 3600; return { d: Math.floor(s / 86400), m: Math.floor((((s % 86400) + 86400) % 86400) / 60) }; };
export const sid = (t: number) => Math.floor((t - tz - 5 * 3600 - 570 * 60) / 86400);
export const rthOnly = (b: Bar) => { const m = et(b.time).m; return m >= 570 && m < 960; };

export const tfLabel = (n: number) => (n % 1440 === 0 ? n / 1440 + 'D' : n % 60 === 0 ? n / 60 + 'h' : n + 'm');
export function parseTf(str: string): number | null {
  const m = /^(\d{1,4})\s*([mhd]?)$/i.exec(String(str).trim());
  if (!m) return null;
  const n = +m[1] * ({ '': 1, m: 1, h: 60, d: 1440 } as Record<string, number>)[m[2].toLowerCase()];
  return n >= 1 && n <= 1440 ? n : null;
}
export const BASE_TFS = [1, 2, 3, 5, 10, 15, 30, 45, 60, 120, 240, 1440];
