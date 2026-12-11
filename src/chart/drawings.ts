// Drawing tools. Every drawing is turned into segments, fills, ellipses and labels,
// which are used both to paint it and to hit-test it.
import { Bar } from '../core/bars';
import { f2, hexA } from '../core/util';

export interface Pt { t: number; p: number }
export interface Drawing { id: string; type: string; pts: Pt[]; color: string; fillC?: string; textC?: string; w?: number; dash?: number; ext?: string; fill?: boolean; text?: string; lock?: boolean; hide?: boolean; _o?: any; _ai?: number; _v?: any[] }

// key: [name, icon, points] (0 = freehand brush, -1 = until you finish)
export const TD: Record<string, [string, string, number]> = {
  cursor: ['Cross', 'cursor', 0],
  trend: ['Trend line', 'trend', 2], tray: ['Ray', 'tray', 2], ext: ['Extended line', 'ext', 2], arrow: ['Arrow', 'arrow', 2], hline: ['Horizontal line', 'hline', 1], ray: ['Horizontal ray', 'ray', 1],
  vline: ['Vertical line', 'vline', 1], cross: ['Cross line', 'crossl', 1], channel: ['Parallel channel', 'channel', 3], path: ['Path', 'path', -1],
  fib: ['Fib retracement', 'fib', 2], fibext: ['Trend-based Fib extension', 'fibext', 3], pitch: ['Pitchfork', 'pitch', 3], gann: ['Gann fan', 'gann', 2],
  xabcd: ['XABCD pattern', 'xabcd', 5], abcd: ['ABCD pattern', 'abcd', 4], hs: ['Head and shoulders', 'hs', 7], elliott: ['Elliott impulse wave', 'elliott', 6],
  long: ['Long position', 'long', 2], short: ['Short position', 'short', 2], measure: ['Price & date range', 'measure', 2], daterange: ['Date range', 'daterange', 2], avwap: ['Anchored VWAP', 'avwap', 1], vp: ['Fixed range volume profile', 'vp', 2],
  rect: ['Rectangle', 'rect', 2], ellipse: ['Ellipse', 'ellipse', 2], triangle: ['Triangle', 'triangle', 3], brush: ['Brush', 'brush', 0],
  text: ['Text', 'text', 1], callout: ['Callout', 'callout', 2], plabel: ['Price label', 'plabel', 1], arrowup: ['Arrow mark up', 'arrowup', 1], arrowdn: ['Arrow mark down', 'arrowdn', 1],
};
export const GROUPS: [string, string, string[]][] = [
  ['lines', 'Lines', ['trend', 'tray', 'ext', 'arrow', 'hline', 'ray', 'vline', 'cross', 'channel', 'path']], ['fibs', 'Fib & Gann', ['fib', 'fibext', 'pitch', 'gann']],
  ['pats', 'Patterns', ['xabcd', 'abcd', 'hs', 'elliott']], ['meas', 'Forecasting & measure', ['long', 'short', 'measure', 'daterange', 'avwap', 'vp']],
  ['shapes', 'Shapes', ['rect', 'ellipse', 'triangle', 'brush']], ['texts', 'Text & marks', ['text', 'callout', 'plabel', 'arrowup', 'arrowdn']],
];
const HINTN: Record<number, string> = { 1: 'Tap a point', 2: 'Tap the start, then the end', 3: 'Tap 3 points', 4: 'Tap 4 points', 5: 'Tap 5 points: X, A, B, C, D', 6: 'Tap 6 points: 0 to 5', 7: 'Tap 7 points: start, left shoulder, neck, head, neck, right shoulder, end' };
const HINT: Record<string, string> = { long: 'Tap entry, then stop. Drag the green handle to move the target', short: 'Tap entry, then stop. Drag the green handle to move the target',
  channel: 'Tap the start and end of one side, then where the other side goes', path: 'Tap points. Tap the last point again (or press Enter) to finish', brush: 'Drag to draw',
  fibext: 'Tap the trend start, trend end, then the pullback', pitch: 'Tap the handle, then the two swing points', avwap: 'Tap the anchor candle', vp: 'Tap the first and last bar of the range' };
export const hintFor = (k: string) => (k === 'cursor' ? '' : HINT[k] || HINTN[TD[k][2]] || '');
export const EXT = ['trend', 'tray', 'ext', 'channel', 'fib'], FILL = ['rect', 'ellipse', 'triangle', 'channel'], TXT = ['text', 'callout'], PRICEL = ['hline', 'ray', 'cross', 'plabel'];

export interface Ctx { ctx: CanvasRenderingContext2D; X(t: number): number | null; Y(p: number): number | null; t2l(t: number): number; bars: Bar[]; tf: number; PAL: Record<string, string> }

const dSeg = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => { const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy; let t = l ? ((px - x1) * dx + (py - y1) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - x1 - t * dx, py - y1 - t * dy); };
function extend(x1: number, y1: number, x2: number, y2: number, W: number, H: number, mode: string): [number, number, number, number] {
  if (mode === 'none' || (x1 === x2 && y1 === y2)) return [x1, y1, x2, y2];
  const dx = x2 - x1, dy = y2 - y1, L = (Math.max(W, H) * 4) / Math.hypot(dx, dy), lf = mode === 'left' || mode === 'both', rt = mode === 'right' || mode === 'both';
  return [lf ? x1 - dx * L : x1, lf ? y1 - dy * L : y1, rt ? x2 + dx * L : x2, rt ? y2 + dy * L : y2];
}
export function posLv(p: Pt[]) { const e = p[0].p, s = (p[1] || p[0]).p, tg = p[2] ? p[2].p : e + 2 * (e - s); return { e, s, tg }; }
const posX2 = (x1: number, x2: number) => (x2 > x1 + 10 ? x2 : x1 + 120);
const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1], FIBC = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86'], FIBX = [0, 0.382, 0.618, 1, 1.272, 1.618, 2, 2.618];
const ratio = (a: number, b: number) => (Math.abs(b) < 1e-9 ? '—' : Math.abs(a / b).toFixed(3));

type XYp = [number, number];
const fillOf = (d: Drawing, a: number) => d.fillC || hexA(d.color, a);
export function build(g: Ctx, d: Drawing, W: number, H: number) {
  const o: any = { s: [], f: [], e: [], t: [] }, c = d.color, P = d.pts.map((q) => { const x = g.X(q.t), y = g.Y(q.p); return x === null || y === null ? null : ([x, y] as XYp); });
  if (P.some((q) => !q)) return o;
  const [a, b, cc] = P as XYp[];
  const S = (x1: number, y1: number, x2: number, y2: number, col?: string | null, dash?: number) => o.s.push([x1, y1, x2, y2, col, dash]);
  const F = (poly: XYp[], col: string | null) => o.f.push([poly, col]), Tg = (t: string, x: number, y: number, bg: string | null, fg?: string) => o.t.push([t, x, y, bg, fg]);
  const poly = () => { for (let i = 1; i < P.length; i++) S(P[i - 1]![0], P[i - 1]![1], P[i]![0], P[i]![1]); };
  const XY = (q: Pt) => { const x = g.X(q.t), y = g.Y(q.p); return x === null || y === null ? null : ([x, y] as XYp); };
  const pr = d.pts.map((q) => q.p);
  switch (d.type) {
    case 'trend': case 'tray': case 'ext': S(...extend(a[0], a[1], b[0], b[1], W, H, d.ext || 'none')); break;
    case 'arrow': { S(a[0], a[1], b[0], b[1]); const an = Math.atan2(b[1] - a[1], b[0] - a[0]); for (const s of [-0.45, 0.45]) S(b[0], b[1], b[0] - 12 * Math.cos(an + s), b[1] - 12 * Math.sin(an + s)); break; }
    case 'hline': S(0, a[1], W, a[1]); Tg(f2(pr[0]), W - 62, a[1], c); break;
    case 'ray': S(a[0], a[1], W, a[1]); Tg(f2(pr[0]), Math.max(a[0] + 4, W - 62), a[1], c); break;
    case 'vline': S(a[0], 0, a[0], H); break;
    case 'cross': S(0, a[1], W, a[1]); S(a[0], 0, a[0], H); Tg(f2(pr[0]), W - 62, a[1], c); break;
    case 'channel': {
      if (!cc) break; const l0 = g.t2l(d.pts[0].t), l1 = g.t2l(d.pts[1].t), l2 = g.t2l(d.pts[2].t), base = pr[0] + (pr[1] - pr[0]) * (l1 === l0 ? 0 : (l2 - l0) / (l1 - l0)), off = pr[2] - base;
      const a2 = XY({ t: d.pts[0].t, p: pr[0] + off }), b2 = XY({ t: d.pts[1].t, p: pr[1] + off }); if (!a2 || !b2) break;
      const m = d.ext || 'none', L1 = extend(a[0], a[1], b[0], b[1], W, H, m), L2 = extend(a2[0], a2[1], b2[0], b2[1], W, H, m);
      S(...L1); S(...L2); S((L1[0] + L2[0]) / 2, (L1[1] + L2[1]) / 2, (L1[2] + L2[2]) / 2, (L1[3] + L2[3]) / 2, null, 1);
      if (d.fill !== false) F([[L1[0], L1[1]], [L1[2], L1[3]], [L2[2], L2[3]], [L2[0], L2[1]]], fillOf(d, 0.1)); break;
    }
    case 'path': case 'brush': poly(); break;
    case 'fib': {
      const l = Math.min(a[0], b[0]), r = d.ext === 'right' || d.ext === 'both' ? W : Math.max(a[0], b[0], l + 60);
      FIB.forEach((f, j) => {
        const p = pr[1] + (pr[0] - pr[1]) * f, y = g.Y(p); if (y === null) return; const pn = FIB[j + 1];
        if (pn !== undefined) { const y2 = g.Y(pr[1] + (pr[0] - pr[1]) * pn); if (y2 !== null) F([[l, y], [r, y], [r, y2], [l, y2]], hexA(FIBC[j + 1], 0.09)); }
        S(l, y, r, y, FIBC[j]); Tg(`${f} (${f2(p)})`, l + 2, y - 9, null, FIBC[j]);
      });
      S(a[0], a[1], b[0], b[1], null, 1); break;
    }
    case 'fibext': {
      if (!cc) break; const mv = pr[1] - pr[0], l = cc[0], r = Math.max(cc[0] + Math.abs(b[0] - a[0]), l + 80); S(a[0], a[1], b[0], b[1], null, 1); S(b[0], b[1], cc[0], cc[1], null, 1);
      FIBX.forEach((f, j) => { const p = pr[2] + mv * f, y = g.Y(p); if (y === null) return; S(l, y, r, y, FIBC[j % 7]); Tg(`${f} (${f2(p)})`, l + 2, y - 9, null, FIBC[j % 7]); }); break;
    }
    case 'pitch': {
      if (!cc) break; const m = [(b[0] + cc[0]) / 2, (b[1] + cc[1]) / 2], dx = m[0] - a[0], dy = m[1] - a[1], k = (Math.max(W, H) * 4) / (Math.hypot(dx, dy) || 1);
      S(a[0], a[1], m[0] + dx * k, m[1] + dy * k); S(b[0], b[1], b[0] + dx * k, b[1] + dy * k); S(cc[0], cc[1], cc[0] + dx * k, cc[1] + dy * k); S(b[0], b[1], cc[0], cc[1]);
      F([[b[0], b[1]], [b[0] + dx * k, b[1] + dy * k], [cc[0] + dx * k, cc[1] + dy * k], [cc[0], cc[1]]], hexA(c, 0.08)); break;
    }
    case 'gann': {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      for (const [r, l] of [[8, '1x8'], [4, '1x4'], [3, '1x3'], [2, '1x2'], [1, '1x1'], [0.5, '2x1'], [1 / 3, '3x1'], [0.25, '4x1'], [0.125, '8x1']] as [number, string][]) {
        const k = (Math.max(W, H) * 4) / (Math.hypot(dx, dy * r) || 1); S(a[0], a[1], a[0] + dx * k, a[1] + dy * r * k, r === 1 ? c : hexA(c, 0.6)); Tg(l, a[0] + dx + 3, a[1] + dy * r, null, c);
      }
      break;
    }
    case 'xabcd': case 'abcd': case 'hs': case 'elliott': {
      poly();
      const L = d.type === 'xabcd' ? ['X', 'A', 'B', 'C', 'D'] : d.type === 'abcd' ? ['A', 'B', 'C', 'D'] : d.type === 'hs' ? ['', 'LS', '', 'Head', '', 'RS', ''] : ['0', '1', '2', '3', '4', '5'];
      const PP = P as XYp[];
      const rl = (pairs: [number, number, string][]) => { for (const [i, j, t] of pairs) { if (!PP[i] || !PP[j]) continue; S(PP[i][0], PP[i][1], PP[j][0], PP[j][1], null, 1); Tg(t, (PP[i][0] + PP[j][0]) / 2 - 14, (PP[i][1] + PP[j][1]) / 2, null, c); } };
      if (d.type === 'xabcd' && PP.length >= 5) { F([PP[0], PP[1], PP[2]], hexA(c, 0.12)); F([PP[2], PP[3], PP[4]], hexA(c, 0.12)); rl([[0, 2, ratio(pr[2] - pr[1], pr[1] - pr[0])], [1, 3, ratio(pr[3] - pr[2], pr[2] - pr[1])], [2, 4, ratio(pr[4] - pr[3], pr[3] - pr[2])], [0, 4, ratio(pr[4] - pr[1], pr[1] - pr[0])]]); }
      if (d.type === 'abcd' && PP.length >= 4) rl([[0, 2, ratio(pr[2] - pr[1], pr[1] - pr[0])], [1, 3, ratio(pr[3] - pr[2], pr[2] - pr[1])]]);
      if (d.type === 'hs' && PP.length >= 7) { const n1 = PP[2], n2 = PP[4], k = (n2[1] - n1[1]) / (n2[0] - n1[0] || 1), yl = (x: number) => n1[1] + k * (x - n1[0]); S(PP[0][0], yl(PP[0][0]), PP[6][0], yl(PP[6][0]), g.PAL.dn); F([PP[2], PP[3], PP[4]], hexA(c, 0.12)); }
      PP.forEach((q, i) => { if (!L[i]) return; const nb = PP[i - 1] || PP[i + 1] || q, up = q[1] <= nb[1]; Tg(L[i], q[0] - 6, q[1] + (up ? -14 : 14), c, '#fff'); });
      break;
    }
    case 'long': case 'short': {
      const L = posLv(d.pts), x2 = posX2(a[0], b[0]), ye = g.Y(L.e), ys = g.Y(L.s), yt = g.Y(L.tg); if (ye === null || ys === null || yt === null) break;
      F([[a[0], ye], [x2, ye], [x2, ys], [a[0], ys]], hexA(g.PAL.dn, 0.2)); F([[a[0], ye], [x2, ye], [x2, yt], [a[0], yt]], hexA(g.PAL.up, 0.2)); S(a[0], ye, x2, ye, g.PAL.mute);
      const bad = (d.type === 'long' && (L.s >= L.e || L.tg <= L.e)) || (d.type === 'short' && (L.s <= L.e || L.tg >= L.e)), rr = Math.abs(L.tg - L.e) / Math.abs(L.e - L.s || 1);
      Tg(bad ? 'Stop or target on the wrong side' : `Target ${f2(L.tg)} (${f2(Math.abs(L.tg - L.e))}, ${f2((Math.abs(L.tg - L.e) / L.e) * 100)}%)`, a[0] + 2, yt + (yt < ye ? -12 : 12), bad ? g.PAL.dn : g.PAL.up);
      Tg(`Stop ${f2(L.s)} (${f2(Math.abs(L.e - L.s))})  R:R ${rr.toFixed(2)}`, a[0] + 2, ys + (ys > ye ? 12 : -12), g.PAL.dn); break;
    }
    case 'measure': {
      const dp = pr[1] - pr[0], dl = Math.round(g.t2l(d.pts[1].t) - g.t2l(d.pts[0].t)), col = dp >= 0 ? '#2962ff' : g.PAL.dn, m = Math.round(Math.abs(dl) * g.tf);
      F([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]], hexA(col, 0.15)); S((a[0] + b[0]) / 2, a[1], (a[0] + b[0]) / 2, b[1], col); S(a[0], (a[1] + b[1]) / 2, b[0], (a[1] + b[1]) / 2, col);
      Tg(`${dp >= 0 ? '+' : ''}${f2(dp)} (${f2((dp / pr[0]) * 100)}%) · ${dl} bars, ${m >= 60 ? Math.floor(m / 60) + 'h ' : ''}${m % 60}m`, Math.min(a[0], b[0]), Math.max(a[1], b[1]) + 14, col); break;
    }
    case 'daterange': {
      const dl = Math.round(g.t2l(d.pts[1].t) - g.t2l(d.pts[0].t)), m = Math.round(Math.abs(dl) * g.tf), my = (a[1] + b[1]) / 2, an = b[0] >= a[0] ? 1 : -1;
      F([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]], hexA(c, 0.13)); S(a[0], my, b[0], my, c); S(b[0], my, b[0] - 8 * an, my - 5, c); S(b[0], my, b[0] - 8 * an, my + 5, c);
      Tg(`${dl} bars · ${m >= 1440 ? Math.floor(m / 1440) + 'd ' : ''}${m % 1440 >= 60 ? Math.floor((m % 1440) / 60) + 'h ' : ''}${m % 60}m`, Math.min(a[0], b[0]), Math.max(a[1], b[1]) + 14, c); break;
    }
    case 'avwap': {
      // just the line, like TradingView (the anchor handle shows when it's selected)
      let px: number | null = null, py: number | null = null;
      for (const v of d._v || []) { const x = g.X(v.time), y = g.Y(v.value); if (x != null && y != null && px != null && py != null && x >= -50 && px <= W + 50) S(px, py, x, y, c); px = x; py = y; }
      break;
    }
    case 'vp': {
      const l0 = Math.max(0, Math.round(g.t2l(Math.min(d.pts[0].t, d.pts[1].t)))), l1 = Math.min(g.bars.length - 1, Math.round(g.t2l(Math.max(d.pts[0].t, d.pts[1].t))));
      const xa = Math.min(a[0], b[0]), xb = Math.max(a[0], b[0]); o.prof = [g.bars.slice(l0, l1 + 1), xa, (xb - xa) * 0.7, false];
      F([[xa, 0], [xb, 0], [xb, H], [xa, H]], hexA(c, 0.04)); S(xa, 0, xa, H, hexA(c, 0.4)); S(xb, 0, xb, H, hexA(c, 0.4)); break;
    }
    case 'rect': F([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]], d.fill !== false ? fillOf(d, 0.14) : null); S(a[0], a[1], b[0], a[1]); S(b[0], a[1], b[0], b[1]); S(b[0], b[1], a[0], b[1]); S(a[0], b[1], a[0], a[1]); break;
    case 'ellipse': o.e.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, d.fill !== false ? fillOf(d, 0.14) : null]); break;
    case 'triangle': if (cc) { F([a, b, cc], d.fill !== false ? fillOf(d, 0.14) : null); S(a[0], a[1], b[0], b[1]); S(b[0], b[1], cc[0], cc[1]); S(cc[0], cc[1], a[0], a[1]); } break;
    case 'text': Tg(d.text || 'Text', a[0], a[1], null, c); break;
    case 'callout': S(a[0], a[1], b[0], b[1]); Tg(d.text || 'Note', b[0], b[1], c, '#fff'); break;
    case 'plabel': Tg(f2(pr[0]), a[0] + 8, a[1] - 14, c, '#fff'); S(a[0], a[1], a[0] + 8, a[1] - 8); break;
    case 'arrowup': F([[a[0], a[1] + 4], [a[0] - 8, a[1] + 16], [a[0] - 3, a[1] + 16], [a[0] - 3, a[1] + 28], [a[0] + 3, a[1] + 28], [a[0] + 3, a[1] + 16], [a[0] + 8, a[1] + 16]], c); break;
    case 'arrowdn': F([[a[0], a[1] - 4], [a[0] - 8, a[1] - 16], [a[0] - 3, a[1] - 16], [a[0] - 3, a[1] - 28], [a[0] + 3, a[1] - 28], [a[0] + 3, a[1] - 16], [a[0] + 8, a[1] - 16]], c); break;
  }
  return o;
}

export function tag(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, bg: string | null, fg = '#fff') {
  ctx.font = `${bg ? '600 11px' : '12px'} -apple-system,Roboto,sans-serif`; const w = ctx.measureText(t).width + (bg ? 10 : 0);
  if (bg) { ctx.fillStyle = bg; ctx.beginPath(); (ctx as any).roundRect ? (ctx as any).roundRect(x, y - 9, w, 18, 3) : ctx.rect(x, y - 9, w, 18); ctx.fill(); }
  ctx.fillStyle = fg; ctx.fillText(t, x + (bg ? 5 : 0), y + 4); return [x, y - 9, w, 18];
}
export function seg(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
const DASH = [[], [6, 4], [2, 3]];

export function drawProfile(g: Ctx, list: Bar[], x0: number, wMax: number, right: boolean, rows = 24, va = 70) {
  const ctx = g.ctx; if (!list.length || wMax < 8) return; let lo = Infinity, hi = -Infinity;
  for (const b of list) { lo = Math.min(lo, b.low); hi = Math.max(hi, b.high); } if (hi <= lo) return;
  const h = (hi - lo) / rows, up = Array(rows).fill(0), dn = Array(rows).fill(0);
  for (const b of list) { const i0 = Math.max(0, Math.min(rows - 1, Math.floor((b.low - lo) / h))), i1 = Math.max(0, Math.min(rows - 1, Math.floor((b.high - lo) / h))), v = b.volume / (i1 - i0 + 1); for (let i = i0; i <= i1; i++) (b.close >= b.open ? up : dn)[i] += v; }
  const tot = up.map((u, i) => u + dn[i]), mx = Math.max(...tot), sum = tot.reduce((a, b) => a + b, 0); const poc = tot.indexOf(mx); let lo2 = poc, hi2 = poc, acc = tot[poc];
  while (acc < (sum * va) / 100 && (lo2 > 0 || hi2 < rows - 1)) { const nl = lo2 > 0 ? tot[lo2 - 1] : -1, nh = hi2 < rows - 1 ? tot[hi2 + 1] : -1; if (nh >= nl) acc += tot[++hi2]; else acc += tot[--lo2]; }
  for (let i = 0; i < rows; i++) {
    const yt = g.Y(lo + (i + 1) * h), yb = g.Y(lo + i * h); if (yt === null || yb === null) continue;
    const inVA = i >= lo2 && i <= hi2, lu = (up[i] / mx) * wMax, ld = (dn[i] / mx) * wMax, hg = Math.max(1, yb - yt - 1), xs = right ? x0 - lu - ld : x0;
    ctx.fillStyle = hexA(g.PAL.up, inVA ? 0.45 : 0.2); ctx.fillRect(xs, yt, lu, hg); ctx.fillStyle = hexA(g.PAL.dn, inVA ? 0.45 : 0.2); ctx.fillRect(xs + lu, yt, ld, hg);
  }
  const yp = g.Y(lo + (poc + 0.5) * h); if (yp !== null) { ctx.strokeStyle = '#ff9800'; ctx.lineWidth = 1.5; ctx.setLineDash([]); seg(ctx, right ? x0 - wMax : x0, yp, right ? x0 : x0 + wMax / 0.7, yp); }
}

export function handles(g: Ctx, d: Drawing) {
  if (d.type === 'brush') return [];
  const P = d.pts.map((q) => { const x = g.X(q.t), y = g.Y(q.p); return x === null || y === null ? null : ([x, y] as XYp); }); if (P.some((q) => !q)) return [];
  if (d.type === 'long' || d.type === 'short') { const L = posLv(d.pts), a = P[0]!; return [{ x: a[0], y: g.Y(L.e)!, i: 0 as any }, { x: a[0], y: g.Y(L.s)!, i: 's' }, { x: a[0], y: g.Y(L.tg)!, i: 't' }, { x: posX2(a[0], P[1]![0]), y: g.Y(L.e)!, i: 'w' }]; }
  return P.map((q, i) => ({ x: q![0], y: q![1], i: i as any }));
}
export function paint(g: Ctx, d: Drawing, on: boolean, W: number, H: number) {
  const ctx = g.ctx, o = build(g, d, W, H); ctx.lineWidth = (d.w || 1.5) + (on ? 0.6 : 0);
  for (const [p, col] of o.f) { if (!col) continue; ctx.fillStyle = col; ctx.beginPath(); p.forEach(([x, y]: XYp, i: number) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); }
  for (const [x1, y1, x2, y2, col, dash] of o.s) { ctx.strokeStyle = col || d.color; ctx.setLineDash(dash ? [4, 4] : DASH[d.dash || 0]); seg(ctx, x1, y1, x2, y2); }
  ctx.setLineDash([]);
  for (const [cx, cy, rx, ry, fill] of o.e) {
    ctx.beginPath(); ctx.ellipse(cx, cy, Math.max(rx, 0.5), Math.max(ry, 0.5), 0, 0, 7);
    if (d.type === 'avwap') { ctx.fillStyle = d.color; ctx.fill(); } else { if (fill) { ctx.fillStyle = fill; ctx.fill(); } ctx.strokeStyle = d.color; ctx.stroke(); }
  }
  if (o.prof) drawProfile(g, ...(o.prof as [Bar[], number, number, boolean]));
  o.tb = o.t.map(([t, x, y, bg, fg]: any) => tag(ctx, t, x, y, bg, d.textC || fg || d.color)); d._o = o;
  if (on) { ctx.fillStyle = g.PAL.bg; ctx.lineWidth = 2; for (const q of handles(g, d)) { ctx.strokeStyle = q.i === 't' ? g.PAL.up : q.i === 's' ? g.PAL.dn : d.color; ctx.beginPath(); ctx.arc(q.x, q.y, 5, 0, 7); ctx.fill(); ctx.stroke(); } }
}
const inPoly = (x: number, y: number, p: XYp[]) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) c = !c; } return c; };
export function hit(g: Ctx, draws: Drawing[], x: number, y: number, tol: number, W: number, H: number, lToX: (x: number) => number | null) {
  let best: Drawing | null = null, bd = tol;
  for (const d of draws) {
    if (d.hide) continue; const o = d._o || build(g, d, W, H); let dist = 99;
    for (const [x1, y1, x2, y2] of o.s) dist = Math.min(dist, dSeg(x, y, x1, y1, x2, y2));
    for (const [p, col] of o.f) if (col && inPoly(x, y, p)) dist = Math.min(dist, d.type === 'vp' ? tol - 1 : 2);
    for (const [cx, cy, rx, ry, fill] of o.e) { const k = Math.hypot((x - cx) / (rx || 1), (y - cy) / (ry || 1)); dist = Math.min(dist, fill && k < 1 ? 2 : Math.abs(k - 1) * Math.min(rx || 4, ry || 4)); }
    for (const [bx, by, bw, bh] of o.tb || []) if (x >= bx - 3 && x <= bx + bw + 3 && y >= by - 3 && y <= by + bh + 3) dist = 0;
    if (d.type === 'avwap' && d._v) { const li = lToX(x); if (li != null) { const v = d._v[Math.round(li) - (d._ai || 0)]; if (v) { const yy = g.Y(v.value); if (yy !== null) dist = Math.min(dist, Math.abs(yy - y)); } } }
    if (dist < bd) { bd = dist; best = d; }
  }
  return best;
}
