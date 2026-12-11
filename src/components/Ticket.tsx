import { useEffect, useState } from 'react';
import { app, bump, toast, useApp } from '../core/app';
import { cname, quote } from '../core/options';
import { closeQty, cmp, fillMsg, held, levels, Mode, placeBuy, plAt, T, UNIT, UNM } from '../core/trading';
import { f2, money, save } from '../core/util';
import { Ic } from './Icons';

export function Ticket() {
  useApp(); const tk = app.ui.ticket;
  const [lim, setLim] = useState(''), [qty, setQty] = useState(1), [side, setSide] = useState<'b' | 's'>('b'), [err, setErr] = useState('');
  const [on, setOn] = useState(T.RC.on), [m, setM] = useState<Mode>(T.RC.mode), [sl, setSl] = useState(''), [tp, setTp] = useState(''), [tr, setTr] = useState(''), [newTag, setNewTag] = useState('');
  const fill = (mm: Mode) => { setM(mm); const d = T.RC.d[mm]; setSl(d.sl ? String(d.sl) : ''); setTp(d.tp ? String(d.tp) : ''); setTr(d.tr ? String(d.tr) : ''); };
  useEffect(() => { if (tk) { setLim(tk.lim); setQty(tk.qty); setSide(tk.side); setErr(''); setOn(T.RC.on); fill(T.RC.mode); } }, [tk]);
  const close = () => { app.ui.ticket = null; bump(); };
  if (!tk) return null;
  const q = quote(tk.k, tk.cp === 'C', tk.ex), n = Math.floor(qty) || 1, l = +lim || 0, h = side === 'b' ? held(tk) : undefined;
  const lv = levels(m, tk.cp, l, +sl, +tp), tmp: any = { ...tk, q: h ? h.q + n : n, px: h ? (h.px * h.q + l * n) / (h.q + n) : l, r: { m } };
  const part = (k: 'sl' | 'tp', v: number | null) => (v == null ? '' : `${k === 'sl' ? 'Stop' : 'Target'} if ${UNM[m]} ${cmp(tmp, k)} ${f2(v)} (${m === 'prem' ? '' : 'est '}${money(plAt(tmp, v))})`);
  const live = app.CS.live && app.feed.kind === 'schwab';
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!(n >= 1)) return setErr('Enter at least 1 contract.'); if (!(l > 0)) return setErr('Enter a limit price above 0.');
    const go = () => {
      if (side === 'b') {
        const r = on && (lv.sl != null || lv.tp != null || +tr > 0) ? { m, sl: lv.sl, tp: lv.tp, tr: +tr || 0 } : null;
        const res = placeBuy({ k: tk.k, cp: tk.cp, ex: tk.ex, n, l, r, tag: T.tag }); if (typeof res === 'string') return setErr(res);
        toast(fillMsg(res, n, l) + (live ? '' : ' (practice)'));
      } else {
        const hp = held(tk); if (!hp || n > hp.q) return setErr(hp ? `You hold ${hp.q}; you can close up to ${hp.q}.` : 'No open contracts to close.');
        closeQty(hp, n, l, 'Manual'); toast(`Sold ${n} ${cname(tk)} @ ${f2(l)}${live ? '' : ' (practice)'}`);
      }
      close();
    };
    if (live) { app.ui.modal = { type: 'confirm', text: `Send a real ${side === 'b' ? 'buy' : 'sell'} order to Schwab: ${n} ${cname(tk)} at ${f2(l)} limit?`, ok: go }; bump(); } else go();
  };
  return <div className="tk on">
    <div className="scrim" onClick={close} />
    <form className="sheet" onSubmit={submit} aria-label="Order ticket">
      <div className="l1"><h3>{cname(tk)} {tk.cp === 'C' ? 'call' : 'put'}</h3><button type="button" className="ib sm" aria-label="Close ticket" onClick={close}><Ic n="x" s={20} /></button></div>
      <p className="sub num">Bid {f2(q.bid)} · Ask {f2(q.ask)} · Mid {f2(q.mid)} · SPY {f2(app.feed.S.SPY?.px || 0)} · SPX {f2(app.feed.S.SPX?.px || 0)}</p>
      <div className="two"><button type="button" className="side b" aria-pressed={side === 'b'} onClick={() => setSide('b')}>Buy to open</button><button type="button" className="side s" aria-pressed={side === 's'} onClick={() => setSide('s')}>Sell to close</button></div>
      <div className="f"><label htmlFor="qty">Contracts</label><input id="qty" type="number" min={1} step={1} inputMode="numeric" value={qty} onChange={(e) => setQty(+e.target.value)} /><span /></div>
      <div className="f"><label htmlFor="lim">Limit</label><input id="lim" type="number" min={0.01} step={0.01} inputMode="decimal" value={lim} onChange={(e) => setLim(e.target.value)} /><button type="button" className="x" onClick={() => setLim(f2(q.mid))}>Mid</button></div>
      {side === 'b' && <div className="tags"><span className="rku">Setup</span>
        {T.tags.map((t) => <button type="button" key={t} className="chip" aria-pressed={t === T.tag} onClick={() => { T.tag = T.tag === t ? '' : t; save('curTag', T.tag); bump(); }}>{t}</button>)}
        <input className="tagin" placeholder="+ New" maxLength={16} aria-label="New setup tag" value={newTag} onChange={(e) => setNewTag(e.target.value)}
          onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const v = newTag.trim(); if (!v) return; if (!T.tags.includes(v)) { T.tags.push(v); save('tags', T.tags); } T.tag = v; save('curTag', v); setNewTag(''); bump(); }} /></div>}
      {h && <p className="rks">Adding to your {h.q}: new size {tmp.q} @ avg {f2(tmp.px)}.{h.r ? ` Your current stop and target stay.${h.r.sl != null ? ` Loss at stop becomes ${money(plAt(tmp, h.r.sl))} (was ${money(plAt(h, h.r.sl))}).` : ''}` : ''}</p>}
      {side === 'b' && !(h && h.r) && <div className={'rk' + (on ? '' : ' off')}>
        <label className="ck"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />Stop loss / take profit</label>
        {on && <>
          <div className="seg3">{(['und', 'spy', 'prem'] as Mode[]).map((x) => <button type="button" key={x} aria-pressed={m === x} onClick={() => fill(x)}>{x === 'und' ? 'SPX level' : x === 'spy' ? 'SPY level' : 'Option %'}</button>)}</div>
          <div className="f"><label htmlFor="rkSl">Stop</label><input id="rkSl" type="number" min={0} step={0.01} inputMode="decimal" placeholder="None" value={sl} onChange={(e) => setSl(e.target.value)} /><span className="rku">{UNIT[m]}</span></div>
          <div className="f"><label htmlFor="rkTp">Target</label><input id="rkTp" type="number" min={0} step={0.01} inputMode="decimal" placeholder="None" value={tp} onChange={(e) => setTp(e.target.value)} /><span className="rku">{UNIT[m]}</span></div>
          <div className="f"><label htmlFor="rkTr">Trail</label><input id="rkTr" type="number" min={0} step={0.01} inputMode="decimal" placeholder="Off" value={tr} onChange={(e) => setTr(e.target.value)} /><span className="rku">{UNIT[m]}</span></div>
          <p className="rks">{[part('sl', lv.sl), part('tp', lv.tp), +tr > 0 ? `trailing ${tr}${m === 'prem' ? '%' : ' pts'}` : ''].filter(Boolean).join(' · ') || 'No stop or target set.'}</p>
        </>}
      </div>}
      {live && T.acct?.available != null && <div className="cost"><span>Available to trade</span><span className={'num ' + (side === 'b' && n * l * 100 > (T.acct.available as number) ? 'dn' : '')}>{money(T.acct.available as number)}</span></div>}
      <div className="cost"><span>Est. cost</span><span className="num">{n > 0 && l > 0 ? money(n * l * 100 * (side === 'b' ? 1 : -1)) : '—'}</span></div>
      <button className="go">{live ? 'Send order to Schwab' : 'Place practice order'}</button>
      <p className="err">{err}</p>
    </form>
  </div>;
}
