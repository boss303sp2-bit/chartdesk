import { useState } from 'react';
import { openMenu } from './Menu';

// TradingView-style colour picker: a grey row, 10 base colours, lighter and darker shades,
// your recent colours, any hex value, and opacity.
const BASE = ['#f23645', '#ff9800', '#ffeb3b', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#673ab7', '#9c27b0', '#e91e63'];
const GREYS = ['#ffffff', '#d1d4dc', '#b2b5be', '#9598a1', '#787b86', '#5d606b', '#434651', '#2a2e39', '#131722', '#000000'];
const mix = (hex: string, to: number, t: number) => { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * t)); return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''); };
const ROWS = [GREYS, ...[0.8, 0.6, 0.4, 0.2].map((t) => BASE.map((c) => mix(c, 255, t))), BASE, ...[0.25, 0.5].map((t) => BASE.map((c) => mix(c, 0, t)))];

export function parseColor(c: string): { hex: string; a: number } {
  if (!c) return { hex: '#787b86', a: 1 };
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(c.replace(/\s/g, ''));
  if (m) return { hex: '#' + [m[1], m[2], m[3]].map((v) => (+v).toString(16).padStart(2, '0')).join(''), a: m[4] != null ? +m[4] : 1 };
  if (/^#[0-9a-f]{8}$/i.test(c)) return { hex: c.slice(0, 7), a: Math.round((parseInt(c.slice(7), 16) / 255) * 100) / 100 };
  return { hex: /^#[0-9a-f]{6}$/i.test(c) ? c : '#787b86', a: 1 };
}
export const toColor = (hex: string, a: number) => { if (a >= 1) return hex; const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

let recent: string[] = (() => { try { return JSON.parse(localStorage.getItem('cd.recentColors') || '[]'); } catch { return []; } })();
const remember = (c: string) => { recent = [c, ...recent.filter((x) => x !== c)].slice(0, 10); try { localStorage.setItem('cd.recentColors', JSON.stringify(recent)); } catch { /* */ } };

function Picker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const p = parseColor(value), [hex, setHex] = useState(p.hex), [a, setA] = useState(p.a), [txt, setTxt] = useState(p.hex);
  const pick = (h: string, al = a) => { setHex(h); setTxt(h); const c = toColor(h, al); onChange(c); remember(c); };
  return <div className="cpick" onPointerDown={(e) => e.stopPropagation()}>
    {ROWS.map((r, i) => <div key={i} className="cprow">{r.map((c) => <button type="button" key={c} className="cpsw" style={{ background: c }} aria-label={c} aria-pressed={c.toLowerCase() === hex.toLowerCase()} onClick={() => pick(c)} />)}</div>)}
    {recent.length > 0 && <><div className="cplbl">Recent</div><div className="cprow">{recent.map((c) => <button type="button" key={c} className="cpsw" style={{ background: c }} aria-label={c} onClick={() => { const q = parseColor(c); setA(q.a); pick(q.hex, q.a); }} />)}</div></>}
    <div className="cpfoot">
      <input type="color" aria-label="Any colour" value={hex} onChange={(e) => pick(e.target.value)} />
      <input className="cphex" aria-label="Hex colour" value={txt} maxLength={7} onChange={(e) => { setTxt(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) pick(e.target.value); }} />
    </div>
    <label className="cpop"><span>Opacity</span><input type="range" min={0} max={100} value={Math.round(a * 100)} onChange={(e) => { const al = +e.target.value / 100; setA(al); onChange(toColor(hex, al)); }} /><span className="num">{Math.round(a * 100)}%</span></label>
  </div>;
}

// A swatch button that opens the picker. `value` may be '' (meaning "theme default").
export function ColorBtn({ value, onChange, label, fallback = '#787b86' }: { value: string; onChange: (c: string) => void; label: string; fallback?: string }) {
  return <button type="button" className="cbtn" data-menubtn aria-label={label} title={label}
    onClick={(e) => openMenu(e.currentTarget, () => <Picker value={value || fallback} onChange={onChange} />)}>
    <span style={{ background: value || fallback }} />
  </button>;
}
