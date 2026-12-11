// Positions, stop/target management, daily limits and the trade journal.
// Stops and targets are watched by the app (like futures order brackets) and fire a sell at the bid.
// Practice mode fills locally. Live mode sends orders to Schwab through the helper.
import { app, bump, toast } from './app';
import { RATIO } from './feed';
import { cname, exps, greeks, occ, quote } from './options';
import { beep, f2, load, money, save, uid } from './util';

export type Mode = 'und' | 'spy' | 'prem';
export interface Risk { m: Mode; sl: number | null; tp: number | null; tr: number; best?: number }
export interface Position { id: string; k: number; cp: 'C' | 'P'; ex: number; q: number; px: number; u0: { und: number; spy: number }; r: Risk | null; tag: string; tin: number }
export interface Trade { id: string; name: string; q: number; entry: number; exit: number; pl: number; why: string; tag: string; tin: number; tout: number; img: string | null }

export const RCDEF = { mode: 'und' as Mode, on: true, d: { und: { sl: 10, tp: 20, tr: 0 }, spy: { sl: 1, tp: 2, tr: 0 }, prem: { sl: 30, tp: 50, tr: 0 } }, lim: 500, max: 10, mt: 0 };
export const T = {
  RC: { ...RCDEF, ...load('risk', {}) } as typeof RCDEF,
  pos: [] as Position[], realized: 0, locked: false, trades: 0,
  journal: load('journal', []) as Trade[],
  tags: load('tags', ['Breakout', 'Pullback', 'Reversal', 'Range', 'News']) as string[], tag: load('curTag', ''),
  qq: load('qq', 1),
  sx: load('scalp', { ex: 0, otm: 0 }) as { ex: number; otm: number }, // hotkey expiry index and strikes out of the money
};
export const UNIT: Record<Mode, string> = { und: 'pts', spy: 'pts', prem: '%' };
export const UNM: Record<Mode, string> = { und: 'SPX', spy: 'SPY', prem: 'option' };
export const saveRC = () => save('risk', T.RC);

export const undPx = (m: Mode) => (m === 'und' ? app.feed.S.SPX?.px : app.feed.S.SPY?.px) || 0;
const spyFrom = (m: Mode, u: number) => (m === 'und' ? u / RATIO : u);
export const bidOf = (p: Position) => quote(p.k, p.cp === 'C', p.ex).bid;
export const estPL = (p: Position, u: number) => (quote(p.k, p.cp === 'C', p.ex, spyFrom(p.r ? p.r.m : 'und', u)).mid - p.px) * 100 * p.q;
export const plAt = (p: Position, v: number) => (p.r!.m === 'prem' ? (v - p.px) * 100 * p.q : estPL(p, v));
export const meas = (p: Position) => (p.r!.m === 'prem' ? bidOf(p) : undPx(p.r!.m));
export const openPL = () => T.pos.reduce((a, p) => a + (bidOf(p) - p.px) * 100 * p.q, 0);
export const held = (o: { k: number; cp: string; ex: number }) => T.pos.find((p) => p.k === o.k && p.cp === o.cp && p.ex === o.ex);

// A stop or target on the wrong side of the market would fire at once, so it is refused.
export function valid(p: Position, kind: 'sl' | 'tp', v: number) {
  const m = p.r ? p.r.m : 'und', now = m === 'prem' ? bidOf(p) : undPx(m), below = m === 'prem' || p.cp === 'C' ? kind === 'sl' : kind === 'tp';
  return below ? v < now : v > now;
}
export const cmp = (p: { cp: string; r: { m: Mode } | null }, kind: 'sl' | 'tp') => { const low = p.r!.m === 'prem' || p.cp === 'C'; return (kind === 'sl') === low ? '≤' : '≥'; };
export function levels(m: Mode, cp: string, l: number, sl: number, tp: number) {
  if (m === 'prem') return { sl: sl > 0 ? l * (1 - sl / 100) : null, tp: tp > 0 ? l * (1 + tp / 100) : null };
  const u = undPx(m), call = cp === 'C';
  return { sl: sl > 0 ? (call ? u - sl : u + sl) : null, tp: tp > 0 ? (call ? u + tp : u - tp) : null };
}
export function defaultRisk(cp: string, l: number): Risk | null {
  if (!T.RC.on) return null; const d = T.RC.d[T.RC.mode], lv = levels(T.RC.mode, cp, l, d.sl, d.tp);
  return lv.sl != null || lv.tp != null || d.tr > 0 ? { m: T.RC.mode, sl: lv.sl, tp: lv.tp, tr: d.tr } : null;
}

// ---- broker: practice fills locally, live sends to Schwab through the helper ----
const live = () => app.CS.live && app.feed.kind === 'schwab';
function send(side: 'BUY_TO_OPEN' | 'SELL_TO_CLOSE', p: { k: number; cp: string; ex: number }, qty: number, limit: number | null) {
  if (!live()) return;
  fetch(`${app.CS.helper}/order`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol: occ(p.k, p.cp, p.ex), side, qty, limit }) })
    .then((r) => r.json()).then((j) => toast(j.ok ? `Schwab accepted: ${side.replace(/_/g, ' ').toLowerCase()} ${qty}` : `Schwab rejected the order: ${j.error || 'unknown error'}`))
    .catch(() => toast('Could not reach the helper. The order was not sent.'));
}

// ---- journal sync: every fill in the Schwab account becomes a round-trip trade (first in, first out) ----
const pendingShots: { sym: string; t: number; img: string | null; why: string; tag: string }[] = [];
const occName = (s: string) => { const m = /^(\S+)\s+(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(s || ''); return m ? `${m[1]} ${+m[3]}/${+m[4]} ${+m[6] / 1000}${m[5]}` : s; };
let lastSync = 0;
export async function syncJournal(force = false) {
  if (app.feed.kind !== 'schwab' || (!force && Date.now() - lastSync < 60000)) return; lastSync = Date.now();
  try {
    const j = await (await fetch(`${app.CS.helper}/trades?days=60`)).json(), open: Record<string, any[]> = {}, made: Trade[] = [];
    for (const f of j.fills || []) {
      const q = (open[f.symbol] = open[f.symbol] || []), mult = f.asset === 'OPTION' ? 100 : 1, t = Date.parse(f.time) || Date.now();
      let left = f.qty;
      while (f.effect !== 'OPENING' && left > 0 && q.length && q[0].side !== f.side) {   // this fill closes earlier ones
        const o = q[0], n = Math.min(o.qty, left), pl = (o.side === 'BUY' ? f.price - o.price : o.price - f.price) * mult * n;
        const shot = pendingShots.find((x) => x.sym === f.symbol && Math.abs(x.t - t) < 15 * 60000);
        made.push({ id: `sch-${f.id}-${o.id}`, name: occName(f.symbol), q: n, entry: o.price, exit: f.price, pl, why: shot?.why || (o.side === 'BUY' ? 'Sold' : 'Bought back'), tag: shot?.tag || '', tin: o.t, tout: t, img: shot?.img ?? null });
        o.qty -= n; left -= n; if (!o.qty) q.shift();
      }
      if (left > 0 && f.effect !== 'CLOSING') q.push({ id: f.id, side: f.side, qty: left, price: f.price, t }); // a close whose open is older than 60 days is skipped
    }
    const have = new Set(T.journal.map((x) => x.id)), add = made.filter((x) => !have.has(x.id));
    if (add.length) { T.journal = [...add, ...T.journal].sort((a, b) => b.tout - a.tout); saveJ(); bump(); }
  } catch { /* helper offline: try again next minute */ }
}

function saveJ() {
  let n = 0; T.journal = T.journal.slice(0, 500).map((t) => (t.img && ++n > 30 ? { ...t, img: null } : t));
  try { localStorage.setItem('cd.journal', JSON.stringify(T.journal)); } catch { save('journal', T.journal.map((t) => ({ ...t, img: null }))); }
}
export function closeQty(p: Position, c: number, price: number, why: string, market = false) {
  const pl = (price - p.px) * 100 * c; T.realized += pl;
  send('SELL_TO_CLOSE', p, c, market ? null : price);
  const img = app.engine?.screenshot() ?? null;
  if (live()) pendingShots.push({ sym: occ(p.k, p.cp, p.ex), t: Date.now(), img, why, tag: p.tag || '' });
  else { T.journal.unshift({ id: uid(), name: cname(p), q: c, entry: p.px, exit: price, pl, why, tag: p.tag || '', tin: p.tin || Date.now(), tout: Date.now(), img }); saveJ(); } p.q -= c; if (!p.q) T.pos.splice(T.pos.indexOf(p), 1); return pl;
}
// Every buy goes through here: ticket, one-click buttons and hotkeys. Same contract = add to the position (one stop for all).
export function placeBuy(o: { k: number; cp: 'C' | 'P'; ex: number; n: number; l: number; r: Risk | null; tag: string }): string | { p: Position; added: boolean } {
  if (T.locked) return 'Daily loss limit reached. New orders are blocked until you reset the day in Risk settings.';
  if (T.RC.mt > 0 && T.trades >= T.RC.mt) return `You've used all ${T.RC.mt} trades for today (Risk settings).`;
  if (o.n > T.RC.max) return `Max ${T.RC.max} contracts per order (Risk settings).`;
  send('BUY_TO_OPEN', o, o.n, o.l); T.trades++;
  const h = held(o);
  if (h) {
    const q = h.q + o.n; h.px = (h.px * h.q + o.l * o.n) / q;
    for (const m of ['und', 'spy'] as const) h.u0[m] = (h.u0[m] * h.q + undPx(m) * o.n) / q;
    h.q = q; if (!h.r && o.r) { h.r = o.r; h.r.best = meas(h); }
    return { p: h, added: true };
  }
  const p: Position = { id: uid(), k: o.k, cp: o.cp, ex: o.ex, q: o.n, px: o.l, u0: { und: undPx('und'), spy: undPx('spy') }, r: o.r, tag: o.tag || '', tin: Date.now() };
  if (p.r) p.r.best = meas(p); T.pos.push(p); return { p, added: false };
}
export const fillMsg = (res: { p: Position; added: boolean }, n: number, l: number) => {
  const p = res.p, st = p.r && p.r.sl != null ? ` Loss at stop: ${money(plAt(p, p.r.sl))}.` : '';
  return res.added ? `Added ${n} → ${p.q} ${cname(p)} @ avg ${f2(p.px)}.${st}` : `Bought ${n} ${cname(p)} @ ${f2(l)}.${st}`;
};
// One-click / hotkey buy: SPY at your chosen expiry and distance out of the money, at the ask, default stop attached.
export const scalpStrike = (cp: 'C' | 'P') => { const atm = Math.round(undPx('spy')); return cp === 'C' ? atm + T.sx.otm : atm - T.sx.otm; };
export function scalp(cp: 'C' | 'P') {
  const ex = Math.min(T.sx.ex, exps.length - 1), k = scalpStrike(cp), q = quote(k, cp === 'C', ex);
  const res = placeBuy({ k, cp, ex, n: T.qq, l: q.ask, r: defaultRisk(cp, q.ask), tag: T.tag });
  if (typeof res === 'string') toast(res); else toast(fillMsg(res, T.qq, q.ask) + (live() ? '' : ' (practice)'));
  bump();
}
// Sell (close) the most recently opened position at the bid.
export function sellLast() {
  const p = T.pos[T.pos.length - 1]; if (!p) return toast('No open positions.');
  const b = bidOf(p), q = p.q, pl = closeQty(p, q, b, 'Manual', true); toast(`Sold ${q} ${cname(p)} @ ${f2(b)} (${money(pl)})`); bump();
}
export function flatten() {
  if (!T.pos.length) return toast('No open positions.');
  let t = 0; for (const p of T.pos.slice()) t += closeQty(p, p.q, bidOf(p), 'Flatten', true);
  toast(`Flattened all positions (${money(t)})`); bump();
}
export function toBE(p: Position) {
  const m = p.r ? p.r.m : T.RC.mode, lv = m === 'prem' ? p.px : p.u0[m], t = { ...p, r: { m, sl: null, tp: null, tr: 0 } };
  if (!valid(t, 'sl', lv)) return toast(`Not past break-even yet (${UNM[m]} ${f2(lv)}). A stop there would close the trade right away.`);
  if (!p.r) p.r = { m, sl: null, tp: null, tr: 0, best: meas(t) };
  p.r.sl = lv; toast(`Stop moved to break-even: ${UNM[m]} ${f2(lv)}`); bump();
}

// Called every second: trailing stops, stop/target hits, daily loss limit.
export function riskTick(skip?: Position | null) {
  for (const p of T.pos.slice()) {
    const r = p.r; if (!r || p === skip) continue;
    const call = p.cp === 'C', v = meas(p), bid = bidOf(p);
    if (r.tr > 0) {
      if (r.m === 'prem' || call) { r.best = Math.max(r.best ?? v, v); const ts = r.m === 'prem' ? r.best * (1 - r.tr / 100) : r.best - r.tr; r.sl = r.sl == null ? ts : Math.max(r.sl, ts); }
      else { r.best = Math.min(r.best ?? v, v); const ts = r.best + r.tr; r.sl = r.sl == null ? ts : Math.min(r.sl, ts); }
    }
    const low = r.m === 'prem' || call, hs = r.sl != null && (low ? v <= r.sl : v >= r.sl), ht = r.tp != null && (low ? v >= r.tp : v <= r.tp);
    if (hs || ht) {
      const name = cname(p), q = p.q, why = hs ? (r.tr > 0 ? 'Trailing stop' : 'Stop loss') : 'Take profit', pl = closeQty(p, q, bid, why, true);
      toast(`${why}: sold ${q} ${name} @ ${f2(bid)} (${money(pl)})`); beep();
    }
  }
  if (T.RC.lim > 0 && !T.locked && T.realized + openPL() <= -T.RC.lim) {
    for (const p of T.pos.slice()) closeQty(p, p.q, bidOf(p), 'Daily loss limit', true);
    T.locked = true; toast(`Daily loss limit of ${money(T.RC.lim)} hit. Positions closed, new orders blocked.`); beep();
  }
}
export function totals() {
  let nd = 0, nt = 0, risk = 0;
  for (const p of T.pos) { const g = greeks(p.k, p.cp === 'C', p.ex); nd += g.d * 100 * p.q / RATIO; nt += g.th * 100 * p.q; if (p.r && p.r.sl != null) risk += Math.min(0, plAt(p, p.r.sl)); }
  return { nd, nt, risk, open: openPL() };
}
export { exps };
