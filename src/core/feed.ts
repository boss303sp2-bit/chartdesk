// Market data. Two interchangeable feeds:
//  - SimFeed: random-walk sample prices (works anywhere, no account)
//  - SchwabFeed: live data from the ChartDesk helper (server/), which talks to the Schwab API
import { Bar, nowMinute, toChartTime } from './bars';

export interface Sym { sym: string; name: string; m1: Bar[]; m30?: Bar[]; d1?: Bar[]; deep?: Record<string, boolean>; px: number; prev: number; last: number; vol?: number; v0?: number; link?: boolean; ready: boolean }
export interface Feed {
  kind: 'sim' | 'schwab';
  S: Record<string, Sym>;
  status: string;
  ensure(sym: string): Sym;
  deep?(sym: string, freq: '30m' | 'day'): void;
  step(): void;
  close(): void;
}

export const INFO: Record<string, [string, number, number, number]> = {
  SPX: ['S&P 500 index', 6850, 0.9, 400], SPY: ['SPDR S&P 500 ETF', 0, 0, 9000], QQQ: ['Invesco QQQ', 612, 0.09, 6000], NDX: ['Nasdaq 100 index', 24800, 3.8, 300],
  IWM: ['iShares Russell 2000', 238, 0.05, 4000], VIX: ['CBOE Volatility index', 15.2, 0.03, 100], NVDA: ['NVIDIA', 182, 0.18, 20000], AAPL: ['Apple', 268, 0.13, 8000],
  TSLA: ['Tesla', 415, 0.6, 12000], MSFT: ['Microsoft', 505, 0.2, 6000], AMZN: ['Amazon', 228, 0.15, 7000], META: ['Meta Platforms', 745, 0.4, 4000],
  '/ES': ['E-mini S&P 500 futures', 6875, 0.9, 3000], '/NQ': ['E-mini Nasdaq 100 futures', 24900, 3.8, 1500], '/MES': ['Micro E-mini S&P 500 futures', 6875, 0.9, 2000], '/MNQ': ['Micro E-mini Nasdaq 100 futures', 24900, 3.8, 1200],
  '/YM': ['E-mini Dow futures', 48200, 6, 400], '/RTY': ['E-mini Russell 2000 futures', 2390, 0.6, 500], '/CL': ['Crude oil futures', 68.5, 0.03, 2500], '/GC': ['Gold futures', 4150, 0.8, 900],
};

// Bad prints (odd-lot / irregular trades) make giant spikes that squash the chart. TradingView hides them; so do we —
// but only a bar that jumps away AND comes straight back. Real moves and gaps (VIX, a 3% selloff, an overnight gap) stay.
export function cleanBars(m1: Bar[]): Bar[] {
  const ok = m1.filter((b) => b.open > 0 && b.close > 0 && b.high > 0 && b.low > 0), out: Bar[] = [];
  for (let i = 0; i < ok.length; i++) {
    const b = ok[i], p = out[out.length - 1], n = ok[i + 1];
    if (p && n) { const ref = p.close, jump = Math.max(Math.abs(b.close / ref - 1), Math.abs(b.open / ref - 1)), back = Math.abs(n.open / ref - 1); if (jump > 0.03 && back < jump / 3) continue; }
    // a single absurd wick (far beyond normal bar ranges) is trimmed back to the body
    const lo = Math.min(b.open, b.close), hi = Math.max(b.open, b.close), win = out.slice(-30), med = win.length ? win.map((x) => x.high - x.low).sort((x, y) => x - y)[win.length >> 1] : 0;
    const lim = Math.max(med * 15, hi * 0.015);
    out.push(med ? { ...b, high: b.high - hi > lim ? hi + med : b.high, low: lo - b.low > lim ? lo - med : b.low } : b);
  }
  return out;
}
export const RATIO = 10.03; // SPX / SPY, used to keep the two in step in sample mode
const HIST = 4 * 1440;

export class SimFeed implements Feed {
  kind = 'sim' as const; S: Record<string, Sym> = {}; status = 'Sample data';
  ensure(sym: string): Sym {
    if (this.S[sym]) return this.S[sym];
    if (sym === 'SPY') { this.ensure('SPX'); return this.S.SPY; }
    let [name, base, vol, v0] = INFO[sym] || [sym, 40 + Math.random() * 300, 0, 5000];
    if (!vol) vol = base * 0.0005;
    const t0 = nowMinute(); let p = base; const m1: Bar[] = [], spy: Bar[] = [];
    for (let i = HIST; i > 0; i--) {
      const o = p; let h = o, l = o;
      for (let k = 0; k < 5; k++) { p = Math.max(base * 0.6, Math.min(base * 1.4, p + (Math.random() - 0.5) * vol * 2)); h = Math.max(h, p); l = Math.min(l, p); }
      const t = t0 - i * 60;
      m1.push({ time: t, open: o, high: h, low: l, close: p, volume: Math.round(v0 * (0.4 + Math.random() * 1.4)) });
      if (sym === 'SPX') spy.push({ time: t, open: o / RATIO, high: h / RATIO, low: l / RATIO, close: p / RATIO, volume: Math.round(9000 * (0.4 + Math.random() * 1.4)) });
    }
    this.S[sym] = { sym, name, vol, v0, m1, px: p, prev: m1[m1.length - 391].close, last: p, ready: true };
    if (sym === 'SPX') this.S.SPY = { sym: 'SPY', name: INFO.SPY[0], v0: 9000, m1: spy, px: p / RATIO, prev: spy[spy.length - 391].close, last: p / RATIO, link: true, ready: true };
    return this.S[sym];
  }
  private put(s: Sym, t: number) {
    const b = s.m1[s.m1.length - 1];
    if (t > b.time) s.m1.push({ time: t, open: s.px, high: s.px, low: s.px, close: s.px, volume: 0 });
    const c = s.m1[s.m1.length - 1];
    c.high = Math.max(c.high, s.px); c.low = Math.min(c.low, s.px); c.close = s.px; c.volume += Math.round((s.v0 || 1000) / 60 * (0.3 + Math.random() * 1.6));
    if (s.m1.length > HIST + 900) s.m1.shift();
  }
  step() {
    const t = nowMinute();
    for (const s of Object.values(this.S)) s.last = s.px;
    for (const s of Object.values(this.S)) {
      if (s.link) continue;
      s.px = Math.max(0.01, s.px + (Math.random() - 0.5) * (s.vol || 0.1) * 1.2); this.put(s, t);
      if (s.sym === 'SPX') { this.S.SPY.px = s.px / RATIO; this.put(this.S.SPY, t); }
    }
  }
  close() { /* nothing to release */ }
}

// Live feed through the local helper. Messages from the helper:
//   {type:"quote", symbol, last, prevClose?}       every trade/quote update
//   {type:"bar", symbol, t, o, h, l, c, v}         completed or updating 1-minute bar (t = epoch ms)
export class SchwabFeed implements Feed {
  kind = 'schwab' as const; S: Record<string, Sym> = {}; status = 'Connecting to helper…';
  private ws: WebSocket | null = null; private want = new Set<string>(); private closed = false;
  constructor(public url: string, private onChange: (fit?: boolean, sym?: string) => void) { this.connect(); }
  private connect() {
    if (this.closed) return;
    try { this.ws = new WebSocket(this.url.replace(/^http/, 'ws') + '/stream'); } catch { this.retry(); return; }
    this.ws.onopen = () => { this.status = 'Live (Schwab)'; this.sub([...this.want]); this.onChange(); };
    this.ws.onclose = () => { this.status = 'Helper offline, retrying…'; this.onChange(); this.retry(); };
    this.ws.onmessage = (e) => { try { this.handle(JSON.parse(e.data)); } catch { /* bad message */ } };
  }
  private retry() { if (!this.closed) setTimeout(() => this.connect(), 3000); }
  private sub(symbols: string[]) { if (symbols.length && this.ws?.readyState === 1) this.ws.send(JSON.stringify({ action: 'subscribe', symbols })); }
  private handle(m: any) {
    const s = this.S[m.symbol]; if (!s) return;
    if (m.type === 'quote' && m.last) {
      // a stray print far from the market is ignored, unless the next quote confirms the new level (a real fast move)
      if (s.px && Math.abs(m.last / s.px - 1) > 0.03) { const pend = (s as any)._pend; (s as any)._pend = m.last; if (!pend || Math.abs(m.last / pend - 1) > 0.005) return; }
      (s as any)._pend = 0;
      s.px = m.last; if (m.prevClose) s.prev = m.prevClose;
      const t = nowMinute(), b = s.m1[s.m1.length - 1];
      if (!b || t > b.time) s.m1.push({ time: t, open: s.px, high: s.px, low: s.px, close: s.px, volume: 0 });
      else { b.high = Math.max(b.high, s.px); b.low = Math.min(b.low, s.px); b.close = s.px; }
    }
    if (m.type === 'bar') {
      const bar: Bar = { time: toChartTime(m.t), open: m.o, high: m.h, low: m.l, close: m.c, volume: m.v };
      const ref = s.m1[s.m1.length - 1]?.close || s.px; if (ref && (Math.abs(bar.close / ref - 1) > 0.08 || Math.abs(bar.open / ref - 1) > 0.08)) return;
      const body = [bar.open, bar.close], hi = Math.max(...body), lo = Math.min(...body), lim = ref * 0.015; if (bar.high - hi > lim) bar.high = hi; if (lo - bar.low > lim) bar.low = lo;
      const i = s.m1.findIndex((x) => x.time === bar.time);
      if (i >= 0) s.m1[i] = bar; else { s.m1.push(bar); s.m1.sort((a, b) => a.time - b.time); }
    }
  }
  ensure(sym: string): Sym {
    if (this.S[sym]) return this.S[sym];
    const s: Sym = { sym, name: INFO[sym]?.[0] || sym, m1: [], px: 0, prev: 0, last: 0, ready: false };
    this.S[sym] = s; this.want.add(sym); this.sub([sym]); this.load(sym, 0);
    return s;
  }
  // Minute history. If the helper isn't ready yet (still starting or logging in to Schwab) it keeps retrying,
  // so the chart fills in by itself as soon as Schwab answers.
  private load(sym: string, tries: number) {
    const s = this.S[sym]; if (!s || this.closed) return;
    const again = () => { if (this.S[sym] === s) setTimeout(() => this.load(sym, tries + 1), Math.min(15000, 2000 + tries * 1000)); };
    fetch(`${this.url}/history?symbol=${encodeURIComponent(sym)}&days=10`).then((r) => r.json()).then((j) => {
      if (j.error || !(j.bars || []).length) return again();
      const hist = cleanBars(j.bars.map((b: any) => ({ time: toChartTime(b.t), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })));
      const lastT = hist.length ? hist[hist.length - 1].time : 0;
      s.m1 = hist.concat(s.m1.filter((b) => b.time > lastT)); // keep bars the live stream built meanwhile
      const l = s.m1[s.m1.length - 1]; if (l) { s.px = s.px || l.close; s.last = s.px; }
      s.prev = j.prevClose || s.prev || (s.m1[0]?.open ?? 0); if (j.name) s.name = j.name;
      s.ready = true; this.onChange(true, sym);
    }).catch(() => { this.status = 'Helper offline, retrying…'; this.onChange(false, sym); again(); });
  }
  // after the Schwab login finishes: reload whatever is still empty
  refreshEmpty() { for (const [sym, s] of Object.entries(this.S)) if (!s.m1.length || !s.ready) this.load(sym, 0); }
  // Longer history for higher timeframes: 30-minute bars for months, daily bars for years. Loaded once, on demand.
  deep(sym: string, freq: '30m' | 'day') {
    const s = this.ensure(sym); s.deep = s.deep || {}; if (s.deep[freq]) return; s.deep[freq] = true;
    fetch(`${this.url}/history?symbol=${encodeURIComponent(sym)}&freq=${freq}&days=${freq === 'day' ? 0 : 270}`).then((r) => r.json()).then((j) => {
      const bars: Bar[] = (j.bars || []).filter((b: any) => b.o > 0 && b.c > 0).map((b: any) => ({ time: freq === 'day' ? Math.round(toChartTime(b.t) / 86400) * 86400 : toChartTime(b.t), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }));
      if (!bars.length) { setTimeout(() => { s.deep![freq] = false; }, 15000); return; } // try again later
      if (freq === 'day') s.d1 = bars; else s.m30 = bars; this.onChange(true, sym);
    }).catch(() => { setTimeout(() => { s.deep![freq] = false; }, 15000); });
  }
  step() { for (const s of Object.values(this.S)) s.last = s.px; }
  close() { this.closed = true; this.ws?.close(); }
}
