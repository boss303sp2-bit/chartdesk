// The chart engine: Lightweight Charts plus an overlay canvas for drawings, stop/target lines,
// session breaks, volume profile and the bar-close countdown. React talks to it through methods.
import * as LW from 'lightweight-charts';
import { app, bump, persistInds, saveCS, toast } from '../core/app';
import { A } from '../core/alerts';
import { agg, Bar, et, heikin, rthOnly, sid, tfLabel, tz } from '../core/bars';
import { RATIO } from '../core/feed';
import { IND, IndInst, shortName } from '../core/indicators';
import { levelFor, quote } from '../core/options';
import { bidOf, cancelWork, moveOrder, plAt, Position, T, UNM, valid, WorkOrder, workingOrders } from '../core/trading';
import { esc, f2, hexA, kfmt, load, money, rgba, save, uid } from '../core/util';
import { CH, withCx } from '../core/charts';
import { S as SCR, run as runScript, ScriptInst, docOf, saveOn as saveScripts } from '../core/script';
import { build, Ctx, Drawing, drawProfile, handles, hit, hintFor, paint, Pt, seg, tag, TD, TXT } from './drawings';

const COLORS = ['#2962ff', '#ff9800', '#089981', '#f23645', '#9c27b0', '#878b94'];
export { COLORS };
const probe = (c: string) => { const s = document.createElement('span'); s.style.color = c; document.body.appendChild(s); const v = getComputedStyle(s).color; s.remove(); return v; };
const ICON_X = '<svg viewBox="0 0 28 28" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 8l12 12M20 8L8 20"/></svg>';
const ICON_EYE = '<svg viewBox="0 0 28 28" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z"/><circle cx="14" cy="14" r="3"/></svg>';
const ICON_GEAR = '<svg viewBox="0 0 28 28" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="14" cy="14" r="3.5"/><path d="M14 4v3M14 21v3M4 14h3M21 14h3M7 7l2 2M19 19l2 2M7 21l2-2M19 9l2-2"/></svg>';

interface Pane { inst: IndInst; el: HTMLDivElement; chart: LW.IChartApi; leg: HTMLDivElement }
interface Cmp { sym: string; color: string; s: LW.ISeriesApi<any>; m: Map<number, number> }

export class ChartEngine {
  chart: LW.IChartApi; mainS: LW.ISeriesApi<any> | null = null;
  bars: Bar[] = []; full: Bar[] = []; panes: Pane[] = []; avS = new Map<string, LW.ISeriesApi<any>>(); cmps: Cmp[] = []; alertLines: any[] = [];
  draws: Drawing[] = []; undoStack: string[] = []; sel: Drawing | null = null; tool = 'cursor'; pts: Pt[] = []; hover: Pt | null = null;
  magnet = true; hideD = false; lockD = false; color = COLORS[0]; clip: Drawing | null = null; hb: number | null = null;
  rp = { pick: false, on: false, idx: 0, play: false, timer: 0 as any }; PAL: Record<string, string> = {};
  private drag: any = null; private rdrag: any = null; private brushing = false; private syncLock = false; private ctx: CanvasRenderingContext2D;
  private legendSubs = new Set<() => void>(); private raf = 0; private dead = false;

  constructor(private el: { chart: HTMLElement; ov: HTMLCanvasElement; wrap: HTMLElement; panes: HTMLElement; legend: HTMLElement; col: HTMLElement }) {
    this.readPal();
    this.chart = LW.createChart(el.chart, { autoSize: true, ...this.baseOpts(), handleScale: { axisPressedMouseMove: true } } as any);
    this.syncFrom(this.chart);
    this.chart.subscribeCrosshairMove((p: any) => { this.hb = p.time ?? null; this.legend(); });
    this.ctx = el.ov.getContext('2d')!;
    this.bindPointer();
    this.draws = load('draw.' + app.cur, []);
    this.raf = requestAnimationFrame(this.frame);
  }
  destroy() { this.dead = true; cancelAnimationFrame(this.raf); this.chart.remove(); for (const p of this.panes) p.chart.remove(); }

  // ---------- theme & options ----------
  readPal() { this.PAL = { bg: probe('var(--bg)'), ink: probe('var(--ink)'), mute: probe('var(--mute)'), line: probe('var(--line)'), up: app.CS.up, dn: app.CS.dn }; }
  private fmtT = (t: number, o: Intl.DateTimeFormatOptions) => { try { const z = app.CS.tzMode === 'et' ? 'America/New_York' : app.CS.tzMode === 'utc' ? 'UTC' : undefined; return new Date((t - tz) * 1000).toLocaleString([], { timeZone: z, ...o }); } catch { return ''; } };
  baseOpts() {
    const P = this.PAL, CS = app.CS, gc = CS.gridC || rgba(P.line, 0.6), cc = CS.chC || P.mute;
    return {
      layout: { background: CS.bg2 ? { type: 'gradient', topColor: CS.bg || P.bg, bottomColor: CS.bg2 } : { type: 'solid', color: CS.bg || P.bg }, textColor: CS.textC || P.mute, fontSize: CS.fs, fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",Trebuchet MS,Roboto,sans-serif' },
      grid: { vertLines: { color: gc, visible: CS.vgrid }, horzLines: { color: gc, visible: CS.grid } },
      rightPriceScale: { borderColor: P.line, minimumWidth: 74, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderColor: P.line, timeVisible: true, secondsVisible: false, rightOffset: 5, barSpacing: CS.bs, minBarSpacing: 1,
        tickMarkFormatter: (t: number, ty: number) => (ty === 0 ? this.fmtT(t, { year: 'numeric' }) : ty === 1 ? this.fmtT(t, { month: 'short' }) : ty === 2 ? this.fmtT(t, { day: 'numeric', month: 'short' }) : this.fmtT(t, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })) },
      localization: { timeFormatter: (t: number) => this.fmtT(t, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) },
      crosshair: { mode: CS.ch, vertLine: { color: cc, style: CS.chStyle, width: 1, labelBackgroundColor: '#363a45' }, horzLine: { color: cc, style: CS.chStyle, width: 1, labelBackgroundColor: '#363a45' } },
    } as any;
  }
  applySettings() {
    this.readPal(); this.chart.applyOptions(this.baseOpts()); for (const p of this.panes) p.chart.applyOptions(this.baseOpts());
    this.makeMain(); this.reload(); this.updateAxes(); this.applyWm(); saveCS();
  }
  applyWm() { this.chart.applyOptions({ watermark: { visible: app.CS.wm, text: app.cur, fontSize: 72, color: hexA(this.PAL.mute, 0.14), horzAlign: 'center', vertAlign: 'center' } } as any); }
  setScale(mode: number, auto: boolean) { this.chart.priceScale('right').applyOptions({ mode, autoScale: auto }); }

  private syncFrom(src: LW.IChartApi) {
    src.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (this.syncLock || !r) return; this.syncLock = true;
      for (const c of [this.chart, ...this.panes.map((p) => p.chart)]) if (c !== src) try { c.timeScale().setVisibleLogicalRange(r); } catch { /* not ready */ }
      this.syncLock = false;
    });
  }

  // ---------- data ----------
  private src(sym: string) { const s = app.feed.ensure(sym); return app.CS.eth ? s.m1 : s.m1.filter(rthOnly); }
  // Recent minute bars, with older 30-minute or daily history in front of them so higher timeframes have plenty of candles
  private series(sym: string, tf: number) {
    const s = app.feed.ensure(sym), lo = agg(this.src(sym), tf);
    if (tf < 30 || !app.feed.deep) return lo;
    const freq = tf >= 1440 ? 'day' : '30m'; app.feed.deep(sym, freq);
    let hi = freq === 'day' ? s.d1 : s.m30; if (!hi?.length) return lo;
    if (freq === '30m' && !app.CS.eth) hi = hi.filter(rthOnly);
    const cut = lo.length ? lo[0].time : Infinity, old = agg(hi, tf).filter((b) => b.time < cut);
    return old.concat(lo);
  }
  private rebuild() { const a = this.series(app.cur, app.tf); this.full = app.ctype === 'ha' ? heikin(a) : a; this.bars = this.rp.on ? this.full.slice(0, this.rp.idx + 1) : this.full; }
  private mainPt = (b: Bar) => (app.ctype === 'line' || app.ctype === 'area' ? { time: b.time, value: b.close } : b);
  makeMain() {
    if (this.mainS) { this.chart.removeSeries(this.mainS); this.alertLines = []; }
    const pf = { priceFormat: { type: 'price', precision: 2, minMove: 0.01 }, priceLineVisible: app.CS.pline }, u = this.PAL.up, d = this.PAL.dn, c = this.chart as any, t = app.ctype;
    if (t === 'bars') this.mainS = c.addBarSeries({ ...pf, upColor: u, downColor: d, thinBars: false });
    else if (t === 'line') this.mainS = c.addLineSeries({ ...pf, color: '#2962ff', lineWidth: 2 });
    else if (t === 'area') this.mainS = c.addAreaSeries({ ...pf, lineColor: '#2962ff', topColor: 'rgba(41,98,255,.28)', bottomColor: 'rgba(41,98,255,0)', lineWidth: 2 });
    else if (t === 'hollow') this.mainS = c.addCandlestickSeries({ ...pf, upColor: 'rgba(0,0,0,0)', borderUpColor: app.CS.bUp || u, wickUpColor: app.CS.wUp || u, downColor: d, borderDownColor: app.CS.bDn || d, wickDownColor: app.CS.wDn || d });
    else { const C = app.CS; this.mainS = c.addCandlestickSeries({ ...pf, upColor: u, downColor: d, wickUpColor: C.wUp || u, wickDownColor: C.wDn || d, borderUpColor: C.bUp || u, borderDownColor: C.bDn || d, borderVisible: C.border, wickVisible: C.wick }); }
    this.refreshAlertLines(); this.mkKey = '';
  }
  reload(fit = false) {
    if (!this.mine()) return withCx(this.cx, () => this.reload(fit));
    if (!this.mainS) this.makeMain();
    this.rebuild(); if (!this.bars.length) { this.mainS!.setData([]); this.legend(); return; }
    this.mainS!.setData(this.bars.map(this.mainPt));
    for (const i of app.inds) this.renderInst(i, true);
    for (const c of this.cmps) c.s.setData(this.cmpData(c));
    this.renderAvwaps(); this.renderScripts(true); this.legend();
    if (fit) { const n = this.bars.length; this.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - Math.round(this.el.chart.clientWidth / (app.tf >= 1440 ? 8 : app.tf >= 30 ? 10 : 14))), to: n + 5 } as any); }
    // TradingView layout: candles use almost the full height and volume sits in the bottom ~15%, overlapping slightly
    this.chart.priceScale('right').applyOptions({ scaleMargins: { top: 0.06, bottom: app.inds.some((i) => i.id === 'vol' && !i.hide) ? 0.1 : 0.06 } });
    this.markers();
  }
  setSymbol(sym: string) {
    if (this.rp.on || this.rp.pick) this.exitReplay();
    app.cur = sym; save('cur' + ((app as any).sfx || ''), sym); this.draws = load('draw.' + sym, []); this.undoStack = []; this.setSel(null); this.setTool('cursor');
    this.makeMain(); this.reload(true); this.applyWm(); bump();
  }
  tick() {
    if (!this.mine()) return withCx(this.cx, () => this.tick());
    if (this.rp.on) return;
    const prev = this.full.length; this.rebuild(); if (!this.bars.length || !this.mainS) return;
    if (this.full.length !== prev) { this.reload(); return; }
    this.mainS.update(this.mainPt(this.bars[this.bars.length - 1]));
    for (const i of app.inds) this.renderInst(i, false);
    for (const d of this.draws) if (d.type === 'avwap') this.avwapData(d);
    for (const c of this.cmps) { const a = agg(this.src(c.sym), app.tf), l = a[a.length - 1]; if (l) { c.m.set(l.time, l.close); c.s.update({ time: l.time, value: l.close } as any); } }
    this.renderScripts(false); this.markers(); this.legend();
  }

  // ---------- indicators ----------
  private makePane(inst: IndInst): Pane {
    const el = document.createElement('div'); el.className = 'pc'; el.innerHTML = '<div class="ch"></div><div class="legend"></div>'; this.el.panes.appendChild(el);
    const c = LW.createChart(el.firstChild as HTMLElement, { autoSize: true, ...this.baseOpts(), handleScale: { axisPressedMouseMove: true } } as any);
    const p: Pane = { inst, el, chart: c, leg: el.lastChild as HTMLDivElement }; this.panes.push(p); this.syncFrom(c);
    c.subscribeCrosshairMove((q: any) => { this.hb = q.time ?? null; this.legend(); });
    const r = this.chart.timeScale().getVisibleLogicalRange(); if (r) c.timeScale().setVisibleLogicalRange(r);
    this.updateAxes(); return p;
  }
  updateAxes() { this.chart.applyOptions({ timeScale: { visible: !this.panes.length } }); this.panes.forEach((p, i) => p.chart.applyOptions({ timeScale: { visible: i === this.panes.length - 1 } })); }
  private ensureInst(inst: IndInst) {
    if (inst._s) return; const def = IND[inst.id]; let ch: any = this.chart;
    if (!def.ov) { inst._pane = this.makePane(inst); ch = inst._pane.chart; }
    inst._s = {};
    for (const [k, [lab, col]] of Object.entries(def.lines)) {
      const st = inst.st?.[k] || {};
      const o: any = { priceLineVisible: false, lastValueVisible: !def.ov || !!def.titles, title: def.titles ? lab : '', crosshairMarkerVisible: false, visible: !inst.hide && st.v !== false };
      if (def.step) o.autoscaleInfoProvider = () => null; // level lines (PDH, pivots...) shouldn't squash the candles
      if (def.vol) o.priceScaleId = 'vol';
      inst._s[k] = col === 'hist' ? ch.addHistogramSeries({ ...o, priceFormat: def.vol ? { type: 'volume' } : { type: 'price', precision: 2, minMove: 0.01 } })
        : (() => {
          // lines thinner than 1px: the chart library can't draw them, so on the main chart we draw them ourselves (frame()),
          // in indicator panes a half-transparent 1px line looks the same
          const w = st.w ?? (k === 'v' && inst.id === 'vwap' ? 2 : 1.5), thin = w < 1, c0 = inst.c[k] || col;
          return ch.addLineSeries({ ...o, color: thin ? (def.ov ? 'rgba(0,0,0,0)' : hexA(c0, 0.55)) : c0, lineWidth: thin ? 1 : w, lineType: def.step ? 1 : 0, lineStyle: st.s ?? (def.step ? 2 : 0), lastValueVisible: thin && def.ov ? false : o.lastValueVisible });
        })();
    }
    if (def.vol) ch.priceScale('vol').applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    if (def.levels) { const k = Object.keys(def.lines).find((k) => def.lines[k][1] !== 'hist'); if (k) for (const v of def.levels(inst.p)) inst._s[k].createPriceLine({ price: v, color: this.PAL.mute, lineWidth: 1, lineStyle: 2, axisLabelVisible: false }); }
  }
  dropInst(inst: IndInst) {
    if (!inst._s) return;
    if (inst._pane) { const i = this.panes.indexOf(inst._pane); inst._pane.chart.remove(); inst._pane.el.remove(); this.panes.splice(i, 1); this.updateAxes(); }
    else for (const s of Object.values(inst._s)) this.chart.removeSeries(s as any);
    inst._s = null; inst._pane = null;
  }
  renderInst(inst: IndInst, fullSet: boolean) {
    this.ensureInst(inst); const def = IND[inst.id], d = def.calc(inst.id === 'vwap' ? this.vwapBars() : this.bars, inst.p); inst._d = d; const B = this.bars;
    for (const [k, s] of Object.entries(inst._s) as [string, any][]) {
      const a = d[k] || [], hist = def.lines[k][1] === 'hist';
      const pt = (i: number) => {
        const v = a[i], t = B[i].time; if (v == null || !isFinite(v)) return { time: t };
        if (!hist) return { time: t, value: v };
        const c = def.vol ? (B[i].close >= B[i].open ? this.PAL.up : this.PAL.dn) : v >= 0 ? (i && v >= (a[i - 1] as number) ? '#26a69a' : '#b2dfdb') : i && v <= (a[i - 1] as number) ? '#ff5252' : '#ffcdd2';
        return { time: t, value: v, color: hexA(c, def.vol ? 0.45 : 0.9) };
      };
      if (fullSet) s.setData(B.map((_, i) => pt(i))); else if (B.length) s.update(pt(B.length - 1));
    }
  }
  addInd(id: string) { const inst: IndInst = { u: uid(), id, p: { ...IND[id].p }, c: {} }; app.inds.push(inst); persistInds(); this.renderInst(inst, true); this.legend(); return inst; }
  removeInd(inst: IndInst) { this.dropInst(inst); app.inds = app.inds.filter((x) => x !== inst); persistInds(); this.legend(); }
  // Indexes (SPX, NDX...) have no volume, so VWAP weights each bar by the matching ETF's volume (SPY, QQQ...), minute by minute.
  // does the chart show this symbol (main symbol, a compare line, or the ETF behind an index VWAP)?
  uses(sym: string) { return sym === app.cur || this.cmps.some((c) => c.sym === sym) || (sym === ({ SPX: 'SPY', NDX: 'QQQ', RUT: 'IWM', DJI: 'DIA' } as Record<string, string>)[app.cur]); }
  private vwapBars(): Bar[] {
    const B = this.bars; if (B.some((b) => b.volume > 0)) return B;
    const px = ({ SPX: 'SPY', NDX: 'QQQ', RUT: 'IWM', DJI: 'DIA', VIX: '' } as Record<string, string>)[app.cur]; if (!px) return B;
    const vol = new Map<number, number>(); for (const b of agg(this.src(px), app.tf)) vol.set(b.time, b.volume);
    return B.map((b) => ({ ...b, volume: vol.get(b.time) ?? 0 }));
  }
  toggleInd(inst: IndInst) { inst.hide = !inst.hide; if (inst._s) for (const [k, s] of Object.entries(inst._s) as [string, any][]) s.applyOptions({ visible: !inst.hide && inst.st?.[k]?.v !== false }); persistInds(); this.legend(); }
  updateInd(inst: IndInst) {
    const had = !!inst._pane; this.dropInst(inst); this.renderInst(inst, true);
    if (had && inst._pane) { const ord = app.inds.filter((i) => i._pane).map((i) => i._pane as Pane); for (const p of ord) this.el.panes.appendChild(p.el); this.panes.sort((a, b) => ord.indexOf(a) - ord.indexOf(b)); this.updateAxes(); }
    persistInds(); this.legend();
  }
  setInds(list: IndInst[]) { for (const i of app.inds) this.dropInst(i); app.inds = list; persistInds(); for (const i of list) this.renderInst(i, true); this.legend(); }

  // ---------- compare ----------
  private cmpData(c: Cmp) { const a = this.series(c.sym, app.tf); c.m = new Map(a.map((b) => [b.time, b.close])); return a.map((b) => ({ time: b.time, value: b.close })) as any; }
  addCmp(sym: string) {
    if (sym === app.cur || this.cmps.some((c) => c.sym === sym)) return toast(`${sym} is already on the chart`);
    const color = ['#ff9800', '#9c27b0', '#00bcd4', '#e91e63'][this.cmps.length % 4];
    const c: Cmp = { sym, color, s: (this.chart as any).addLineSeries({ color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: true, title: sym, crosshairMarkerVisible: false }), m: new Map() };
    c.s.setData(this.cmpData(c)); this.cmps.push(c); app.ui.sc.mode = 2; this.setScale(2, app.ui.sc.auto); this.legend(); bump(); toast(`Comparing ${app.cur} with ${sym} in percent`);
  }
  removeCmp(sym: string) { const c = this.cmps.find((x) => x.sym === sym); if (!c) return; this.chart.removeSeries(c.s); this.cmps = this.cmps.filter((x) => x !== c); if (!this.cmps.length) { app.ui.sc.mode = 0; this.setScale(0, app.ui.sc.auto); } this.legend(); bump(); }

  // ---------- anchored VWAP ----------
  private avwapData(d: Drawing) {
    const B = this.vwapBars(), ai = Math.max(0, Math.min(B.length - 1, Math.round(this.t2l(d.pts[0].t)))); let pv = 0, v = 0; const out: any[] = [];
    for (let i = ai; i < B.length; i++) { const b = B[i], tp = (b.high + b.low + b.close) / 3; pv += tp * b.volume; v += b.volume; out.push({ time: b.time, value: v ? pv / v : tp }); }
    d._ai = ai; d._v = out; return out;
  }
  renderAvwaps() {
    // drawn on the overlay with the drawing's own width / style (0.5px works); here we only compute the values
    for (const d of this.draws) if (d.type === 'avwap') this.avwapData(d);
    for (const [, s] of this.avS) this.chart.removeSeries(s); this.avS.clear();
  }

  // ---------- alert lines ----------
  refreshAlertLines() {
    if (!this.mainS) return; for (const l of this.alertLines) try { this.mainS.removePriceLine(l); } catch { /* gone */ }
    this.alertLines = A.list.filter((a) => a.on && a.sym === app.cur).map((a) => this.mainS!.createPriceLine({ price: a.price, color: app.CS.alC, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'Alert' } as any));
  }

  // ---------- legend (written as HTML; clicks are handled in ChartView) ----------
  onLegend(f: () => void) { this.legendSubs.add(f); return () => this.legendSubs.delete(f); }
  private idxAt() { if (this.hb == null) return this.bars.length - 1; const i = this.bars.findIndex((b) => b.time === this.hb); return i < 0 ? this.bars.length - 1 : i; }
  legend() {
    if (!this.mine()) return withCx(this.cx, () => this.legend());
    const i = this.idxAt(), b = this.bars[i], CS = app.CS; if (!b) { this.el.legend.innerHTML = ''; return; }
    const p = this.bars[i - 1] || b, c = b.close >= b.open ? 'up' : 'dn', ch = b.close - p.close;
    const btn = (u: string, a: string, icon: string, label: string) => `<button data-a="${a}" data-u="${esc(u)}" aria-label="${label}">${icon}</button>`;
    let h = `<div class="lrow"><span class="nm"><b>${esc(app.cur)}</b> · ${tfLabel(app.tf)}</span>${CS.ohlc ? `<span class="num">O<span class="${c}">${f2(b.open)}</span> H<span class="${c}">${f2(b.high)}</span> L<span class="${c}">${f2(b.low)}</span> C<span class="${c}">${f2(b.close)}</span></span>` : ''}${CS.chg ? `<span class="num ${ch >= 0 ? 'up' : 'dn'}">${ch >= 0 ? '+' : ''}${f2(ch)} (${f2((ch / p.close) * 100)}%)</span>` : ''}</div>`;
    const row = (inst: IndInst) => {
      const def = IND[inst.id];
      const vals = CS.ivals && inst._d ? Object.keys(def.lines).map((k) => { const v = inst._d![k]?.[i]; if (v == null) return ''; const col = def.lines[k][1] === 'hist' ? this.PAL.mute : inst.c[k] || def.lines[k][1]; return `<span class="num" style="color:${esc(col)}">${def.vol && k === 'v' ? kfmt(v) : f2(v)}</span>`; }).join(' ') : '';
      return `<div class="lrow${inst.hide ? ' off' : ''}"><span class="nm">${esc(shortName(inst))}</span><span class="v">${vals}</span><span class="lb">${btn(inst.u, 'hide', ICON_EYE, 'Hide')}${btn(inst.u, 'set', ICON_GEAR, 'Settings')}${btn(inst.u, 'del', ICON_X, 'Remove')}</span></div>`;
    };
    const fl = this.fillsAt.get(b.time); if (fl) h += `<div class="lrow fills">${fl.map((x) => `<span class="${x.startsWith('B') ? 'fb' : 'fs'}">${esc(x)}</span>`).join('')}</div>`;
    for (const inst of app.inds) if (IND[inst.id].ov) h += row(inst);
    for (const si of SCR.on) { const d = docOf(si); h += `<div class="lrow${si.hide ? ' off' : ''}"><span class="nm">${esc(d?.name || 'Script')}</span><span class="v">${si.err ? `<span class="serr" title="${esc(si.err)}">⚠ ${esc(si.err.slice(0, 60))}</span>` : ''}</span><span class="lb">${btn(si.u, 'shide', ICON_EYE, 'Hide')}${btn(si.u, 'sset', ICON_GEAR, 'Settings')}${btn(si.u, 'sdel', ICON_X, 'Remove')}</span></div>`; }
    for (const c2 of this.cmps) { const v = c2.m.get(b.time); h += `<div class="lrow"><span class="nm" style="color:${c2.color}">${esc(c2.sym)}</span><span class="v num">${v != null ? f2(v) : ''}</span><span class="lb">${btn(c2.sym, 'cmpdel', ICON_X, 'Remove')}</span></div>`; }
    this.el.legend.innerHTML = h; for (const pn of this.panes) pn.leg.innerHTML = row(pn.inst);
    this.legendSubs.forEach((f) => f());
  }

  // ---------- coordinates ----------
  private stepS() { return app.tf * 60; }
  t2l = (t: number) => {
    const b = this.bars, n = b.length; if (!n) return 0;
    if (t <= b[0].time) return (t - b[0].time) / this.stepS(); if (t >= b[n - 1].time) return n - 1 + (t - b[n - 1].time) / this.stepS();
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m].time <= t) lo = m; else hi = m; }
    return lo + (t - b[lo].time) / (b[hi].time - b[lo].time);
  };
  l2t = (l: number) => { const b = this.bars, n = b.length; if (l <= 0) return b[0].time + l * this.stepS(); if (l >= n - 1) return b[n - 1].time + (l - (n - 1)) * this.stepS(); const i = Math.floor(l); return b[i].time + (l - i) * (b[i + 1].time - b[i].time); };
  X = (t: number) => this.chart.timeScale().logicalToCoordinate(this.t2l(t) as any);
  Y = (p: number) => (this.mainS ? this.mainS.priceToCoordinate(p) : null);
  toPt(x: number, y: number, snap = this.magnet): Pt | null {
    let l: any = this.chart.timeScale().coordinateToLogical(x), p: any = this.mainS?.coordinateToPrice(y); if (l === null || p === null || p === undefined) return null;
    if (snap) { const i = Math.round(l), b = this.bars[i]; if (b) { l = i; let best = b.close; for (const v of [b.open, b.high, b.low, b.close]) if (Math.abs(this.Y(v)! - y) < Math.abs(this.Y(best)! - y)) best = v; if (Math.abs(this.Y(best)! - y) < 30) p = best; } }
    return { t: this.l2t(l), p };
  }
  private g(): Ctx { return { ctx: this.ctx, X: this.X, Y: this.Y, t2l: this.t2l, bars: this.bars, tf: app.tf, PAL: this.PAL }; }

  // ---------- drawings ----------
  strip = (d: Drawing) => { const { _ai, _v, _o, ...o } = d as any; return o as Drawing; };
  persist() { save('draw.' + app.cur, this.draws.map(this.strip)); bump(); }
  pushUndo() { this.undoStack.push(JSON.stringify(this.draws.map(this.strip))); if (this.undoStack.length > 60) this.undoStack.shift(); }
  undo() { const s = this.undoStack.pop(); if (!s) return; this.draws = JSON.parse(s); this.setSel(null); this.persist(); this.renderAvwaps(); }
  clearAll() { if (!this.draws.length) return; this.pushUndo(); this.draws = []; this.setSel(null); this.persist(); this.renderAvwaps(); toast('Drawings removed. Undo brings them back.'); }
  setTool(k: string) { this.tool = k; this.pts = []; this.hover = null; this.brushing = false; this.el.wrap.classList.toggle('drawing', k !== 'cursor'); app.ui.hint = hintFor(k); if (k !== 'cursor') this.setSel(null); bump(); }
  // Right-click: what is under the mouse? A drawing, an indicator line, or empty chart.
  onContext: ((t: { kind: 'draw'; d: Drawing } | { kind: 'ind'; inst: IndInst } | { kind: 'chart'; price: number | null }, cx: number, cy: number) => void) | null = null;
  private ctxMain(e: MouseEvent) {
    if ((e.target as HTMLElement).closest('.float,.qbar,.tfq,.favbar,.banner')) return;
    e.preventDefault(); if (this.tool !== 'cursor') { this.setTool('cursor'); return; }
    // legend rows let clicks through to the chart, so find the row by position
    const leg = [...this.el.legend.querySelectorAll('.lrow')].find((r) => { const b = r.getBoundingClientRect(), nm = r.querySelector('.nm')?.getBoundingClientRect(); return e.clientY >= b.top && e.clientY <= b.bottom && e.clientX >= b.left && e.clientX <= Math.max(b.left + 60, nm ? nm.right + 80 : 0); }), u = leg?.querySelector('[data-u]')?.getAttribute('data-u');
    if (leg && u) { const inst = app.inds.find((i) => i.u === u); if (inst) return this.onContext?.({ kind: 'ind', inst }, e.clientX, e.clientY); const si = SCR.on.find((i) => i.u === u); if (si) return this.onContext?.({ kind: 'script', inst: si } as any, e.clientX, e.clientY); }
    const [x, y] = this.loc(e as any), g = this.g(), W = this.el.ov.clientWidth, H = this.el.ov.clientHeight;
    const d = this.hideD ? null : hit(g, this.draws, x, y, 7, W, H, (xx) => this.chart.timeScale().coordinateToLogical(xx) as any);
    if (d) { this.setSel(d); return this.onContext?.({ kind: 'draw', d }, e.clientX, e.clientY); }
    const li = Math.round(this.chart.timeScale().coordinateToLogical(x) as any);
    for (const inst of app.inds) {
      if (!IND[inst.id].ov || inst.hide || !inst._d) continue;
      for (const k of Object.keys(inst._d)) { const v = inst._d[k]?.[li]; if (v == null) continue; const yy = this.mainS?.priceToCoordinate(v); if (yy != null && Math.abs(yy - y) < 6) return this.onContext?.({ kind: 'ind', inst }, e.clientX, e.clientY); }
    }
    const p = this.mainS?.coordinateToPrice(y); this.onContext?.({ kind: 'chart', price: p == null ? null : (p as number) }, e.clientX, e.clientY);
  }
  setSel(d: Drawing | null) { this.sel = d; if (d) this.color = d.color; bump(); }
  editSel(fn: (d: Drawing) => void) { if (!this.sel) return; this.pushUndo(); fn(this.sel); this.persist(); this.renderAvwaps(); }
  dupe(src: Drawing | null, shift = true) {
    if (!src) return; this.pushUndo(); const c: Drawing = JSON.parse(JSON.stringify(this.strip(src))); c.id = uid();
    if (shift) c.pts = c.pts.map((p) => ({ t: p.t + this.stepS() * 5, p: p.p })); this.draws.push(c); this.persist(); this.setSel(c); if (c.type === 'avwap') this.renderAvwaps();
  }
  delSel() { if (!this.sel) return; this.pushUndo(); this.draws = this.draws.filter((d) => d !== this.sel); this.setSel(null); this.persist(); this.renderAvwaps(); }
  finish() {
    if (this.tool === 'cursor') return; const n = TD[this.tool][2], t = this.tool;
    if ((n === -1 || n === 0) && this.pts.length < 2) { this.pts = []; return; }
    this.pushUndo();
    const d: Drawing = { id: uid(), type: t, pts: this.pts.slice(), color: t === 'avwap' ? '#f23645' : t === 'measure' || t === 'daterange' ? '#2962ff' : this.color, w: t === 'brush' ? 2 : t === 'avwap' ? 1 : 1.5, dash: 0, ext: t === 'tray' ? 'right' : t === 'ext' ? 'both' : 'none', fill: true };
    this.draws.push(d); this.persist(); if (t === 'avwap') this.renderAvwaps(); this.setTool('cursor'); this.setSel(d);
    if (TXT.includes(t)) { app.ui.modal = { type: 'text', id: d.id }; bump(); }
  }

  // ---------- stop / target lines from open positions ----------
  riskLines() {
    if (app.cur !== 'SPX' && app.cur !== 'SPY') return [];
    const toC = (s: number) => (app.cur === 'SPX' ? s * RATIO : s), out: { p: Position; k: 'sl' | 'tp'; v: number; pl: number }[] = [];
    for (const p of T.pos) { const r = p.r; if (!r) continue; for (const k of ['sl', 'tp'] as const) { const v = r[k]; if (v == null) continue; const s = r.m === 'prem' ? levelFor(p.k, p.cp === 'C', p.ex, v) : r.m === 'und' ? v / RATIO : v; if (s == null) continue; out.push({ p, k, v: toC(s), pl: plAt(p, v) }); } }
    return out;
  }
  // working limit orders as lines at the SPX/SPY level where the option would trade at the limit price
  private odrag: { o: WorkOrder; px: number } | null = null; private ordTags: { x: number; y: number; w: number; h: number; o: WorkOrder }[] = [];
  orderLines() {
    if (app.cur !== 'SPX' && app.cur !== 'SPY') return [];
    const toC = (s: number) => (app.cur === 'SPX' ? s * RATIO : s), out: { o: WorkOrder; v: number; px: number }[] = [];
    for (const o of workingOrders()) { const px = this.odrag?.o.id === o.id ? this.odrag.px : o.px, s = levelFor(o.k, o.cp === 'C', o.ex, px); if (s != null) out.push({ o, v: toC(s), px }); }
    return out;
  }
  // option price for a chart level (SPX or SPY)
  optAt(o: { k: number; cp: string; ex: number }, chartPrice: number) { const s = app.cur === 'SPX' ? chartPrice / RATIO : chartPrice; return Math.max(0.01, Math.round(quote(o.k, o.cp === 'C', o.ex, s).mid * 100) / 100); }
  private riskFromChart(p: Position, price: number) { const s = app.cur === 'SPX' ? price / RATIO : price, r = p.r!; return Math.round((r.m === 'prem' ? quote(p.k, p.cp === 'C', p.ex, s).mid : r.m === 'und' ? s * RATIO : s) * 100) / 100; }
  get draggingPos() { return this.rdrag?.L.p ?? null; }

  // ---------- pointer handling ----------
  private loc(e: PointerEvent | MouseEvent) { const r = this.el.wrap.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as [number, number]; }
  private bindPointer() {
    const ov = this.el.ov, wrap = this.el.wrap;
    wrap.addEventListener('contextmenu', (e) => this.ctxMain(e));
    this.el.panes.addEventListener('contextmenu', (e) => { const el = (e.target as HTMLElement).closest('.pc'), pn = this.panes.find((p) => p.el === el); if (!pn) return; e.preventDefault(); this.onContext?.({ kind: 'ind', inst: pn.inst }, e.clientX, e.clientY); });
    ov.addEventListener('pointermove', (e) => {
      if (this.tool === 'cursor') return; const p = this.toPt(...this.loc(e), this.tool !== 'brush' && this.magnet); this.hover = p;
      if (this.brushing && p) { const l = this.pts[this.pts.length - 1]; if (Math.hypot(this.X(p.t)! - this.X(l.t)!, this.Y(p.p)! - this.Y(l.p)!) > 3) this.pts.push(p); }
    });
    ov.addEventListener('pointerdown', (e) => {
      if (this.tool === 'cursor') return; e.preventDefault(); const n = TD[this.tool][2];
      if (n === 0) { const p = this.toPt(...this.loc(e), false); if (!p) return; this.pts = [p]; this.brushing = true; try { ov.setPointerCapture(e.pointerId); } catch { /* */ } return; }
      const p = this.toPt(...this.loc(e)); if (!p) return;
      if (n === -1 && this.pts.length > 1) { const l = this.pts[this.pts.length - 1]; if (Math.hypot(this.X(p.t)! - this.X(l.t)!, this.Y(p.p)! - this.Y(l.p)!) < 10) return this.finish(); }
      this.pts.push(p); if (n > 0 && this.pts.length >= n) this.finish();
    });
    ov.addEventListener('pointerup', () => { if (this.brushing) { this.brushing = false; this.finish(); } });
    this.el.col.addEventListener('pointerdown', (e) => {
      if (!this.rp.pick) return; e.stopPropagation(); e.preventDefault();
      const l = Math.round(this.chart.timeScale().coordinateToLogical(this.loc(e)[0]) as any); this.startReplay(Math.max(20, Math.min(this.full.length - 2, l)));
    }, true);
    wrap.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.float,.lb,.qbar,.tfq')) return; const [x, y] = this.loc(e);
      if (this.tool === 'cursor') {
        const tg = this.ordTags.find((t) => x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h);
        if (tg) { e.stopPropagation(); e.preventDefault(); cancelWork(tg.o); return; }
        const tl0 = e.pointerType === 'touch' ? 12 : 6, OL = this.orderLines().find((L) => { const yy = this.Y(L.v); return yy !== null && Math.abs(yy - y) < tl0; });
        if (OL) { e.stopPropagation(); e.preventDefault(); this.odrag = { o: OL.o, px: OL.o.px }; try { wrap.setPointerCapture(e.pointerId); } catch { /* */ } return; }
        const tl = e.pointerType === 'touch' ? 12 : 6, L = this.riskLines().find((L) => { const yy = this.Y(L.v); return yy !== null && Math.abs(yy - y) < tl; });
        if (L) { e.stopPropagation(); e.preventDefault(); this.rdrag = { L, orig: L.p.r![L.k] }; try { wrap.setPointerCapture(e.pointerId); } catch { /* */ } return; }
      }
      if (this.tool !== 'cursor' || this.hideD) return;
      const tol = e.pointerType === 'touch' ? 14 : 7, g = this.g(), W = this.el.ov.clientWidth, H = this.el.ov.clientHeight;
      const h = this.sel && !this.sel.lock && !this.lockD && handles(g, this.sel).find((q) => Math.hypot(q.x - x, q.y - y) < tol + 3);
      const d = h ? this.sel : hit(g, this.draws, x, y, tol, W, H, (xx) => this.chart.timeScale().coordinateToLogical(xx) as any);
      if (!d) { if (this.sel) this.setSel(null); return; }
      e.stopPropagation(); e.preventDefault(); this.setSel(d); if (d.lock || this.lockD) return;
      this.drag = { d, h, x0: x, y0: y, xy: d.pts.map((p) => [this.X(p.t), this.Y(p.p)]), moved: false, copy: e.ctrlKey || e.metaKey };
      try { wrap.setPointerCapture(e.pointerId); } catch { /* */ }
    }, true);
    for (const t of ['mousedown', 'touchstart']) wrap.addEventListener(t, (e) => { if (this.drag || this.rdrag || this.odrag) { e.stopPropagation(); if (t === 'touchstart') e.preventDefault(); } }, { capture: true, passive: false } as any);
    wrap.addEventListener('pointermove', (e) => {
      if (this.odrag) { const p = this.mainS?.coordinateToPrice(this.loc(e)[1]); if (p != null) this.odrag.px = this.optAt(this.odrag.o, p as number); return; }
      if (this.rdrag) { const p = this.mainS?.coordinateToPrice(this.loc(e)[1]); if (p != null) this.rdrag.L.p.r[this.rdrag.L.k] = this.riskFromChart(this.rdrag.L.p, p as number); return; }
      if (!this.drag) return; const [x, y] = this.loc(e), dx = x - this.drag.x0, dy = y - this.drag.y0; if (!this.drag.moved && Math.hypot(dx, dy) < 3) return;
      if (!this.drag.moved) { this.drag.moved = true; this.pushUndo(); if (this.drag.copy && !this.drag.h) { const c = JSON.parse(JSON.stringify(this.strip(this.drag.d))); c.id = uid(); this.draws.push(c); this.drag.d = c; this.setSel(c); } }
      const d: Drawing = this.drag.d, h = this.drag.h;
      if (h) {
        const p = this.toPt(x, y); if (!p) return;
        if (h.i === 's') d.pts[1] = { t: d.pts[1].t, p: p.p }; else if (h.i === 't') d.pts[2] = { t: d.pts[0].t, p: p.p }; else if (h.i === 'w') d.pts[1] = { t: p.t, p: d.pts[1].p };
        else if ((d.type === 'long' || d.type === 'short') && h.i === 0) { const off = p.p - d.pts[0].p; d.pts = d.pts.map((q, j) => (j ? { t: q.t, p: q.p + off } : p)); }
        else d.pts[h.i] = p;
      } else { const np = this.drag.xy.map(([a, b]: number[]) => this.toPt(a + dx, b + dy, false)); if (np.every(Boolean)) d.pts = np; }
      if (d.type === 'avwap') this.renderAvwaps();
    });
    const end = () => {
      if (this.odrag) { const { o, px } = this.odrag; this.odrag = null; moveOrder(o, px); return; }
      if (this.rdrag) {
        const { L, orig } = this.rdrag; this.rdrag = null; if (!T.pos.includes(L.p) || !L.p.r) return; const v = L.p.r[L.k], nm = L.k === 'sl' ? 'Stop' : 'Target';
        if (!valid(L.p, L.k, v)) { L.p.r[L.k] = orig; toast(`${nm} not moved: at ${f2(v)} it would fire right away.`); }
        else toast(`${nm} moved to ${UNM[L.p.r.m]} ${f2(v)}: ${money(plAt(L.p, v))} for ${L.p.q} contract${L.p.q > 1 ? 's' : ''}`);
        bump(); return;
      }
      if (this.drag) { if (this.drag.moved) this.persist(); this.drag = null; }
    };
    wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end);
  }

  // ---------- painting ----------
  cx: any = null; // this chart's own symbol / timeframe / indicators (see core/charts.ts)
  private mine = () => !this.cx || !CH.cur || CH.cur === this.cx;
  private frame = () => {
    if (this.dead) return; this.raf = requestAnimationFrame(this.frame); if (!this.mainS) return;
    if (!this.mine()) { withCx(this.cx, this.paintFrame); return; } this.paintFrame();
  };
  private paintFrame = () => {
    const ov = this.el.ov, ctx = this.ctx, dpr = devicePixelRatio || 1, W = ov.clientWidth, H = ov.clientHeight;
    if (ov.width !== Math.round(W * dpr) || ov.height !== Math.round(H * dpr)) { ov.width = Math.round(W * dpr); ov.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const ts: any = this.chart.timeScale(), pw = ts.width(), ph = this.panes.length ? H : H - (ts.height ? ts.height() : 28), g = this.g();
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    const r = ts.getVisibleLogicalRange();
    if (app.CS.sbreaks && r) { ctx.strokeStyle = hexA(this.PAL.mute, 0.5); ctx.lineWidth = 1; ctx.setLineDash([4, 4]); for (let i = Math.max(1, Math.floor(r.from)); i <= Math.min(this.bars.length - 1, Math.ceil(r.to)); i++) if (sid(this.bars[i].time) !== sid(this.bars[i - 1].time)) { const x = this.X(this.bars[i].time); if (x !== null) seg(ctx, x, 0, x, ph); } ctx.setLineDash([]); }
    for (const inst of app.inds) if (inst.id === 'vpvr' && !inst.hide && r) { const a = Math.max(0, Math.floor(r.from)), b = Math.min(this.bars.length - 1, Math.ceil(r.to)); drawProfile(g, this.bars.slice(a, b + 1), pw, (pw * inst.p.width) / 100, true, inst.p.rows, inst.p.va); }
    for (const inst of app.inds) {
      const def = IND[inst.id]; if (!def.fill || inst.hide || !inst._d || !r || inst.fill === 'none') continue; const [ka, kb, fc] = def.fill, A = inst._d[ka], Bv = inst._d[kb]; if (!A || !Bv) continue;
      const a = Math.max(0, Math.floor(r.from) - 1), b = Math.min(this.bars.length - 1, Math.ceil(r.to) + 1), top: number[][] = [], bot: number[][] = [];
      for (let i = a; i <= b; i++) { const u = A[i], l = Bv[i], x = this.X(this.bars[i].time); if (u == null || l == null || x == null) { if (top.length) { this.fillBand(ctx, top, bot, inst.fill || fc); top.length = 0; bot.length = 0; } continue; } const y1 = this.Y(u as number), y2 = this.Y(l as number); if (y1 == null || y2 == null) continue; top.push([x, y1]); bot.push([x, y2]); }
      if (top.length) this.fillBand(ctx, top, bot, inst.fill || fc);
    }
    if (r) for (const inst of app.inds) {
      const def = IND[inst.id]; if (!def.ov || inst.hide || !inst._d) continue;
      for (const [k, [, col]] of Object.entries(def.lines)) { const st = inst.st?.[k]; if (!st || st.w == null || st.w >= 1 || st.v === false || col === 'hist') continue; this.thinLine(ctx, inst._d[k], r, inst.c[k] || col, st.w, st.s ?? (def.step ? 2 : 0), !!def.step); }
    }
    if (r) for (const si of SCR.on) if (!si.hide && si.out) for (const p of si.out.plots) if (p.width < 1 && !p.pane) this.thinLine(ctx, p.values, r, p.color || app.CS.textC || this.PAL.ink, p.width, p.style === 'dashed' ? 2 : p.style === 'dotted' ? 1 : 0, p.style === 'step');
    this.paintScripts(ctx, pw, ph);
    if (!this.hideD) for (const d of this.draws) if (!d.hide) paint(g, d, d === this.sel, pw, ph);
    for (const L of this.riskLines()) {
      const y = this.Y(L.v); if (y === null) continue; const c = L.k === 'sl' ? app.CS.slC : app.CS.tpC, act = this.rdrag && this.rdrag.L.p === L.p && this.rdrag.L.k === L.k;
      ctx.strokeStyle = c; ctx.lineWidth = act ? 2 : 1.2; ctx.setLineDash([6, 4]); seg(ctx, 0, y, pw, y); ctx.setLineDash([]);
      tag(ctx, `${L.k === 'sl' ? (L.p.r!.tr > 0 ? 'TRAIL' : 'SL') : 'TP'} ${L.p.k}${L.p.cp} x${L.p.q} ≈ ${f2(this.optAt(L.p, L.v))}  ${money(L.pl)}`, 8, y, c); tag(ctx, f2(L.v), pw - 62, y, c);
    }
    // working limit orders: drag the line to change the price, click × to cancel
    this.ordTags = [];
    for (const L of this.orderLines()) {
      const y = this.Y(L.v); if (y === null) continue; const c = L.o.side === 'BUY' ? '#2962ff' : '#e91e63', act = this.odrag?.o.id === L.o.id;
      ctx.strokeStyle = c; ctx.lineWidth = act ? 2 : 1.2; ctx.setLineDash([2, 3]); seg(ctx, 0, y, pw, y); ctx.setLineDash([]);
      const w = tag(ctx, `${L.o.side === 'BUY' ? 'BUY' : 'SELL'} LMT ${L.o.n} × ${L.o.k}${L.o.cp} @ ${f2(L.px)}${L.o.live ? '' : ' (practice)'}`, 8, y, c), xx = 8 + w[2] + 3;
      const cw = tag(ctx, '×', xx, y, c); this.ordTags.push({ x: cw[0], y: cw[1], w: cw[2], h: cw[3], o: L.o }); tag(ctx, f2(L.v), pw - 62, y, c);
    }
    // entry lines: where you got in (underlying price), contracts, average price, cost and live P/L
    if (app.cur === 'SPX' || app.cur === 'SPY') for (const p of T.pos) {
      const lv = app.cur === 'SPX' ? p.u0.und : p.u0.spy, y = this.Y(lv); if (y === null || !lv) continue;
      const pl = (bidOf(p) - p.px) * 100 * p.q, c = app.CS.enC;
      ctx.strokeStyle = c; ctx.lineWidth = 1.2; ctx.setLineDash([]); seg(ctx, 0, y, pw, y);
      const w = tag(ctx, `${p.q} × ${p.k}${p.cp} @ ${f2(p.px)} · ${money(p.px * 100 * p.q)}`, 8, y, c);
      tag(ctx, `${pl >= 0 ? '+' : ''}${money(pl)}`, 8 + w[2] + 4, y, pl >= 0 ? this.PAL.up : this.PAL.dn); tag(ctx, f2(lv), pw - 62, y, c);
    }
    if (this.tool !== 'cursor' && this.hover) {
      if (this.pts.length) paint(g, { id: '', type: this.tool, pts: [...this.pts, ...(this.brushing ? [] : [this.hover])], color: this.color, w: 1.5, ext: this.tool === 'tray' ? 'right' : this.tool === 'ext' ? 'both' : 'none' }, false, pw, ph);
      const x = this.X(this.hover.t), y = this.Y(this.hover.p); if (x !== null && y !== null) { ctx.fillStyle = '#2962ff'; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill(); }
    }
    ctx.restore();
    this.paintScriptAxis(ctx, pw);
    if (app.CS.countdown && !this.rp.on && this.bars.length) {
      const b = this.bars[this.bars.length - 1], y = this.Y(b.close), left = app.tf * 60 - (Date.now() / 1000 + tz - b.time);
      if (y !== null && left > 0) { const s = Math.floor(left), p2 = (n: number) => String(n).padStart(2, '0'); tag(ctx, s >= 3600 ? `${Math.floor(s / 3600)}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}` : `${p2(Math.floor(s / 60))}:${p2(s % 60)}`, pw + 4, y + 19, b.close >= b.open ? app.CS.up : app.CS.dn); }
    }
  };

  // ---------- replay ----------
  pickReplay() { this.rp.pick = true; app.ui.replay.pick = true; app.ui.hint = 'Tap the bar where replay should start'; bump(); }
  startReplay(i: number) { this.rp.pick = false; this.rp.on = true; this.rp.idx = i; Object.assign(app.ui.replay, { pick: false, on: true }); app.ui.hint = hintFor(this.tool); this.bars = this.full.slice(0, i + 1); this.reload(); this.rpInfo(); }
  private rpInfo() { const b = this.bars[this.bars.length - 1]; app.ui.replay.info = b ? `${this.fmtT(b.time, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${this.full.length - 1 - this.rp.idx} bars left` : ''; bump(); }
  rpStep() {
    if (this.rp.idx >= this.full.length - 1) { this.rpPause(); toast('Replay reached live data'); return; }
    this.rp.idx++; this.bars = this.full.slice(0, this.rp.idx + 1); this.mainS!.update(this.mainPt(this.bars[this.bars.length - 1]));
    for (const i of app.inds) this.renderInst(i, false); this.renderAvwaps(); this.legend(); this.rpInfo();
  }
  rpPause() { app.ui.replay.play = false; clearInterval(this.rp.timer); bump(); }
  rpPlay() { app.ui.replay.play = true; clearInterval(this.rp.timer); this.rp.timer = setInterval(() => this.rpStep(), 1000 / app.ui.replay.speed); bump(); }
  exitReplay() { this.rpPause(); this.rp.on = false; this.rp.pick = false; Object.assign(app.ui.replay, { on: false, pick: false, info: '' }); app.ui.hint = hintFor(this.tool); this.reload(); bump(); }

  // ---------- scripts (ChartDesk Script indicators) ----------
  renderScripts(force: boolean) {
    const now = Date.now();
    for (const inst of SCR.on) {
      if (inst.hide) { this.dropScriptSeries(inst); continue; }
      const key = app.cur + '|' + app.tf + '|' + this.bars.length + '|' + (docOf(inst)?.src.length ?? 0) + '|' + JSON.stringify(inst.p).length;
      if (!force && inst._key === key && now - (inst._ran || 0) < Math.max(1000, (inst.out?.ms || 0) * 60)) continue; // heavy scripts refresh less often on live ticks
      inst._key = key;
      const full = force || (inst as any)._n !== this.bars.length; (inst as any)._n = this.bars.length;
      runScript(inst, this.bars, app.cur, app.tf);
      this.syncScriptSeries(inst, full);
    }
  }
  private syncScriptSeries(inst: ScriptInst, full: boolean) {
    const plots = inst.out?.plots || [], have = inst._s || (inst._s = {}), seen = new Set<string>();
    for (const p of plots) {
      seen.add(p.name); let s = have[p.name];
      const thin = p.width < 1, opt: any = { color: thin ? (p.pane ? hexA(p.color || this.PAL.ink, 0.55) : 'rgba(0,0,0,0)') : p.color || this.PAL.ink, lineWidth: Math.max(1, Math.min(4, p.width)), priceLineVisible: false, lastValueVisible: !thin || p.pane, crosshairMarkerVisible: false, lineStyle: p.style === 'dashed' ? 2 : p.style === 'dotted' ? 1 : 0, lineType: p.style === 'step' ? 1 : 0, title: '' };
      if (p.pane) { opt.priceScaleId = 'scr-' + inst.u; }
      const isNew = !s;
      if (!s) { s = have[p.name] = (this.chart as any).addLineSeries(opt); if (p.pane) this.chart.priceScale('scr-' + inst.u).applyOptions({ scaleMargins: { top: 0.75, bottom: 0.02 } }); }
      else if (full) s.applyOptions(opt);
      if (!full && !isNew) { const i = this.bars.length - 1, v = p.values[i]; if (i >= 0 && v != null) s.update({ time: this.bars[i].time, value: v } as any); continue; }
      s.setData(this.bars.map((b, i) => (p.values[i] == null ? { time: b.time } : { time: b.time, value: p.values[i] })) as any);
    }
    for (const k of Object.keys(have)) if (!seen.has(k)) { try { this.chart.removeSeries(have[k]); } catch { /* */ } delete have[k]; }
  }
  private dropScriptSeries(inst: ScriptInst) { for (const s of Object.values(inst._s || {})) try { this.chart.removeSeries(s as any); } catch { /* */ } inst._s = {}; }
  removeScript(inst: ScriptInst) { this.dropScriptSeries(inst); SCR.on = SCR.on.filter((x) => x !== inst); saveScripts(); this.legend(); bump(); }
  toggleScript(inst: ScriptInst) { inst.hide = !inst.hide; saveScripts(); this.renderScripts(true); this.legend(); bump(); }
  private paintScripts(ctx: CanvasRenderingContext2D, pw: number, ph: number) {
    const ink = app.CS.textC || this.PAL.ink, col = (c: string) => (!c || c === 'auto' ? ink : c), dash = (s: string) => (s === 'dashed' ? [6, 4] : s === 'dotted' ? [2, 3] : []);
    for (const inst of SCR.on) {
      if (inst.hide || !inst.out) continue;
      for (const o of inst.out.objs) {
        if (o.hidden) continue;
        if (o.kind === 'line') {
          let x1 = this.X(o.x1), x2 = this.X(o.x2); const y1 = this.Y(o.y1), y2 = this.Y(o.y2); if (x1 == null || x2 == null || y1 == null || y2 == null || !o.width) continue;
          ctx.strokeStyle = col(o.color); ctx.lineWidth = o.width; ctx.setLineDash(dash(o.style));
          if (x1 === x2 && o.extend === 'both') { seg(ctx, x1, 0, x1, ph); continue; }
          let a = [x1, y1], b = [x2, y2];
          if (o.extend !== 'none' && x1 !== x2) { const k = (y2 - y1) / (x2 - x1); if (o.extend === 'right' || o.extend === 'both') b = [pw, y1 + k * (pw - x1)]; if (o.extend === 'left' || o.extend === 'both') a = [0, y1 - k * x1]; }
          seg(ctx, a[0], a[1], b[0], b[1]);
        } else if (o.kind === 'hline') {
          const y = this.Y(o.y); if (y == null || !o.width) continue; ctx.strokeStyle = col(o.color); ctx.lineWidth = o.width; ctx.setLineDash(dash(o.style)); seg(ctx, 0, y, pw, y);
        } else if (o.kind === 'box') {
          let x1 = this.X(o.x1), x2 = this.X(o.x2); const y1 = this.Y(o.top), y2 = this.Y(o.bottom); if (x1 == null || x2 == null || y1 == null || y2 == null) continue;
          if (o.extend === 'both' || o.extend === 'left') x1 = 0; if (o.extend === 'both' || o.extend === 'right') x2 = pw;
          const x = Math.min(x1, x2), w = Math.abs(x2 - x1), y = Math.min(y1, y2), h = Math.max(1, Math.abs(y2 - y1));
          if (o.fill !== 'none') { ctx.fillStyle = col(o.fill); ctx.fillRect(x, y, w, h); }
          if (o.border !== 'none' && o.borderWidth > 0) { ctx.setLineDash([]); ctx.strokeStyle = col(o.border); ctx.lineWidth = o.borderWidth; ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h)); }
        } else if (o.kind === 'label') {
          const x = this.X(o.x), y = this.Y(o.y); if (x == null || y == null || !o.text) continue;
          ctx.font = `${o.size}px -apple-system,Roboto,sans-serif`; const w = ctx.measureText(o.text).width, hgt = o.size + 4, pad = 4;
          let lx = x - w / 2, ly = y; if (o.style === 'up') ly = y + hgt / 2 + 3; else if (o.style === 'down') ly = y - hgt / 2 - 3; else if (o.style === 'right') lx = x - w - 6; else if (o.style === 'left') lx = x + 6;
          if (o.bg) { ctx.fillStyle = o.bg; ctx.fillRect(lx - pad, ly - hgt / 2, w + pad * 2, hgt); }
          ctx.fillStyle = col(o.color); ctx.textBaseline = 'middle'; ctx.fillText(o.text, lx, ly); ctx.textBaseline = 'alphabetic';
        }
      }
      ctx.setLineDash([]);
      const tb = inst.out.table;
      if (tb && tb.rows.length) {
        ctx.font = '11px -apple-system,Roboto,sans-serif'; const rh = 18, cw = Math.max(...tb.rows.flat().map((t) => ctx.measureText(String(t)).width)) + 14, cols = Math.max(...tb.rows.map((r) => r.length)), W = cw * cols, H = rh * tb.rows.length;
        const P = tb.pos, x = P.endsWith('left') ? 10 : P.endsWith('center') ? (pw - W) / 2 : pw - W - 10, y = P.startsWith('top') ? 10 : P.startsWith('bottom') ? ph - H - 10 : (ph - H) / 2;
        if (tb.bg) { ctx.fillStyle = col(tb.bg); ctx.fillRect(x, y, W, H); }
        tb.rows.forEach((r, i) => r.forEach((t, j) => { ctx.fillStyle = col(tb.colors?.[i]?.[j] || tb.color); ctx.textBaseline = 'middle'; ctx.fillText(String(t), x + j * cw + 7, y + i * rh + rh / 2); }));
        ctx.textBaseline = 'alphabetic';
        if (tb.border !== 'none') { ctx.strokeStyle = col(tb.border); ctx.lineWidth = 1; ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(W), Math.round(H)); for (let i = 1; i < tb.rows.length; i++) seg(ctx, x, Math.round(y + i * rh) + 0.5, x + W, Math.round(y + i * rh) + 0.5); }
      }
    }
  }
  private thinLine(ctx: CanvasRenderingContext2D, a: any[] | undefined, r: any, color: string, w: number, style: number, step: boolean) {
    if (!a) return; const i0 = Math.max(0, Math.floor(r.from) - 1), i1 = Math.min(this.bars.length - 1, Math.ceil(r.to) + 1);
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash(style === 2 ? [6, 4] : style === 1 ? [2, 3] : []); ctx.beginPath(); let on = false, py = 0;
    for (let i = i0; i <= i1; i++) { const v = a[i], x = this.X(this.bars[i].time); if (v == null || x == null) { on = false; continue; } const y = this.Y(v); if (y == null) { on = false; continue; } if (!on) { ctx.moveTo(x, y); on = true; } else { if (step) ctx.lineTo(x, py); ctx.lineTo(x, y); } py = y; }
    ctx.stroke(); ctx.setLineDash([]);
  }
  private fillBand(ctx: CanvasRenderingContext2D, top: number[][], bot: number[][], c: string) { ctx.fillStyle = c; ctx.beginPath(); top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); for (let i = bot.length - 1; i >= 0; i--) ctx.lineTo(bot[i][0], bot[i][1]); ctx.closePath(); ctx.fill(); }
  private paintScriptAxis(ctx: CanvasRenderingContext2D, pw: number) {
    const ink = app.CS.textC || this.PAL.ink;
    for (const inst of SCR.on) { if (inst.hide || !inst.out) continue; for (const o of inst.out.objs) if (o.kind === 'hline' && !o.hidden && o.axis) { const y = this.Y(o.y); if (y != null) tag(ctx, f2(o.y), pw + 4, y, (o.color && o.color !== 'auto' ? o.color : ink).replace(/rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)/, 'rgb($1,$2,$3)')); } }
  }

  // ---------- execution markers: your buys and sells on the candles, like TradingView ----------
  private mkKey = ''; fillsAt = new Map<number, string[]>();
  markers() {
    if (!this.mainS) return; const out: any[] = [], step = app.tf * 60;
    if ((app.cur === 'SPX' || app.cur === 'SPY') && this.bars.length) {
      const first = this.bars[0].time, last = this.bars[this.bars.length - 1].time, byBar = new Map<string, any>();
      for (const f of T.fills) {
        if (!f.symbol?.startsWith('SPY')) continue;
        const ct = Math.floor(f.t / 1000) + tz, bt = Math.floor(ct / step) * step; if (bt < first || bt > last) continue;
        const m = /([CP])(\d{8})$/.exec(f.symbol), name = m ? `${+m[2] / 1000}${m[1]}` : '', key = bt + f.side + name, prev = byBar.get(key);
        if (prev) { prev.qty += f.qty; prev.cost += f.qty * f.price; continue; }
        byBar.set(key, { time: bt, side: f.side, name, qty: f.qty, cost: f.qty * f.price });
      }
      this.fillsAt = new Map(); for (const m of byBar.values()) { const a = this.fillsAt.get(m.time) || []; a.push(`${m.side === 'BUY' ? 'Bought' : 'Sold'} ${m.qty} ${m.name} @ ${f2(m.cost / m.qty)}`); this.fillsAt.set(m.time, a); }
      // Small arrows only, so they never cover the candles; hover a bar to read the fill in the legend
      if (app.CS.execs !== false) for (const m of byBar.values()) out.push({ time: m.time, position: m.side === 'BUY' ? 'belowBar' : 'aboveBar', shape: m.side === 'BUY' ? 'arrowUp' : 'arrowDown', size: 0.6, color: m.side === 'BUY' ? '#2962ff' : '#e91e63' });
      out.sort((a, b) => a.time - b.time);
    }
    const k = JSON.stringify(out); if (k === this.mkKey) return; this.mkKey = k; try { (this.mainS as any).setMarkers(out); } catch { /* */ }
  }

  // ---------- misc ----------
  scrollLive() { this.chart.timeScale().scrollToRealTime(); }
  reset() { app.ui.sc.auto = true; this.setScale(app.ui.sc.mode, true); this.chart.timeScale().resetTimeScale(); this.chart.timeScale().scrollToRealTime(); bump(); }
  showRange(days: number) { if (!this.bars.length) return; const last = this.bars[this.bars.length - 1].time, from = days ? Math.max(0, this.bars.findIndex((x) => x.time >= last - days * 86400)) : 0; this.chart.timeScale().setVisibleLogicalRange({ from, to: this.bars.length - 1 + 6 } as any); }
  screenshot(): string | null {
    try {
      const c = this.chart.takeScreenshot(), W = 420, h = Math.round((c.height * W) / c.width) || 236, o = document.createElement('canvas'); o.width = W; o.height = h;
      const x = o.getContext('2d')!; x.drawImage(c, 0, 0, W, h); const ov = this.el.ov; if (ov.clientWidth) x.drawImage(ov, 0, 0, W, (ov.clientHeight * W) / ov.clientWidth);
      return o.toDataURL('image/jpeg', 0.6);
    } catch { return null; }
  }
  bidOf = bidOf; et = et;
}
