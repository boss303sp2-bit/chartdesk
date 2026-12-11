import { useState } from 'react';
import { app, bump, useApp } from '../core/app';
import { cname, expShort, exps, occ, quote } from '../core/options';
import { atBuy, atCancel, atFlatten, atSell, bidOf, held, live, scalpStrike, T } from '../core/trading';
import { f2, money, save } from '../core/util';
import { Ic } from './Icons';

type C = { k: number; cp: 'C' | 'P'; ex: number };
export const atContract = (): C => { if (!T.at || !exps[T.at.ex]) T.at = { k: scalpStrike('C'), cp: 'C', ex: Math.min(T.sx.ex, exps.length - 1) }; return T.at; };
export const setAt = (c: C) => { T.at = { ...c }; save('at', T.at); bump(); };
const ROWS = 10;

// Active Trader, modelled on thinkorswim: one contract, big order buttons, position line and a click-to-trade price ladder.
export function ActiveTrader() {
  useApp(); const [off, setOff] = useState(0);
  const c = atContract(), q = quote(c.k, c.cp === 'C', c.ex), p = held(c), sym = occ(c.k, c.cp, c.ex), n = T.qq;
  const mid = Math.round(q.mid * 100) / 100, center = Math.round((mid + off * 0.01) * 100);
  const today = new Date().toDateString(), name = cname(c);
  const dayReal = T.journal.filter((j) => j.name === name && new Date(j.tout).toDateString() === today).reduce((a, j) => a + j.pl, 0);
  const plOpen = p ? (bidOf(p) - p.px) * 100 * p.q : 0;
  const work = live() ? T.orders.filter((o) => o.symbol === sym && o.cancelable).map((o) => ({ side: /BUY/.test(o.instruction) ? 'BUY' : 'SELL', n: o.qty - (o.filled || 0), px: o.price, id: o.id }))
    : T.pw.filter((w) => occ(w.k, w.cp, w.ex) === sym).map((w) => ({ side: w.side, n: w.n, px: w.px, id: w.id }));
  const setQ = (v: number) => { T.qq = Math.max(1, Math.min(T.RC.max, Math.round(v) || 1)); save('qq', T.qq); bump(); };
  const strikes = [-1, 1];
  const rows: number[] = []; for (let i = ROWS; i >= -ROWS; i--) { const v = (center + i) / 100; if (v > 0) rows.push(Math.round(v * 100) / 100); }
  const at = (a: number, b: number) => Math.abs(a - b) < 0.005;

  return <div className="pv at">
    <div className="ph">Active Trader<span className={'rks' + (live() ? ' livek' : '')}>{live() ? 'Live' : 'Practice'}</span></div>
    <div className="pb">
      <div className="atsel">
        <div className="seg" role="group" aria-label="Call or put">{(['C', 'P'] as const).map((x) => <button key={x} aria-pressed={c.cp === x} onClick={() => { setAt({ ...c, cp: x, k: c.cp === x ? c.k : scalpStrike(x) }); setOff(0); }}>{x === 'C' ? 'Call' : 'Put'}</button>)}</div>
        <div className="stp"><button className="ib sm" aria-label="Lower strike" onClick={() => { setAt({ ...c, k: c.k + strikes[0] }); setOff(0); }}><Ic n="down" s={18} /></button><b className="num">{c.k}</b><button className="ib sm" aria-label="Higher strike" onClick={() => { setAt({ ...c, k: c.k + strikes[1] }); setOff(0); }}><Ic n="up" s={18} /></button></div>
        <select aria-label="Expiry" value={c.ex} onChange={(e) => { setAt({ ...c, ex: +e.target.value }); setOff(0); }}>{exps.map((x, i) => <option key={i} value={i}>{expShort(i)} · {x.lbl.split(' · ')[1]}</option>)}</select>
      </div>
      <div className="atq">
        <div><div className="atn">{name}</div><div className="atb num">B {f2(q.bid)}{q.bs != null && <small> ×{q.bs}</small>} · A {f2(q.ask)}{q.as != null && <small> ×{q.as}</small>}</div></div>
        <div className="atpx num"><b>{f2(q.last ?? q.mid)}</b>{q.chg != null && <small className={q.chg >= 0 ? 'up' : 'dn'}>{q.chg >= 0 ? '+' : ''}{f2(q.chg)}</small>}</div>
      </div>
      <div className="atbtns">
        <button className="b-buy" onClick={() => atBuy(c, n, q.ask)}>Buy Ask<small className="num">{f2(q.ask)}</small></button>
        <button className="b-buy o" onClick={() => atBuy(c, n, 'mkt')}>Buy MKT</button>
        <button className="b-sell" disabled={!p} onClick={() => atSell(c, n, q.bid)}>Sell Bid<small className="num">{f2(q.bid)}</small></button>
        <button className="b-sell o" disabled={!p} onClick={() => atSell(c, n, 'mkt')}>Sell MKT</button>
      </div>
      <div className="atqty">
        <span>Qty</span>
        <div className="stp"><button className="ib sm" aria-label="Less" onClick={() => setQ(n - 1)}>−</button><input className="num" aria-label="Quantity" inputMode="numeric" value={n} onChange={(e) => setQ(+e.target.value)} /><button className="ib sm" aria-label="More" onClick={() => setQ(n + 1)}>+</button></div>
        {[1, 3, 5, 10].map((v) => <button key={v} className="pre" aria-pressed={n === v} onClick={() => setQ(v)}>{v}</button>)}
      </div>
      <div className="atq2"><button onClick={() => atFlatten(c)} disabled={!p}>Flatten</button><button onClick={() => atCancel(c)} disabled={!work.length}>Cancel orders{work.length ? ` (${work.length})` : ''}</button></div>
      <div className="atpos num">
        <span><small>Position</small><b>{p ? `+${p.q}` : '0'}</b></span>
        <span><small>Avg price</small><b>{p ? f2(p.px) : '—'}</b></span>
        <span><small>P/L open</small><b className={plOpen >= 0 ? 'up' : 'dn'}>{money(plOpen)}</b></span>
        <span><small>P/L day</small><b className={dayReal + plOpen >= 0 ? 'up' : 'dn'}>{money(dayReal + plOpen)}</b></span>
      </div>
      <div className="ladder" onWheel={(e) => setOff((o) => o + (e.deltaY < 0 ? 1 : -1))}>
        <div className="lh"><span>Buy</span><span>Bid size</span><span>Price</span><span>Ask size</span><span>Sell</span></div>
        {rows.map((v) => {
          const wb = work.filter((w) => w.side === 'BUY' && at(w.px, v)), ws = work.filter((w) => w.side === 'SELL' && at(w.px, v));
          const isB = at(v, q.bid), isA = at(v, q.ask), isL = q.last != null && at(v, q.last), isAvg = p && at(v, Math.round(p.px * 100) / 100);
          return <div key={v} className={'lr' + (v < q.bid || isB ? ' bz' : '') + (v > q.ask || isA ? ' az' : '')}>
            <button className="lw" title={`Buy ${n} @ ${f2(v)}`} onClick={() => atBuy(c, n, v)}>{wb.length ? <i className="wo b">{wb.reduce((a, w) => a + w.n, 0)}</i> : ''}</button>
            <button className={'lsz' + (isB ? ' bid' : '')} title={`Buy ${n} @ ${f2(v)}`} onClick={() => atBuy(c, n, v)}>{isB ? (q.bs ?? '') : ''}</button>
            <span className={'lp num' + (isL ? ' last' : '') + (isAvg ? ' avg' : '')}>{f2(v)}{isAvg && <em>AVG</em>}</span>
            <button className={'lsz' + (isA ? ' ask' : '')} title={p ? `Sell ${Math.min(n, p.q)} @ ${f2(v)}` : 'No position to sell'} disabled={!p} onClick={() => atSell(c, n, v)}>{isA ? (q.as ?? '') : ''}</button>
            <button className="lw" title={p ? `Sell @ ${f2(v)}` : 'No position to sell'} disabled={!p} onClick={() => atSell(c, n, v)}>{ws.length ? <i className="wo s">{ws.reduce((a, w) => a + w.n, 0)}</i> : ''}</button>
          </div>;
        })}
        <div className="lfoot"><button onClick={() => setOff(0)}>Center</button><span>Click the bid side to buy at that price, the ask side to sell. Scroll to move.</span></div>
      </div>
    </div>
  </div>;
}

// Open positions with live P/L, shown under the watchlist
export function PosList() {
  useApp(); if (!T.pos.length) return null;
  const tot = T.pos.reduce((a, p) => a + (bidOf(p) - p.px) * 100 * p.q, 0);
  return <div className="wpos">
    <div className="ph sm">Positions<span className={'num ' + (tot >= 0 ? 'up' : 'dn')}>{money(tot)}</span></div>
    {T.pos.map((p) => { const b = bidOf(p), pl = (b - p.px) * 100 * p.q, pc = p.px ? ((b - p.px) / p.px) * 100 : 0;
      return <button key={p.id} className="wpr" onClick={() => { setAt({ k: p.k, cp: p.cp, ex: p.ex }); app.ui.panel = 'at' as any; app.ui.panelOpen = true; bump(); }}>
        <span><b>{expShort(p.ex)} {p.k}{p.cp}</b><small className="num">{p.q} @ {f2(p.px)} · bid {f2(b)}</small></span>
        <span className={'num ' + (pl >= 0 ? 'up' : 'dn')}><b>{money(pl)}</b><small>{pc >= 0 ? '+' : ''}{f2(pc)}%</small></span>
      </button>; })}
  </div>;
}
