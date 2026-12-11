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
export interface PWork { id: string; side: 'BUY' | 'SELL'; k: number; cp: 'C' | 'P'; ex: number; n: number; px: number }
export interface Fill { symbol: string; side: 'BUY' | 'SELL'; qty: number; price: number; t: number; effect?: string }
export interface Trade { id: string; name: string; q: number; entry: number; exit: number; pl: number; why: string; tag: string; tin: number; tout: number; img: string | null }

export const RCDEF = { mode: 'und' as Mode, on: true, d: { und: { sl: 10, tp: 20, tr: 0 }, spy: { sl: 1, tp: 2, tr: 0 }, prem: { sl: 30, tp: 50, tr: 0 } }, lim: 500, max: 10, mt: 0, auto: 'off' as 'off' | 'today' | 'all' };
export const T = {
  RC: { ...RCDEF, ...load('risk', {}) } as typeof RCDEF,
  pos: [] as Position[], realized: 0, locked: false, trades: 0,
  journal: load('journal', []) as Trade[],
  tags: load('tags', ['Breakout', 'Pullback', 'Reversal', 'Range', 'News']) as string[], tag: load('curTag', ''),
  qq: load('qq', 1),
  sx: load('scalp', { ex: 0, otm: 0 }) as { ex: number; otm: number }, // hotkey expiry index and strikes out of the money
  acct: null as null | { type?: string; liq?: number; cash?: number; available?: number; buyingPower?: number; optionBP?: number },
  fills: load('pfills', []) as Fill[], // every execution: Schwab fills when connected, practice fills otherwise
  pw: [] as PWork[], // practice working (limit) orders
  at: load('at', null) as { k: number; cp: 'C' | 'P'; ex: number } | null, // contract in the Active Trader
  orders: [] as any[], stream: null as null | { quotes: number; last: string | null; connected: boolean; error: string | null },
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
export const live = () => app.CS.live && app.feed.kind === 'schwab';
function send(side: 'BUY_TO_OPEN' | 'SELL_TO_CLOSE', p: { k: number; cp: string; ex: number }, qty: number, limit: number | null) {
  if (!live()) return;
  fetch(`${app.CS.helper}/order`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol: occ(p.k, p.cp, p.ex), side, qty, limit }) })
    .then((r) => r.json()).then((j) => { toast(j.ok ? `Order sent to Schwab: ${side === 'BUY_TO_OPEN' ? 'buy' : 'sell'} ${qty} ${cname(p)}. Watch the Orders tab for the fill.` : `Schwab rejected the order: ${j.error || 'unknown error'}`); syncAccount(true); })
    .catch(() => toast('Could not reach the helper. The order was not sent.'));
}

// ---- live account: balances, real positions and order statuses straight from Schwab ----
const pendingRisk: Record<string, { r: Risk | null; tag: string }> = {}, pendingClose: Record<string, number> = {};
const seenStatus: Record<string, string> = {};
export function parseOcc(s: string) { const m = /^SPY\s+(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(s || ''); if (!m) return null; return { iso: `20${m[1]}-${m[2]}-${m[3]}`, cp: m[4] as 'C' | 'P', k: +m[5] / 1000 }; }
export function exIndex(iso: string) {
  let i = exps.findIndex((e) => e.iso === iso); if (i >= 0) return i;
  const d = new Date(iso + 'T12:00:00'), dte = Math.max(0, Math.round((d.getTime() - Date.now()) / 86400000));
  exps.push({ lbl: `${dte}D · ${d.toLocaleDateString([], { weekday: 'short' })} ${d.getMonth() + 1}/${d.getDate()}`, dte, date: d, iso }); return exps.length - 1;
}
let lastAcct = 0;
export async function syncAccount(force = false) {
  if (app.feed.kind !== 'schwab' || (!force && Date.now() - lastAcct < 5000)) return; lastAcct = Date.now(); const H = app.CS.helper;
  try {
    const st = await fetch(`${H}/status`).then((r) => r.json()); const was = T.stream?.auth; T.stream = st;
    if (was && was !== 'ok' && st.auth === 'ok') { toast('Connected to Schwab.'); (app.feed as any).refreshEmpty?.(); }
    if (st.auth && st.auth !== 'ok') { bump(); return; }
    const [a, o] = await Promise.all([fetch(`${H}/account`).then((r) => r.json()), fetch(`${H}/orders`).then((r) => r.json())]);
    T.acct = a; T.orders = o.orders || [];
    for (const x of T.orders) {
      const prev = seenStatus[x.id]; seenStatus[x.id] = x.status;
      if (prev && prev !== x.status) {
        if (x.status === 'REJECTED') { toast(`Schwab rejected ${x.instruction?.toLowerCase().replace(/_/g, ' ')} ${x.qty}: ${x.reason || 'no reason given'}`); beep(); }
        if (x.status === 'FILLED') toast(`Filled: ${x.instruction?.toLowerCase().replace(/_/g, ' ')} ${x.qty} @ ${f2(x.price || 0)}`);
      }
    }
    if (live()) {
      // positions come from the account; your stops, targets and tags are kept per contract
      const keep: Record<string, Position> = {}; for (const p of T.pos) keep[occ(p.k, p.cp, p.ex)] = p;
      const next: Position[] = [];
      for (const bp of a.positions || []) {
        if (bp.asset !== 'OPTION' || bp.qty <= 0) continue; const c = parseOcc(bp.symbol); if (!c) continue;
        const ex = exIndex(c.iso), old = keep[bp.symbol], pend = pendingRisk[bp.symbol];
        const p: Position = old || { id: bp.symbol, k: c.k, cp: c.cp, ex, q: bp.qty, px: bp.avg, u0: { und: undPx('und'), spy: undPx('spy') }, r: pend?.r || null, tag: pend?.tag || '', tin: pend ? Date.now() : 0 };
        if (old && bp.qty > old.q) for (const m of ['und', 'spy'] as const) old.u0[m] = (old.u0[m] * old.q + undPx(m) * (bp.qty - old.q)) / bp.qty;
        p.q = bp.qty; p.px = bp.avg; if (!old && p.r) p.r.best = meas(p); delete pendingRisk[bp.symbol]; next.push(p);
      }
      T.pos = next; placeEntries();
      const today = new Date().toDateString(); T.realized = T.journal.filter((t) => t.id.startsWith('sch-') && new Date(t.tout).toDateString() === today).reduce((s, t) => s + t.pl, 0);
    }
    bump();
  } catch { T.stream = null; }
}
export let fillsVer = 0;
function addFill(f: Fill) { if (live()) return; T.fills.push(f); T.fills = T.fills.slice(-300); save('pfills', T.fills); fillsVer++; }
// Underlying price (SPX or SPY) in the minute a fill happened
function pxAt(sym: 'SPX' | 'SPY', t: number) {
  const m1 = app.feed.S[sym]?.m1; if (!m1?.length) return null; const ct = Math.floor(t / 1000) + (-new Date().getTimezoneOffset() * 60);
  let lo = 0, hi = m1.length - 1; if (ct < m1[0].time) return null; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (m1[m].time <= ct) lo = m; else hi = m; }
  return (m1[hi].time <= ct ? m1[hi] : m1[lo]).close;
}
// Put each open position's entry where you actually bought: the average underlying price at your opening fills.
export function placeEntries() {
  for (const p of T.pos) {
    const sym = occ(p.k, p.cp, p.ex), buys = T.fills.filter((f) => f.symbol === sym && f.side === 'BUY' && f.effect !== 'CLOSING').sort((a, b) => b.t - a.t);
    let need = p.q, wu = 0, ws = 0, n = 0, first = 0;
    for (const f of buys) { if (need <= 0) break; const q = Math.min(need, f.qty); first = first ? Math.min(first, f.t) : f.t; need -= q; const a = pxAt('SPX', f.t), b = pxAt('SPY', f.t); if (a == null || b == null) continue; wu += a * q; ws += b * q; n += q; }
    if (first && live()) p.tin = first;
    if (n) { p.u0 = { und: wu / n, spy: ws / n }; }
  }
}
export function cancelOrder(id: string) {
  fetch(`${app.CS.helper}/order/${id}`, { method: 'DELETE' }).then((r) => r.json()).then((j) => { toast(j.ok ? 'Cancel sent' : `Could not cancel: ${j.error}`); syncAccount(true); }).catch(() => toast('Could not reach the helper.'));
}

// ---- journal sync: every fill in the Schwab account becomes a round-trip trade (first in, first out) ----
const pendingShots: { sym: string; t: number; img: string | null; why: string; tag: string }[] = [];
const occName = (s: string) => { const m = /^(\S+)\s+(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(s || ''); return m ? `${m[1]} ${+m[3]}/${+m[4]} ${+m[6] / 1000}${m[5]}` : s; };
let lastSync = 0;
export async function syncJournal(force = false) {
  if (app.feed.kind !== 'schwab' || (!force && Date.now() - lastSync < 60000)) return; lastSync = Date.now();
  try {
    const j = await (await fetch(`${app.CS.helper}/trades?days=60`)).json(), open: Record<string, any[]> = {}, made: Trade[] = [];
    T.fills = (j.fills || []).map((f: any) => ({ symbol: f.symbol, side: f.side, qty: f.qty, price: f.price, t: Date.parse(f.time) || 0, effect: f.effect })); fillsVer++; placeEntries();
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
  const pl = (price - p.px) * 100 * c, sym = occ(p.k, p.cp, p.ex);
  if (live()) {
    if (Date.now() - (pendingClose[sym] || 0) < 20000) return pl; pendingClose[sym] = Date.now();
    send('SELL_TO_CLOSE', p, c, market ? null : price); pendingShots.push({ sym, t: Date.now(), img: app.engine?.screenshot() ?? null, why, tag: p.tag || '' }); return pl;
  }
  T.realized += pl; addFill({ symbol: sym, side: 'SELL', qty: c, price, t: Date.now(), effect: 'CLOSING' });
  T.journal.unshift({ id: uid(), name: cname(p), q: c, entry: p.px, exit: price, pl, why, tag: p.tag || '', tin: p.tin || Date.now(), tout: Date.now(), img: app.engine?.screenshot() ?? null }); saveJ(); p.q -= c; if (!p.q) T.pos.splice(T.pos.indexOf(p), 1); return pl;
}
// Every buy goes through here: ticket, one-click buttons and hotkeys. Same contract = add to the position (one stop for all).
export function placeBuy(o: { k: number; cp: 'C' | 'P'; ex: number; n: number; l: number; r: Risk | null; tag: string; mkt?: boolean }): string | { p: Position; added: boolean } {
  if (T.locked) return 'Daily loss limit reached. New orders are blocked until you reset the day in Risk settings.';
  if (T.RC.mt > 0 && T.trades >= T.RC.mt) return `You've used all ${T.RC.mt} trades for today (Risk settings).`;
  if (o.n > T.RC.max) return `Max ${T.RC.max} contracts per order (Risk settings).`;
  if (live()) {
    const cost = o.n * o.l * 100, av = T.acct?.available ?? T.acct?.buyingPower;
    if (av != null && cost > av) return `Not enough cash: this costs ${money(cost)} and Schwab shows ${money(av)} available.`;
    pendingRisk[occ(o.k, o.cp, o.ex)] = { r: o.r, tag: o.tag }; send('BUY_TO_OPEN', o, o.n, o.mkt ? null : o.l); T.trades++; return { p: null as any, added: false, sent: true } as any;
  }
  T.trades++;
  const h = held(o);
  if (h) {
    addFill({ symbol: occ(o.k, o.cp, o.ex), side: 'BUY', qty: o.n, price: o.l, t: Date.now(), effect: 'OPENING' });
    const q = h.q + o.n; h.px = (h.px * h.q + o.l * o.n) / q;
    for (const m of ['und', 'spy'] as const) h.u0[m] = (h.u0[m] * h.q + undPx(m) * o.n) / q;
    h.q = q; if (!h.r && o.r) { h.r = o.r; h.r.best = meas(h); }
    return { p: h, added: true };
  }
  addFill({ symbol: occ(o.k, o.cp, o.ex), side: 'BUY', qty: o.n, price: o.l, t: Date.now(), effect: 'OPENING' });
  const p: Position = { id: uid(), k: o.k, cp: o.cp, ex: o.ex, q: o.n, px: o.l, u0: { und: undPx('und'), spy: undPx('spy') }, r: o.r, tag: o.tag || '', tin: Date.now() };
  if (p.r) p.r.best = meas(p); T.pos.push(p); return { p, added: false };
}
export const fillMsg = (res: { p: Position; added: boolean; sent?: boolean }, n: number, l: number) => {
  if (res.sent) return `Sending ${n} @ ${f2(l)} to Schwab…`;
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
// ---- Active Trader: buy/sell one contract at a price, like thinkorswim's ladder ----
export function atBuy(c: { k: number; cp: 'C' | 'P'; ex: number }, n: number, price: number | 'mkt') {
  const q = quote(c.k, c.cp === 'C', c.ex), mkt = price === 'mkt', px = mkt ? q.ask : price as number;
  if (!live() && !mkt && px < q.ask) { T.pw.push({ id: uid(), side: 'BUY', ...c, n, px }); toast(`Practice limit order working: buy ${n} ${cname(c)} @ ${f2(px)}`); bump(); return; }
  const res = placeBuy({ ...c, n, l: live() ? px : q.ask, r: defaultRisk(c.cp, px), tag: T.tag, mkt });
  toast(typeof res === 'string' ? res : fillMsg(res, n, live() ? px : q.ask) + (live() ? '' : ' (practice)')); bump();
}
export function atSell(c: { k: number; cp: 'C' | 'P'; ex: number }, n: number, price: number | 'mkt') {
  const p = held(c); if (!p) return toast(`You don't hold ${cname(c)}. Sell only closes a position here.`);
  const q = quote(c.k, c.cp === 'C', c.ex), mkt = price === 'mkt', px = mkt ? q.bid : price as number, k = Math.min(n, p.q);
  if (!live() && !mkt && px > q.bid) { T.pw.push({ id: uid(), side: 'SELL', ...c, n: k, px }); toast(`Practice limit order working: sell ${k} ${cname(c)} @ ${f2(px)}`); bump(); return; }
  const pl = closeQty(p, k, live() ? px : q.bid, 'Manual', mkt);
  toast(live() ? `Sending sell ${k} ${cname(c)} ${mkt ? 'at market' : '@ ' + f2(px)}…` : `Sold ${k} ${cname(c)} @ ${f2(q.bid)} (${money(pl)})`); bump();
}
// Working limit orders on SPY options, for the chart: practice orders and your live Schwab orders.
export interface WorkOrder { id: string; live: boolean; side: 'BUY' | 'SELL'; k: number; cp: 'C' | 'P'; ex: number; n: number; px: number; sym: string }
export function workingOrders(): WorkOrder[] {
  if (live()) return T.orders.filter((o) => o.cancelable && o.price != null && /^SPY/.test(o.symbol || '')).map((o) => { const c = parseOcc(o.symbol); if (!c) return null; return { id: String(o.id), live: true, side: /BUY/.test(o.instruction) ? 'BUY' : 'SELL', k: c.k, cp: c.cp, ex: exIndex(c.iso), n: (o.qty || 0) - (o.filled || 0), px: +o.price, sym: o.symbol } as WorkOrder; }).filter(Boolean) as WorkOrder[];
  return T.pw.map((w) => ({ id: w.id, live: false, side: w.side, k: w.k, cp: w.cp, ex: w.ex, n: w.n, px: w.px, sym: occ(w.k, w.cp, w.ex) }));
}
export function moveOrder(o: WorkOrder, px: number) {
  px = Math.max(0.01, Math.round(px * 100) / 100); if (px === o.px) return;
  if (!o.live) { const w = T.pw.find((x) => x.id === o.id); if (w) { w.px = px; toast(`Practice order moved: ${o.side === 'BUY' ? 'buy' : 'sell'} ${o.n} ${cname(o)} @ ${f2(px)}`); bump(); } return; }
  fetch(`${app.CS.helper}/order/${o.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol: o.sym, side: o.side === 'BUY' ? 'BUY_TO_OPEN' : 'SELL_TO_CLOSE', qty: o.n, limit: px }) })
    .then((r) => r.json()).then((j) => { toast(j.ok ? `Order moved to ${f2(px)}.` : `Schwab didn't move the order: ${j.error || 'unknown error'}`); syncAccount(true); }).catch(() => toast('Could not reach the helper. The order was not moved.'));
}
export function cancelWork(o: WorkOrder) { if (o.live) cancelOrder(o.id); else { T.pw = T.pw.filter((w) => w.id !== o.id); toast('Practice order cancelled.'); bump(); } }
export function atCancel(c: { k: number; cp: 'C' | 'P'; ex: number }) {
  const sym = occ(c.k, c.cp, c.ex);
  if (live()) { const w = T.orders.filter((o) => o.symbol === sym && o.cancelable); w.forEach((o) => cancelOrder(o.id)); if (!w.length) toast('No working orders for this contract.'); return; }
  const n = T.pw.filter((w) => occ(w.k, w.cp, w.ex) === sym).length; T.pw = T.pw.filter((w) => occ(w.k, w.cp, w.ex) !== sym); toast(n ? `Cancelled ${n} practice order${n > 1 ? 's' : ''}.` : 'No working orders for this contract.'); bump();
}
export function atFlatten(c: { k: number; cp: 'C' | 'P'; ex: number }) { const p = held(c); if (!p) return toast('No position in this contract.'); atSell(c, p.q, 'mkt'); }
function workTick() {
  for (const w of T.pw.slice()) {
    const q = quote(w.k, w.cp === 'C', w.ex);
    if (w.side === 'BUY' && q.ask <= w.px) { T.pw.splice(T.pw.indexOf(w), 1); const r = placeBuy({ ...w, l: q.ask, r: defaultRisk(w.cp, q.ask), tag: T.tag }); toast(typeof r === 'string' ? r : fillMsg(r, w.n, q.ask) + ' (practice)'); }
    if (w.side === 'SELL' && q.bid >= w.px) { T.pw.splice(T.pw.indexOf(w), 1); const p = held(w); if (p) { const pl = closeQty(p, Math.min(w.n, p.q), q.bid, 'Limit'); toast(`Practice sell filled: ${cname(w)} @ ${f2(q.bid)} (${money(pl)})`); } }
  }
}
// Positions opened today (intraday) vs held from earlier days (swing). Unknown open time counts as swing.
export const isToday = (p: Position) => !!p.tin && new Date(p.tin).toDateString() === new Date().toDateString();
// Auto-close applies to: nothing ('off'), only today's positions ('today'), or every position ('all').
export const autoFor = (p: Position) => T.RC.auto === 'all' || (T.RC.auto === 'today' && isToday(p));
const warned: Record<string, string> = {};
export function riskTick(skip?: Position | null) {
  workTick();
  for (const p of T.pos.slice()) {
    const r = p.r; if (!r || p === skip) continue;
    const call = p.cp === 'C', v = meas(p), bid = bidOf(p);
    if (r.tr > 0) {
      if (r.m === 'prem' || call) { r.best = Math.max(r.best ?? v, v); const ts = r.m === 'prem' ? r.best * (1 - r.tr / 100) : r.best - r.tr; r.sl = r.sl == null ? ts : Math.max(r.sl, ts); }
      else { r.best = Math.min(r.best ?? v, v); const ts = r.best + r.tr; r.sl = r.sl == null ? ts : Math.min(r.sl, ts); }
    }
    const low = r.m === 'prem' || call, hs = r.sl != null && (low ? v <= r.sl : v >= r.sl), ht = r.tp != null && (low ? v >= r.tp : v <= r.tp);
    if ((hs || ht) && !autoFor(p)) {
      // auto-close is off for this position: just tell you once
      const k = (hs ? 'sl' : 'tp') + (hs ? r.sl : r.tp); if (warned[p.id] !== k) { warned[p.id] = k; toast(`${hs ? 'Stop' : 'Target'} reached on ${cname(p)} — not closing it (auto-close is ${T.RC.auto === 'off' ? 'off' : 'for intraday positions only'}).`); beep(); }
      continue;
    }
    if (hs || ht) {
      const name = cname(p), q = p.q, why = hs ? (r.tr > 0 ? 'Trailing stop' : 'Stop loss') : 'Take profit', pl = closeQty(p, q, bid, why, true);
      toast(`${why}: sold ${q} ${name} @ ${f2(bid)} (${money(pl)})`); beep();
    }
  }
  // the daily loss limit counts today's trades only (realized + open P/L of positions opened today), never swing positions
  const dayOpen = T.pos.filter(isToday).reduce((a, p) => a + (bidOf(p) - p.px) * 100 * p.q, 0);
  if (T.RC.lim > 0 && !T.locked && T.realized + dayOpen <= -T.RC.lim) {
    const close = T.pos.filter((p) => autoFor(p) && isToday(p));
    for (const p of close) closeQty(p, p.q, bidOf(p), 'Daily loss limit', true);
    T.locked = true; toast(`Daily loss limit of ${money(T.RC.lim)} hit. ${close.length ? 'Today\'s positions closed, n' : 'N'}ew orders blocked.`); beep();
  }
}
export function totals() {
  let nd = 0, nt = 0, risk = 0;
  for (const p of T.pos) { const g = greeks(p.k, p.cp === 'C', p.ex); nd += g.d * 100 * p.q / RATIO; nt += g.th * 100 * p.q; if (p.r && p.r.sl != null) risk += Math.min(0, plAt(p, p.r.sl)); }
  return { nd, nt, risk, open: openPL() };
}
export { exps };
