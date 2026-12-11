// SPY options: expiries, quotes and Greeks.
// Sample mode prices options with Black-Scholes. With the Schwab helper, real chain quotes and Greeks replace the model.
import { app } from './app';

const ncdf = (x: number) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
const npdf = (x: number) => 0.3989423 * Math.exp(-x * x / 2);
const bs = (S: number, K: number, T: number, v: number, c: boolean) => { const sd = v * Math.sqrt(T), d1 = (Math.log(S / K) + 0.5 * sd * sd) / sd, d2 = d1 - sd; return c ? S * ncdf(d1) - K * ncdf(d2) : K * ncdf(-d2) - S * ncdf(-d1); };
const modelIv = (S: number, K: number) => 0.13 + 0.9 * Math.abs(Math.log(K / S)) + (K < S ? 0.015 : 0);

export interface Expiry { lbl: string; dte: number; date: Date; iso: string }
const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const exps: Expiry[] = (() => {
  // the next 6 trading days (0DTE through 5 days out), then one and two weeks out
  const out: Expiry[] = [], d = new Date();
  for (let n = 0, td = 0; out.length < 8 && n < 40; n++, d.setDate(d.getDate() + 1)) {
    const w = d.getDay(); if (w === 0 || w === 6) continue;
    if (td < 6 || (n >= 7 && out.length === 6) || (n >= 14 && out.length === 7)) {
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      out.push({ lbl: `${n === 0 ? '0DTE' : n + 'D'} · ${DN[w]} ${d.getMonth() + 1}/${d.getDate()}`, dte: n, date: new Date(d), iso });
    }
    td++;
  }
  return out;
})();
export const expShort = (i: number) => exps[i]?.lbl.split(' · ')[0] ?? '';
const T = (dte: number) => (dte === 0 ? 3 / 24 : dte) / 365;
export const spy = () => app.feed.S.SPY?.px || 0;

// Real chain cache from the helper: chain[iso][C|P][strike] = {bid, ask, delta, gamma, theta, vega, iv}
const chain: Record<string, any> = {};
let lastFetch: Record<string, number> = {};
export function refreshChain(ex: number) {
  if (app.feed.kind !== 'schwab') return;
  const e = exps[ex]; if (!e || Date.now() - (lastFetch[e.iso] || 0) < 5000) return; // Schwab allows about 120 requests a minute lastFetch[e.iso] = Date.now();
  fetch(`${app.CS.helper}/chain?symbol=SPY&date=${e.iso}`).then((r) => r.json()).then((j) => { chain[e.iso] = j; }).catch(() => {});
}
const real = (k: number, c: boolean, ex: number) => chain[exps[ex]?.iso]?.[c ? 'C' : 'P']?.[String(k)];

export interface Quote { bid: number; ask: number; mid: number; bs?: number; as?: number; last?: number; chg?: number; vol?: number }
export function quote(K: number, c: boolean, ex: number, Sp?: number): Quote {
  const r = Sp == null ? real(K, c, ex) : null;
  if (r) return { bid: r.bid, ask: r.ask, mid: (r.bid + r.ask) / 2, bs: r.bs, as: r.as, last: r.last, chg: r.chg, vol: r.vol };
  const S = Sp ?? spy(), dte = exps[ex]?.dte ?? 0, mid = Math.max(0.01, bs(S, K, T(dte), modelIv(S, K), c));
  const sp = Math.max(0.01, Math.round(mid * 0.03 * 100) / 100), bid = Math.max(0, Math.round((mid - sp / 2) * 100) / 100), ask = Math.round((mid + sp / 2) * 100) / 100 || 0.01;
  return { bid, ask, mid: (bid + ask) / 2 };
}
export function greeks(K: number, c: boolean, ex: number) {
  const r = real(K, c, ex);
  if (r && r.delta != null) return { d: r.delta, g: r.gamma, th: r.theta, vg: r.vega, iv: r.iv / 100 };
  const S = spy(), t = T(exps[ex]?.dte ?? 0), v = modelIv(S, K), sd = v * Math.sqrt(t), d1 = (Math.log(S / K) + 0.5 * sd * sd) / sd;
  return { d: c ? ncdf(d1) : ncdf(d1) - 1, g: npdf(d1) / (S * sd), th: Math.max(-S * npdf(d1) * v / (2 * Math.sqrt(t)) / 365, -bs(S, K, t, v, c)), vg: S * npdf(d1) * Math.sqrt(t) / 100, iv: v };
}
// SPY price at which the option would be worth `opt` (used to draw option-price stops on the chart)
export function levelFor(K: number, c: boolean, ex: number, opt: number) {
  const S0 = spy(); let lo = S0 * 0.88, hi = S0 * 1.12; const f = (s: number) => quote(K, c, ex, s).mid, flo = f(lo), fhi = f(hi);
  if (c ? opt <= flo || opt >= fhi : opt >= flo || opt <= fhi) return null;
  for (let i = 0; i < 36; i++) { const m = (lo + hi) / 2; if ((f(m) < opt) === c) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
// OCC option symbol, e.g. "SPY   261210C00685000"
export const occ = (k: number, cp: string, ex: number) => { const d = exps[ex].date; return `SPY   ${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}${cp}${String(Math.round(k * 1000)).padStart(8, '0')}`; };
export const cname = (o: { k: number; cp: string; ex: number }) => `SPY ${exps[o.ex].lbl.split(' · ')[1]} ${o.k}${o.cp}`;
