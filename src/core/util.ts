// Small shared helpers: number formatting, ids, local storage, sound.
export const f2 = (n: number) => (+n).toFixed(2);
export const money = (n: number) =>
  (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const kfmt = (v: number) => (v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : String(Math.round(v)));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const PREFIX = 'cd.';
export function load<T>(k: string, d: T): T {
  try { const v = localStorage.getItem(PREFIX + k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
}
export function save(k: string, v: unknown) {
  try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch { /* storage full or blocked */ }
}

let ac: AudioContext | null = null;
if (typeof document !== 'undefined')
  document.addEventListener('pointerdown', () => {
    try { ac = ac || new (window.AudioContext || (window as any).webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch { /* no audio */ }
  });
export function beep() {
  if (!ac) return;
  try {
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.frequency.value = 880; g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(g).connect(ac.destination); o.start(); o.stop(t + 0.45);
  } catch { /* ignore */ }
}

export const rgba = (c: string, a: number) => (c.startsWith('rgb(') ? c.replace('rgb(', 'rgba(').replace(')', `,${a})`) : c);
export const hexA = (h: string, a: number) => {
  if (!h.startsWith('#')) return rgba(h, a);
  const n = parseInt(h.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
